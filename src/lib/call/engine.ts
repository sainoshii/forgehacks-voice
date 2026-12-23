/**
 * Ход звонка: микрофон или пример → реплики → модели → состояние для экрана.
 * Экран только читает `CallState` и вызывает методы `CallEngine`.
 */
import type { StageModel } from "../stages/model";
import { CALL_LANGUAGES, SPEECH_MODELS, type CallLanguage, type FailureReason, type WorkerRequest } from "./messages";
import type { CallWorker } from "./restarting-worker";
import { createSegmenter } from "./segmenter";
import { addUtterance, newCall, viewCall, type Call, type CallView } from "./session";

export type CallStatus =
  | "idle" // модели ещё не загружены
  | "loading"
  | "ready" // можно начинать
  | "listening" // идёт звонок или пример
  | "finished"; // звонок закончен, результат на экране

/** `microphone` — не удалось включить, `microphone-lost` — отключился во время звонка. */
export type CallError = FailureReason | "microphone" | "microphone-lost";

export interface CallState {
  status: CallStatus;
  /** Языки, для которых модели уже загружены: казахскому нужна своя. */
  readyFor: readonly CallLanguage[];
  /** Для какого языка модель загружалась последней: к нему относятся полоса загрузки и ошибка загрузки. */
  loadedFor: CallLanguage;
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
  load(language: CallLanguage): void;
  startMicrophone(language: CallLanguage): Promise<void>;
  startSample(language: CallLanguage, lines: readonly string[]): void;
  stop(): void;
  /** Стереть разговор из памяти и вернуться к началу. */
  reset(): void;
}

export interface EngineParts {
  model: StageModel;
  worker: CallWorker;
  /** По `signal` микрофон отпускается, даже если ещё открывается. `onLost` — звука больше не будет. */
  openMicrophone(onAudio: (samples: Float32Array) => void, signal: AbortSignal, onLost: () => void): Promise<() => void>;
}

/** Откуда берутся реплики: микрофон или пример. */
interface Source {
  close(): void;
  /** Отдать недосказанную реплику. При стирании разговора не вызывается. */
  flush(): void;
}

const NO_SOURCE: Source = { close: () => {}, flush: () => {} };

/** «Готово» относится к языку: после смены языка может понадобиться ещё одна модель. */
export const statusFor = ({ status, readyFor }: CallState, language: CallLanguage): CallStatus =>
  status === "ready" && !readyFor.includes(language) ? "idle" : status;

const isSameModel = (a: CallLanguage, b: CallLanguage) => SPEECH_MODELS[a] === SPEECH_MODELS[b];

/** Идёт загрузка модели для этого языка, а не другой. */
export const isLoadingFor = ({ status, loadedFor }: CallState, language: CallLanguage) =>
  status === "loading" && isSameModel(loadedFor, language);

/** Whisper без WebGPU не работает, а казахскому WebGPU не нужен: чужая ошибка загрузки не показывается. */
export const errorFor = ({ error, loadedFor }: CallState, language: CallLanguage): CallError | null =>
  (error === "load" || error === "no-webgpu") && !isSameModel(loadedFor, language) ? null : error;

/** Пауза между репликами примера, чтобы его можно было читать. */
export const SAMPLE_LINE_MS = 4000;

export function createCallEngine({ model, worker, openMicrophone }: EngineParts): CallEngine {
  let call: Call = newCall("en");
  let callId = 0;
  let source = NO_SOURCE;
  let state: CallState = { status: "idle", readyFor: [], loadedFor: "en", progress: 0, pending: 0, view: viewCall(model, call), error: null };
  const listeners = new Set<() => void>();

  function update(change: Partial<CallState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  const isListening = () => state.status === "listening";

  function beginCall(language: CallLanguage): number {
    source.close();
    source = NO_SOURCE;
    if (state.pending > 0) worker.postMessage({ type: "forget" });
    call = newCall(language);
    callId += 1;
    update({ status: "listening", pending: 0, view: viewCall(model, call), error: null });
    return callId;
  }

  function submit(message: WorkerRequest): void {
    update({ pending: state.pending + 1 });
    worker.postMessage(message);
  }

  worker.onmessage = ({ data }) => {
    if (data.type === "progress") return update({ progress: Math.max(state.progress, data.loaded) });
    if (data.type === "ready") {
      const isReady = (l: CallLanguage) => state.readyFor.includes(l) || isSameModel(l, state.loadedFor);
      return update({ status: "ready", readyFor: CALL_LANGUAGES.filter(isReady), progress: 1, error: null });
    }
    if (data.type === "lost") return update({ readyFor: [] });
    if (data.type === "failed" && data.callId === null) {
      // После сбоя поток заменён, и прежних моделей в нём нет: из памяти браузера они загрузятся за секунды
      return update({ status: "idle", readyFor: [], progress: 0, error: data.reason });
    }
    if (data.callId !== callId) return; // ответ по уже стёртому разговору

    const pending = Math.max(0, state.pending - 1);
    // Об отключённом микрофоне нужно знать, даже если последние реплики распознались
    const withError = (error: CallError | null) => (state.error === "microphone-lost" ? state.error : error);
    if (data.type === "failed") {
      const readyFor = state.readyFor.filter((l) => isSameModel(l, call.language)); // остальное пропало вместе с потоком
      return update({ pending, readyFor, error: withError(data.reason) });
    }
    // Раз поток ответил на реплику, модели её языка в нём загружены
    const readyFor = CALL_LANGUAGES.filter((l) => state.readyFor.includes(l) || isSameModel(l, call.language));
    if (data.text === null) return update({ pending, readyFor });
    try {
      const next = addUtterance(call, data.text, data.vector);
      const view = viewCall(model, next);
      call = next; // только после оценки: негодная реплика не должна испортить весь разговор
      update({ pending, readyFor, view, error: withError(null) });
    } catch (error) {
      console.error(error);
      update({ pending, error: withError("recognition") }); // прежний уровень тревоги остаётся на экране
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load(language) {
      if (statusFor(state, language) !== "idle") return;
      update({ status: "loading", loadedFor: language, progress: 0, error: null });
      worker.postMessage({ type: "load", language });
    },
    async startMicrophone(language) {
      if (state.status !== "ready" && state.status !== "finished") return;
      const id = beginCall(language);
      const segmenter = createSegmenter();
      const send = (segments: Float32Array[]) => {
        for (const samples of segments) submit({ type: "audio", callId: id, language, samples });
      };
      const isCurrent = () => id === callId && isListening();
      const opening = new AbortController();
      const onAudio = (samples: Float32Array) => {
        if (isCurrent()) send(segmenter.push(samples));
      };
      const onLost = () => {
        if (!isCurrent()) return;
        finish();
        update({ error: "microphone-lost" });
      };
      source = { close: () => opening.abort(), flush: () => {} };
      try {
        const close = await openMicrophone(onAudio, opening.signal, onLost);
        // Пока открывался микрофон, звонок могли остановить
        if (!isCurrent()) return close();
        source = { close, flush: () => send(segmenter.flush()) };
      } catch (error) {
        if (!isCurrent()) return; // звонок уже остановлен, ошибка открытия ничего не меняет
        console.error(error);
        source = NO_SOURCE;
        update({ status: "ready", error: "microphone" });
      }
    },
    startSample(language, lines) {
      if (state.status !== "ready" && state.status !== "finished") return;
      const id = beginCall(language);
      let next = 0;
      const step = () => {
        if (next < lines.length) submit({ type: "text", callId: id, language, text: lines[next++] });
        else finish();
      };
      const timer = setInterval(step, SAMPLE_LINE_MS);
      source = { close: () => clearInterval(timer), flush: () => {} };
      step();
    },
    stop() {
      if (state.status === "listening") finish();
    },
    reset() {
      if (state.status !== "listening" && state.status !== "finished") return;
      beginCall(call.language);
      update({ status: "ready" });
    },
  };

  function finish(): void {
    const { close, flush } = source;
    source = NO_SOURCE;
    close();
    flush();
    update({ status: "finished" });
  }
}
