/** Рабочий поток: распознаёт реплику и считает вектор её смысла. Обе модели работают в браузере. */
import { pipeline, type AutomaticSpeechRecognitionPipeline, type ProgressInfo } from "@huggingface/transformers";
import { loadEmbedder, type Embed } from "../stages/embed";
import type { CallLanguage, FailureReason, WorkerRequest, WorkerResponse } from "./messages";
import { isNoisePhrase } from "./noise-phrases";

const SPEECH_MODEL = "onnx-community/whisper-large-v3-turbo";
const WHISPER_LANGUAGES: Record<CallLanguage, string> = { ru: "russian", kk: "kazakh", en: "english" };
/** Реплика не длиннее 10 секунд; предел обрывает зацикливание распознавания на шуме. */
const MAX_TOKENS = 160;
/** Размер моделей для полосы загрузки: распознавание 563 МБ и смысл 118 МБ. */
const TOTAL_BYTES = 681e6;

interface Models {
  recognize: AutomaticSpeechRecognitionPipeline;
  embed: Embed;
}

const send = (message: WorkerResponse) => self.postMessage(message);

class CallFailure extends Error {
  constructor(readonly reason: FailureReason) {
    super(reason);
  }
}

function progressReporter(): (info: ProgressInfo) => void {
  const files = new Map<string, number>();
  return (info) => {
    if (info.status !== "progress") return;
    files.set(`${info.name}/${info.file}`, info.loaded);
    const loaded = [...files.values()].reduce((a, b) => a + b, 0);
    send({ type: "progress", loaded: Math.min(1, loaded / TOTAL_BYTES) });
  };
}

async function loadModels(): Promise<Models> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!(await gpu?.requestAdapter())) throw new CallFailure("no-webgpu");
  const onProgress = progressReporter();
  const embed = await loadEmbedder("wasm", onProgress);
  const recognize = await pipeline("automatic-speech-recognition", SPEECH_MODEL, {
    dtype: "q4f16",
    device: "webgpu",
    progress_callback: onProgress,
  });
  // Первый запуск собирает шейдеры несколько секунд: лучше сейчас, чем на первой реплике
  await recognize(new Float32Array(16_000), { language: "english", task: "transcribe", max_new_tokens: 1 });
  return { recognize, embed };
}

let models: Promise<Models> | null = null;

async function transcribe({ recognize }: Models, samples: Float32Array, language: CallLanguage): Promise<string> {
  const output = await recognize(samples, {
    language: WHISPER_LANGUAGES[language],
    task: "transcribe",
    max_new_tokens: MAX_TOKENS,
  });
  return (Array.isArray(output) ? output.map((o) => o.text).join(" ") : output.text).trim();
}

async function handle(request: WorkerRequest): Promise<void> {
  models ??= loadModels();
  const loaded = await models;
  if (request.type === "load") return send({ type: "ready" });

  const { callId } = request;
  const text = request.type === "text" ? request.text : await transcribe(loaded, request.samples, request.language);
  if (isNoisePhrase(text)) return send({ type: "utterance", callId, text: null, vector: [] });
  send({ type: "utterance", callId, text, vector: await loaded.embed(text) });
}

function fail(request: WorkerRequest, error: unknown): void {
  console.error(error);
  const callId = request.type === "load" ? null : request.callId;
  if (request.type === "load") models = null; // следующая попытка загрузит заново
  const reason = error instanceof CallFailure ? error.reason : callId === null ? "load" : "recognition";
  send({ type: "failed", callId, reason });
}

// Реплики обрабатываются строго по очереди: порядок важен для стадий
let queue: Promise<void> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  queue = queue.then(() => handle(data)).catch((error: unknown) => fail(data, error));
};
