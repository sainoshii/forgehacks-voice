/** Рабочий поток: распознаёт реплику и считает вектор её смысла. Все модели работают в браузере. */
import { LogLevel, env, pipeline, type ProgressInfo } from "@huggingface/transformers";
import { loadEmbedder, type Embed } from "../stages/embed";
import { GIGAAM_BYTES, loadGigaam } from "./gigaam";
import {
  SPEECH_MODELS,
  type AnsweredRequest,
  type CallLanguage,
  type FailureReason,
  type SpeechModel,
  type WorkerRequest,
  type WorkerResponse,
} from "./messages";
import { isNoisePhrase } from "./noise-phrases";

const LOCAL_MODELS = "/.cache/models/";
const usesLocalModels = import.meta.env.DEV && import.meta.env.VITE_LOCAL_MODELS === "1";

// Для разработки: модели уже лежат в .cache/models, второй раз их не скачиваем
if (usesLocalModels) {
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = LOCAL_MODELS;
  env.useBrowserCache = false;
}

// При сбое модели библиотека печатает её входные данные, а это слова из разговора
env.logLevel = LogLevel.NONE;

const WHISPER = "onnx-community/whisper-large-v3-turbo";
const WHISPER_LANGUAGES: Partial<Record<CallLanguage, string>> = { ru: "russian", en: "english" };
/** Реплика не длиннее 10 секунд; предел обрывает зацикливание распознавания на шуме. */
const MAX_TOKENS = 160;
/** Размеры моделей вместе со словарями, для полосы загрузки. */
const SPEECH_BYTES: Record<SpeechModel, number> = { whisper: 566e6, gigaam: GIGAAM_BYTES };
const EMBEDDER_BYTES = 135e6;

type Recognize = (samples: Float32Array, language: CallLanguage) => Promise<string>;
/** Пока байты идут, поток не должен казаться зависшим, даже если целый процент набирается минутами. */
const HEARTBEAT_MS = 5000;

type OnBytes = (file: string, loadedBytes: number) => void;

const send = (message: WorkerResponse) => self.postMessage(message);

class CallFailure extends Error {
  constructor(readonly reason: FailureReason) {
    super(reason);
  }
}

function progressReporter(totalBytes: number): OnBytes {
  const files = new Map<string, number>();
  let sentPercent = -1;
  let sentAt = 0;
  return (file, loadedBytes) => {
    files.set(file, loadedBytes);
    const loaded = [...files.values()].reduce((a, b) => a + b, 0);
    // О каждом куске файла сообщается отдельно, тысячи раз; экрану хватает целых процентов
    const percent = Math.min(100, Math.floor((100 * loaded) / totalBytes));
    if (percent <= sentPercent && Date.now() - sentAt < HEARTBEAT_MS) return;
    sentPercent = Math.max(sentPercent, percent);
    sentAt = Date.now();
    send({ type: "progress", loaded: sentPercent / 100 });
  };
}

const fromLibrary = (onBytes: OnBytes) => (info: ProgressInfo) => {
  if (info.status === "progress") onBytes(`${info.name}/${info.file}`, info.loaded);
};

async function requireGpu(): Promise<void> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!(await gpu?.requestAdapter())) throw new CallFailure("no-webgpu");
}

async function loadWhisper(onBytes: OnBytes): Promise<Recognize> {
  const recognize = await pipeline("automatic-speech-recognition", WHISPER, {
    dtype: "q4f16",
    device: "webgpu",
    progress_callback: fromLibrary(onBytes),
  });
  // Первый запуск собирает шейдеры несколько секунд: лучше сейчас, чем на первой реплике
  await recognize(new Float32Array(16_000), { language: "english", task: "transcribe", max_new_tokens: 1 });
  return async (samples, language) => {
    const output = await recognize(samples, {
      language: WHISPER_LANGUAGES[language],
      task: "transcribe",
      max_new_tokens: MAX_TOKENS,
    });
    return (Array.isArray(output) ? output.map((o) => o.text).join(" ") : output.text).trim();
  };
}

const SPEECH_LOADERS: Record<SpeechModel, (onBytes: OnBytes) => Promise<Recognize>> = {
  whisper: loadWhisper,
  gigaam: (onBytes) => loadGigaam((bytes) => onBytes("gigaam", bytes), usesLocalModels ? LOCAL_MODELS : undefined),
};

let embedder: Embed | null = null;
const recognizers = new Map<SpeechModel, Recognize>();

// Каждая модель загружается один раз. Запросы идут по очереди, поэтому двух загрузок сразу не бывает

/** Модель смысла: примеру хватает её одной. */
async function loadMeaning(onBytes = progressReporter(EMBEDDER_BYTES)): Promise<Embed> {
  embedder ??= await loadEmbedder("wasm", fromLibrary(onBytes));
  return embedder;
}

/** Всё, что нужно микрофону: модель смысла и распознавание речи. */
async function loadSpeech(language: CallLanguage): Promise<Recognize> {
  const name = SPEECH_MODELS[language];
  const loaded = recognizers.get(name);
  if (loaded && embedder) return loaded;

  if (name === "whisper") await requireGpu();
  const onBytes = progressReporter((loaded ? 0 : SPEECH_BYTES[name]) + (embedder ? 0 : EMBEDDER_BYTES));
  await loadMeaning(onBytes);
  const recognize = loaded ?? (await SPEECH_LOADERS[name](onBytes));
  recognizers.set(name, recognize);
  return recognize;
}

/** Готовит модели и возвращает способ получить текст реплики: пример приходит текстом, звук нужно распознать. */
async function readerOf(request: Exclude<AnsweredRequest, { type: "load" }>): Promise<() => string | Promise<string>> {
  if (request.type === "text") return () => request.text;
  const recognize = await loadSpeech(request.language);
  return () => recognize(request.samples, request.language);
}

/** Растёт с каждым стёртым разговором: реплики, пришедшие раньше, уже не распознаются. */
let conversation = 0;

async function handle(request: AnsweredRequest, askedIn: number): Promise<void> {
  if (request.type === "load") {
    await (request.language === null ? loadMeaning() : loadSpeech(request.language));
    return send({ type: "ready" });
  }
  const { callId } = request;
  const skip = () => send({ type: "utterance", callId, text: null, vector: [] });
  // Модель на процессоре занимает поток целиком: сначала даём прийти сообщению о том, что разговор стёрт
  await new Promise((resolve) => setTimeout(resolve));
  const isForgotten = () => askedIn !== conversation;
  if (isForgotten()) return skip();
  const read = await readerOf(request);
  const embed = await loadMeaning();
  if (isForgotten()) return skip();
  const text = await read();
  if (isForgotten() || isNoisePhrase(text)) return skip();
  const vector = await embed(text);
  if (isForgotten()) return skip();
  send({ type: "utterance", callId, text, vector });
}

function fail(request: AnsweredRequest, error: unknown): void {
  // В тексте ошибки может оказаться реплика, поэтому во время звонка пишется только вид ошибки
  console.error(request.type === "load" ? error : `Сбой распознавания: ${error instanceof Error ? error.name : "неизвестный"}`);
  const callId = request.type === "load" ? null : request.callId;
  const reason = error instanceof CallFailure ? error.reason : callId === null ? "load" : "recognition";
  send({ type: "failed", callId, reason });
}

// Реплики обрабатываются строго по очереди: порядок важен для стадий
let queue: Promise<void> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.type === "forget") {
    conversation += 1;
    return;
  }
  const askedIn = conversation;
  queue = queue.then(() => handle(data, askedIn)).catch((error: unknown) => fail(data, error));
};
