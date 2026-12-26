import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sceneSound, videoSeconds } from "../video/encode";

const hasFfmpeg = ["ffmpeg", "ffprobe"].every((tool) => spawnSync(tool, ["-version"]).status === 0);
const RATE = 48_000;
let folder: string;

/** Маленькое видео, в котором картинка и звук разной длины. */
function film({ video, sound, delay = 0 }: { video: number; sound: number; delay?: number }): string {
  const file = join(folder, "scene.mp4");
  execFileSync("ffmpeg", [
    "-loglevel", "error", "-f", "lavfi", "-i", `color=s=32x18:r=30:d=${video}`,
    "-itsoffset", String(delay), "-f", "lavfi", "-i", `aevalsrc=0.1:s=${RATE}:d=${sound}`, "-c:v", "mpeg4", "-c:a", "alac", file,
  ]);
  return file;
}

describe.skipIf(!hasFfmpeg)("снятая сцена", () => {
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "video-encode-"));
  });

  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it("измеряется по картинке, даже если звук длиннее", () => {
    expect(videoSeconds(film({ video: 2, sound: 3 }))).toBeCloseTo(2);
  });

  it("сохраняет задержку звука относительно картинки", () => {
    const samples = sceneSound(film({ video: 3, sound: 2, delay: 1 }), RATE);

    expect(samples.length / RATE).toBeCloseTo(3, 1);
    expect(samples[RATE / 2]).toBe(0);
    expect(samples[RATE * 2]).toBeGreaterThan(3000);
  });
});
