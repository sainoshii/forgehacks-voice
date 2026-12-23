/**
 * Проверка распознавания речи на живых записях FLEURS (Google, CC BY 4.0), лежащих в `.cache/fleurs`.
 *
 *   npm run asr:check -- --model onnx-community/whisper-small --dtype q4 --device webgpu --clips 8
 *
 * Печатает долю ошибок по словам (WER) и символам (CER) и скорость: RTF < 1 — быстрее реального времени.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { env, pipeline, type DataType, type DeviceType } from "@huggingface/transformers";
import { charErrors, errorRate, wordErrors, type ErrorCount } from "../src/lib/asr/metrics";
import { SAMPLE_RATE, parseWav } from "../src/lib/asr/wav";

/** Whisper слушает окно в 30 с; более длинные записи пришлось бы резать. */
const MAX_SECONDS = 28;
const FLEURS_DIR = join(".cache", "fleurs");
const LANGS = [
  { config: "ru_ru", whisper: "russian" },
  { config: "en_us", whisper: "english" },
  { config: "kk_kz", whisper: "kazakh" },
];

const { values: args } = parseArgs({
  options: {
    model: { type: "string", default: "onnx-community/whisper-small" },
    dtype: { type: "string", default: "q4" },
    device: { type: "string", default: "webgpu" },
    clips: { type: "string", default: "8" },
    show: { type: "boolean", default: false },
  },
});

const clipLimit = Number(args.clips);
if (!Number.isSafeInteger(clipLimit) || clipLimit <= 0) {
  throw new Error(`--clips должен быть положительным целым числом, получено «${args.clips}»`);
}

interface Clip {
  audio: Float32Array;
  text: string;
}

/** Первые подходящие клипы по имени файла: выбор не зависит от результата распознавания. */
function loadClips(config: string, limit: number): Clip[] {
  const dir = join(FLEURS_DIR, config);
  const texts = new Map(
    readFileSync(join(dir, "test.tsv"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split("\t"))
      .map((columns) => [columns[1], columns[2]] as const),
  );
  const clips: Clip[] = [];
  for (const file of readdirSync(join(dir, "test")).sort()) {
    if (clips.length === limit) break;
    const text = texts.get(file);
    if (!text) continue;
    try {
      const audio = parseWav(readFileSync(join(dir, "test", file)));
      if (audio.length <= MAX_SECONDS * SAMPLE_RATE) clips.push({ audio, text });
    } catch (error) {
      console.warn(`пропуск ${join(dir, "test", file)}: ${(error as Error).message}`);
    }
  }
  if (clips.length === 0) throw new Error(`${config}: нет подходящих клипов в ${join(dir, "test")}`);
  return clips;
}

// Данные проверяются до загрузки модели: иначе об ошибке узнаём после сотен мегабайт
const samples = LANGS.map((lang) => ({ ...lang, clips: loadClips(lang.config, clipLimit) }));

env.cacheDir = join(".cache", "models");
const asr = await pipeline("automatic-speech-recognition", args.model, {
  dtype: args.dtype as DataType,
  device: args.device as DeviceType,
});
await asr(new Float32Array(SAMPLE_RATE), { language: "russian", task: "transcribe" }); // прогрев

console.log(`${args.model} · ${args.dtype} · ${args.device}`);
for (const { config, whisper, clips } of samples) {
  const words: ErrorCount[] = [];
  const chars: ErrorCount[] = [];
  let audioSeconds = 0;
  let workSeconds = 0;
  for (const { audio, text } of clips) {
    const started = performance.now();
    const output = await asr(audio, { language: whisper, task: "transcribe" });
    workSeconds += (performance.now() - started) / 1000;
    audioSeconds += audio.length / SAMPLE_RATE;
    const heard = Array.isArray(output) ? output.map((o) => o.text).join(" ") : output.text;
    words.push(wordErrors(text, heard));
    chars.push(charErrors(text, heard));
    if (args.show) console.log(`  эталон:  ${text}\n  услышал: ${heard}\n`);
  }
  console.log(
    `${config}: клипов ${clips.length}, WER ${(errorRate(words) * 100).toFixed(1)}%, ` +
      `CER ${(errorRate(chars) * 100).toFixed(1)}%, RTF ${(workSeconds / audioSeconds).toFixed(2)}, ` +
      `на клип ${(workSeconds / clips.length).toFixed(1)} с`,
  );
}
