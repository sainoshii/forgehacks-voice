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
  /** Микрофон выбран, но звука с него ещё нет: ждём разрешения или само устройство. Сказанное сейчас не услышим. */
  isOpening: boolean;
  /** Языки, на которых можно слушать микрофон: казахскому нужна своя модель речи. */
  readyFor: readonly CallLanguage[];
  /** Пример начнётся сразу. Иначе `startSample` сначала загрузит то, что нужно примеру, а это впятеро меньше. */
  isSampleReady: boolean;
  /**
   * Что загружалось последним: модели для микрофона на этом языке или, если `null`, только то, что нужно примеру.
   * К этому относятся полоса загрузки и ошибка загрузки.
   */
  loadedFor: CallLanguage | null;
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
  /** Если пример ещё не готов, загрузит нужное и начнёт его сам. */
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
  status === "loading" && loadedFor !== null && isSameModel(loadedFor, language);

/** Идёт загрузка для примера: он уже выбран и начнётся сам, поэтому язык менять поздно. */
export const isLoadingSample = ({ status, loadedFor }: CallState) => status === "loading" && loadedFor === null;

/**
 * Ошибка загрузки видна, пока она касается этого языка и нужное так и не загрузилось.
 * Whisper без WebGPU не работает, а казахскому WebGPU не нужен, поэтому чужая ошибка не показывается.
 */
export const errorFor = (state: CallState, language: CallLanguage): CallError | null => {
  const { error, loadedFor, readyFor, isSampleReady } = state;
  if (error !== "load" && error !== "no-webgpu") return error;
  const isOutdated = loadedFor === null ? isSampleReady : !isSameModel(loadedFor, language) || readyFor.includes(language);
  return isOutdated ? null : error;
};

/** Пауза между репликами примера, чтобы его можно было читать. */
export const SAMPLE_LINE_MS = 4000;

export function createCallEngine({ model, worker, openMicrophone }: EngineParts): CallEngine {
  let call: Call = newCall("en");
  let callId = 0;
  /** Реплики примера приходят текстом: по ответу на них нельзя судить, загружена ли модель речи. */
  let isSample = false;
  /** Пример, который начнётся, как только загрузится нужное ему. */
  let playSample: (() => void) | null = null;
  let source = NO_SOURCE;
  let state: CallState = {
    status: "idle", isOpening: false, readyFor: [], isSampleReady: false, loadedFor: "en", progress: 0, pending: 0, view: viewCall(model, call), error: null,
  };
  const listeners = new Set<() => void>();

  function update(change: Partial<CallState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  const isListening = () => state.status === "listening";
  /** Поток подтвердил, что загружено всё для микрофона на этом языке или, если `null`, только для примера. */
  const loadedWith = (language: CallLanguage | null) => ({
    readyFor: CALL_LANGUAGES.filter((l) => state.readyFor.includes(l) || (language !== null && isSameModel(l, language))),
    isSampleReady: true,
  });

  function startLoading(language: CallLanguage | null): void {
    update({ status: "loading", loadedFor: language, progress: 0, error: null });
    worker.postMessage({ type: "load", language });
  }

  function beginCall(language: CallLanguage): number {
    source.close();
    source = NO_SOURCE;
    if (state.pending > 0) worker.postMessage({ type: "forget" });
    call = newCall(language);
    isSample = false;
    callId += 1;
    update({ status: "listening", isOpening: false, pending: 0, view: viewCall(model, call), error: null });
    return callId;
  }

  function submit(message: WorkerRequest): void {
    update({ pending: state.pending + 1 });
    worker.postMessage(message);
  }

  worker.onmessage = ({ data }) => {
    if (data.type === "progress") return update({ progress: Math.max(state.progress, data.loaded) });
    if (data.type === "ready") {
      const play = playSample;
      playSample = null;
      // Выбранный пример начинается сразу, поэтому «готово» перед ним не появляется
      update({ ...loadedWith(state.loadedFor), status: play ? "loading" : "ready", progress: 1, error: null });
      return play?.();
    }
    // Прежние модели пропали вместе с потоком: из памяти браузера они загрузятся за секунды
    if (data.type === "lost") return update({ readyFor: [], isSampleReady: false });
    if (data.type === "restored") {
      return update({ ...loadedWith(data.language), status: state.status === "idle" ? "ready" : state.status });
    }
    if (data.type === "failed" && data.callId === null) {
      playSample = null;
      // Если поток уцелел, загруженное раньше в нём осталось
      return update({ status: state.isSampleReady ? "ready" : "idle", progress: 0, error: data.reason });
    }
    if (data.callId !== callId) return; // ответ по уже стёртому разговору

    const pending = Math.max(0, state.pending - 1);
    // Об отключённом микрофоне нужно знать, даже если последние реплики распознались
    const withError = (error: CallError | null) => (state.error === "microphone-lost" ? state.error : error);
    if (data.type === "failed") return update({ pending, error: withError(data.reason) });
    // Раз поток ответил на реплику, нужные ей модели в нём загружены
    const loaded = loadedWith(isSample ? null : call.language);
    if (data.text === null) return update({ ...loaded, pending });
    try {
      const next = addUtterance(call, data.text, data.vector);
      const view = viewCall(model, next);
      call = next; // только после оценки: негодная реплика не должна испортить весь разговор
      update({ ...loaded, pending, view, error: withError(null) });
    } catch (error) {
      console.error(error);
      update({ ...loaded, pending, error: withError("recognition") }); // прежний уровень тревоги остаётся на экране
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load(language) {
      if (statusFor(state, language) === "idle") startLoading(language);
    },
    async startMicrophone(language) {
      if (state.status !== "ready" && state.status !== "finished") return;
      const id = beginCall(language);
      update({ isOpening: true });
      const segmenter = createSegmenter();
      const send = (segments: Float32Array[]) => {
        for (const samples of segments) submit({ type: "audio", callId: id, language, samples });
      };
      const isCurrent = () => id === callId && isListening();
      const opening = new AbortController();
      const onAudio = (samples: Float32Array) => {
        if (!isCurrent()) return;
        // Только что открытый микрофон может отдавать одни нули
        if (state.isOpening && samples.some((sample) => sample !== 0)) update({ isOpening: false });
        send(segmenter.push(samples));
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
        update({ status: "ready", isOpening: false, error: "microphone" });
      }
    },
    startSample(language, lines) {
      if (state.status === "loading" || state.status === "listening") return;
      const play = () => {
        const id = beginCall(language);
        isSample = true;
        let next = 0;
        const step = () => {
          if (next < lines.length) submit({ type: "text", callId: id, language, text: lines[next++] });
          else finish();
        };
        const timer = setInterval(step, SAMPLE_LINE_MS);
        source = { close: () => clearInterval(timer), flush: () => {} };
        step();
      };
      if (state.isSampleReady) return play();
      playSample = play;
      startLoading(null);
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
    update({ status: "finished", isOpening: false });
  }
}
