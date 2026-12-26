import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Frame } from "./chrome";
import { FPS } from "./settings";

export interface Clip {
  from: number;
  to: number;
  speed?: number;
}

/** Пересчёт цвета из картинки в видео. Без него красный и синий заметно уходят от настоящих. */
export const VIDEO_COLOR = "scale=out_color_matrix=bt709:out_range=tv";
export const COLOR_TAGS = "setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709";

/** Промежуточные файлы почти без потерь: сжимает их только последняя сборка. */
export const DRAFT_VIDEO = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "8", "-r", String(FPS)];

/** Запускает ffmpeg и возвращает то, что он написал. */
export function ffmpeg(args: string[], input?: Buffer, logLevel = "error"): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", ["-y", "-hide_banner", "-loglevel", logLevel, ...args], { stdio: ["pipe", "ignore", "pipe"] });
    let log = "";
    child.stderr.on("data", (chunk) => (log += chunk));
    // Если ffmpeg остановился раньше времени, причина придёт в его тексте, а не в ошибке записи
    child.stdin.on("error", () => {});
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(log) : reject(new Error(`ffmpeg: ${log}`))));
    child.stdin.end(input);
  });
}

/** Длина картинки: звук в файле может быть длиннее или короче. */
export function videoSeconds(file: string): number {
  return Number(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration", "-of", "csv=p=0", file], { encoding: "utf8" }));
}

/** Звук сцены: моно, 16 бит. Если он начинается позже картинки, впереди будет тишина. */
export function sceneSound(file: string, rate: number): Int16Array {
  const pcm = execFileSync("ffmpeg", ["-loglevel", "error", "-i", file, "-vn", "-af", "aresample=async=1:first_pts=0", "-ac", "1", "-ar", String(rate), "-f", "s16le", "-"], { maxBuffer: 1 << 26 });
  return new Int16Array(Uint8Array.from(pcm).buffer);
}

/** Собирает ровный видеоряд: на каждый момент берёт последний снятый к нему кадр. */
export async function encodeFrames(frames: Frame[], clips: Clip[], output: string) {
  const files = clips.flatMap(({ from, to, speed = 1 }) => {
    const count = Math.round(((to - from) / speed) * FPS);
    return Array.from({ length: count }, (_, index) => {
      const time = from + (index * speed) / FPS;
      return (frames.findLast((frame) => frame.time <= time) ?? frames[0]).file;
    });
  });
  mkdirSync(dirname(output), { recursive: true });
  const pictures = new Map([...new Set(files)].map((file) => [file, readFileSync(file)]));
  await ffmpeg(
    ["-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-vf", `crop=trunc(iw/2)*2:trunc(ih/2)*2,${VIDEO_COLOR},format=yuv420p,${COLOR_TAGS}`, ...DRAFT_VIDEO, output],
    Buffer.concat(files.map((file) => pictures.get(file)!)),
  );
}
