/**
 * Распознавание казахской речи: GigaAM Multilingual CTC, 220 млн параметров, лицензия MIT.
 * Transformers.js эту модель не поддерживает, поэтому признаки звука и разбор ответа здесь свои.
 * Работает на процессоре: на WebGPU сжатая до int8 модель выдаёт бессмыслицу.
 */
import { InferenceSession, Tensor } from "onnxruntime-web/webgpu";

export const GIGAAM_MODEL = "istupakov/gigaam-multilingual-ctc-onnx";
/** Версия закреплена: признаки и алфавит ниже подходят именно к ней. */
const REVISION = "4c720637e4ea0ac45869423c1e361bff34bda6b7";
const FILE = "multilingual_ctc.int8.onnx";
export const GIGAAM_BYTES = 224_762_204;
const CACHE_NAME = "gigaam";

const SAMPLE_RATE = 16_000;
const WINDOW = 320; // 20 мс
const HOP = 160;
const BINS = WINDOW / 2 + 1;
export const MELS = 64;
const MIN_ENERGY = 1e-9;
const MAX_ENERGY = 1e9;
/** Обрывок короче дополняется тишиной: модель сжимает звук по времени, и от него ничего не осталось бы. */
const MIN_SAMPLES = SAMPLE_RATE / 2;

/** Символы ответа по порядку; первый — пробел между словами, следующий за последним — «ничего нового». */
const ALPHABET = " 'abcdefghijklmnopqrstuvwxyzабвгдежзийклмнопрстуфхцчшщъыьэюяёіғқңүұһәө";
const BLANK = ALPHABET.length;

const table = (length: number, value: (i: number) => number) => Float32Array.from({ length }, (_, i) => value(i));
const angle = (i: number) => (2 * Math.PI * i) / WINDOW;
const HANN = table(WINDOW, (i) => 0.5 - 0.5 * Math.cos(angle(i)));
const COS = table(WINDOW, (i) => Math.cos(angle(i)));
const SIN = table(WINDOW, (i) => Math.sin(angle(i)));

const toMel = (hz: number) => 2595 * Math.log10(1 + hz / 700);
const toHz = (mel: number) => 700 * (10 ** (mel / 2595) - 1);

/** Треугольные фильтры: для каждой полосы веса частот, `MELS` строк по `BINS`. */
const FILTERS: readonly Float32Array[] = Array.from({ length: MELS }, (_, m) => {
  const [low, centre, high] = [m, m + 1, m + 2].map((i) => toHz((i * toMel(SAMPLE_RATE / 2)) / (MELS + 1)));
  return table(BINS, (k) => {
    const hz = (k * SAMPLE_RATE) / WINDOW;
    return Math.max(0, Math.min((hz - low) / (centre - low), (high - hz) / (high - centre)));
  });
});

function powerSpectrum(samples: Float32Array, start: number): Float32Array {
  const frame = table(WINDOW, (i) => samples[start + i] * HANN[i]);
  return table(BINS, (k) => {
    let re = 0;
    let im = 0;
    for (let i = 0; i < WINDOW; i++) {
      const at = (i * k) % WINDOW;
      re += frame[i] * COS[at];
      im += frame[i] * SIN[at];
    }
    return re * re + im * im;
  });
}

/** Логарифм энергии по полосам: сначала вся первая полоса по времени, затем вторая и так далее. */
export function logMel(samples: Float32Array): { data: Float32Array; frames: number } {
  const frames = Math.floor((samples.length - WINDOW) / HOP) + 1;
  const data = new Float32Array(MELS * frames);
  for (let t = 0; t < frames; t++) {
    const power = powerSpectrum(samples, t * HOP);
    FILTERS.forEach((filter, m) => {
      let energy = 0;
      for (let k = 0; k < BINS; k++) energy += power[k] * filter[k];
      data[m * frames + t] = Math.log(Math.min(MAX_ENERGY, Math.max(MIN_ENERGY, energy)));
    });
  }
  return { data, frames };
}

/** Самый вероятный символ на каждом шаге; повторы подряд — это один символ. */
export function decodeCtc(logProbs: ArrayLike<number>, steps: number): string {
  const size = BLANK + 1;
  let text = "";
  let previous = BLANK;
  for (let step = 0; step < steps; step++) {
    let best = 0;
    for (let c = 1; c < size; c++) if (logProbs[step * size + c] > logProbs[step * size + best]) best = c;
    if (best !== previous && best !== BLANK) text += ALPHABET[best];
    previous = best;
  }
  return text.replace(/ +/g, " ").trim();
}

function atLeast(samples: Float32Array, length: number): Float32Array {
  if (samples.length >= length) return samples;
  const padded = new Float32Array(length);
  padded.set(samples);
  return padded;
}

async function download(url: string, onProgress: (loadedBytes: number) => void): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Модель не скачалась: ${response.status}`);
  const bytes = new Uint8Array(GIGAAM_BYTES);
  const reader = response.body.getReader();
  let loaded = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    if (loaded + part.value.length > GIGAAM_BYTES) throw new Error("Файл модели больше ожидаемого");
    bytes.set(part.value, loaded);
    loaded += part.value.length;
    onProgress(loaded);
  }
  if (loaded !== GIGAAM_BYTES) throw new Error("Файл модели скачался не полностью");
  return bytes;
}

const modelUrl = `https://huggingface.co/${GIGAAM_MODEL}/resolve/${REVISION}/${FILE}`;

/** Память браузера — только ускорение: любой её сбой означает, что модель просто скачается. */
async function withCache<T>(use: (cache: Cache) => Promise<T>): Promise<T | null> {
  try {
    return await use(await caches.open(CACHE_NAME));
  } catch {
    return null;
  }
}

/** Файл из памяти браузера не подошёл, а удалить его удаётся не всегда. */
let isSavedBroken = false;

async function readSaved(cache: Cache): Promise<Uint8Array | null> {
  const saved = await cache.match(modelUrl);
  const bytes = saved && new Uint8Array(await saved.arrayBuffer());
  return bytes?.length === GIGAAM_BYTES ? bytes : null;
}

async function fetchModel(onProgress: (loadedBytes: number) => void): Promise<Uint8Array> {
  const saved = isSavedBroken ? null : await withCache(readSaved);
  if (saved) {
    onProgress(saved.length);
    return saved;
  }
  const bytes = await download(modelUrl, onProgress);
  await withCache((cache) => cache.put(modelUrl, new Response(bytes.slice().buffer)));
  return bytes;
}

async function createSession(model: Uint8Array): Promise<InferenceSession> {
  try {
    return await InferenceSession.create(model, { executionProviders: ["wasm"] });
  } catch (error) {
    // Файл мог испортиться в памяти браузера: следующая попытка скачает его заново
    isSavedBroken = true;
    await withCache((cache) => cache.delete(modelUrl));
    throw error;
  }
}

export async function loadGigaam(
  onProgress: (loadedBytes: number) => void,
  localPath?: string,
): Promise<(samples: Float32Array) => Promise<string>> {
  const model = localPath ? await download(`${localPath}${GIGAAM_MODEL}/${FILE}`, onProgress) : await fetchModel(onProgress);
  const session = await createSession(model);

  return async (samples) => {
    const { data, frames } = logMel(atLeast(samples, MIN_SAMPLES));
    const { log_probs: output } = await session.run({
      features: new Tensor("float32", data, [1, MELS, frames]),
      feature_lengths: new Tensor("int64", BigInt64Array.from([BigInt(frames)]), [1]),
    });
    return decodeCtc((await output.getData()) as Float32Array, output.dims[1]);
  };
}
