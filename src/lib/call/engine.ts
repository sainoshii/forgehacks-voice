/**
 * Ход звонка: микрофон или пример → реплики → модели → состояние для экрана.
 * Экран только читает `CallState` и вызывает методы `CallEngine`.
 */
import type { StageModel } from "../stages/model";
import type { CallLanguage, FailureReason, WorkerRequest, WorkerResponse } from "./messages";
import { createSegmenter } from "./segmenter";
import { addUtterance, emptyCall, viewCall, type Call, type CallView } from "./session";

export type CallStatus =
  | "idle" // модели ещё не загружены
  | "loading"
  | "ready" // можно начинать
  | "listening" // идёт звонок или пример
  | "finished"; // звонок закончен, результат на экране

export type CallError = FailureReason | "microphone";

export interface CallState {
  status: CallStatus;
  /** Доля загруженного, от 0 до 1. */
  progress: number;
  /** Сколько реплик ещё распознаётся. */
  pending: number;
  view: CallView;
  error: CallError | null;
}

export interface CallEngine {
  getState(): CallState;
  subscribe(listener: () => void): () => void;
  load(): void;
  startMicrophone(language: CallLanguage): Promise<void>;
  startSample(lines: readonly string[]): void;
  stop(): void;
  /** Стереть разговор из памяти и вернуться к началу. */
  reset(): void;
}

export interface EngineParts {
  model: StageModel;
  worker: {
    postMessage(message: WorkerRequest, transfer?: Transferable[]): void;
    onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
  };
  openMicrophone(onAudio: (samples: Float32Array) => void): Promise<() => void>;
}

/** Пауза между репликами примера, чтобы его можно было читать. */
export const SAMPLE_LINE_MS = 2500;

export function createCallEngine({ model, worker, openMicrophone }: EngineParts): CallEngine {
  let call: Call = emptyCall;
  let callId = 0;
  let endSource: () => void = () => {};
  let state: CallState = { status: "idle", progress: 0, pending: 0, view: viewCall(model, emptyCall), error: null };
  const listeners = new Set<() => void>();

  function update(change: Partial<CallState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  const isListening = () => state.status === "listening";

  function beginCall(): number {
    endSource();
    endSource = () => {};
    call = emptyCall;
    callId += 1;
    update({ status: "listening", pending: 0, view: viewCall(model, emptyCall), error: null });
    return callId;
  }

  function submit(message: WorkerRequest, transfer?: Transferable[]): void {
    update({ pending: state.pending + 1 });
    worker.postMessage(message, transfer);
  }

  worker.onmessage = ({ data }) => {
    if (data.type === "progress") return update({ progress: Math.max(state.progress, data.loaded) });
    if (data.type === "ready") return update({ status: "ready", progress: 1, error: null });
    if (data.type === "failed" && data.callId === null) {
      return update({ status: "idle", progress: 0, error: data.reason });
    }
    if (data.callId !== callId) return; // ответ по уже стёртому разговору

    const pending = Math.max(0, state.pending - 1);
    if (data.type === "failed") return update({ pending, error: data.reason });
    if (data.text === null) return update({ pending });
    try {
      call = addUtterance(call, data.text, data.vector);
      update({ pending, view: viewCall(model, call), error: null });
    } catch (error) {
      console.error(error);
      update({ pending, error: "recognition" }); // прежний уровень тревоги остаётся на экране
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load() {
      if (state.status !== "idle") return;
      update({ status: "loading", error: null });
      worker.postMessage({ type: "load" });
    },
    async startMicrophone(language) {
      if (state.status !== "ready" && state.status !== "finished") return;
      const id = beginCall();
      const segmenter = createSegmenter();
      const send = (segments: Float32Array[]) => {
        for (const samples of segments) {
          submit({ type: "audio", callId: id, language, samples }, [samples.buffer as ArrayBuffer]);
        }
      };
      try {
        const close = await openMicrophone((samples) => {
          if (id === callId && isListening()) send(segmenter.push(samples));
        });
        // Пока открывался микрофон, звонок могли остановить
        if (id !== callId || !isListening()) return close();
        endSource = () => {
          close();
          send(segmenter.flush());
        };
      } catch (error) {
        console.error(error);
        if (id === callId) update({ status: "ready", error: "microphone" });
      }
    },
    startSample(lines) {
      if (state.status !== "ready" && state.status !== "finished") return;
      const id = beginCall();
      let next = 0;
      const step = () => {
        if (next < lines.length) submit({ type: "text", callId: id, text: lines[next++] });
        else finish();
      };
      const timer = setInterval(step, SAMPLE_LINE_MS);
      endSource = () => clearInterval(timer);
      step();
    },
    stop() {
      if (state.status === "listening") finish();
    },
    reset() {
      if (state.status !== "listening" && state.status !== "finished") return;
      beginCall();
      update({ status: "ready" });
    },
  };

  function finish(): void {
    const end = endSource;
    endSource = () => {};
    end();
    update({ status: "finished" });
  }
}
