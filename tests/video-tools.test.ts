import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SCENES } from "../video/timeline";

// Запускаются сами скрипты, но файлы, Chrome и ffmpeg подменены: рабочие материалы не меняются.
const argv = process.argv;
const write = vi.fn<(file: string, content: string) => void>();
const encode = vi.fn<(args: string[], input?: Buffer) => Promise<string>>(async () => "{}");
const chrome = {
  open: vi.fn(async () => {}),
  evaluate: async () => 100,
  screenshot: async () => {},
  close: vi.fn(async () => {}),
};
const openChrome = vi.fn(async () => chrome);

const VOICE_LEVEL = 2000;

/** Десятая доля секунды ровного голоса: моно, 16 бит, 48 кГц. */
function wav(level = VOICE_LEVEL): Buffer {
  const size = 9600;
  const file = Buffer.alloc(44 + size);
  file.write("RIFF");
  file.writeUInt32LE(file.length - 8, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(48_000, 24);
  file.writeUInt32LE(96_000, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(size, 40);
  for (let at = 44; at < file.length; at += 2) file.writeInt16LE(level, at);
  return file;
}

function spokenText(file: string): string {
  const [, scene, index] = /([a-z]+)-(\d+)\.txt$/.exec(file)!;
  return SCENES.find(({ id }) => id === scene)!.lines[Number(index)].text;
}

const readVoice = (file: string) => (file.endsWith(".txt") ? spokenText(file) : wav());
const plannedSeconds = (file: string) => SCENES.find(({ id }) => file.endsWith(`${id}.mp4`))!.seconds;
const read = vi.fn<(file: string) => string | Buffer>();
const videoSeconds = vi.fn<(file: string) => number>();
const CALL_LEVEL = 1000;
const sceneSound = vi.fn((file: string) => new Int16Array(plannedSeconds(file) * 48_000).fill(CALL_LEVEL));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  read.mockImplementation(readVoice);
  videoSeconds.mockImplementation(plannedSeconds);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.doMock("node:fs", () => ({ readFileSync: read, writeFileSync: write, mkdirSync: vi.fn() }));
  vi.doMock("../video/chrome", () => ({ openChrome }));
  vi.doMock("../video/encode", () => ({ ffmpeg: encode, videoSeconds, sceneSound, COLOR_TAGS: "", VIDEO_COLOR: "", DRAFT_VIDEO: [] }));
});

afterEach(() => {
  process.argv = argv;
  vi.doUnmock("node:fs");
  vi.doUnmock("../video/chrome");
  vi.doUnmock("../video/encode");
  vi.restoreAllMocks();
});

function build(...skipped: string[]) {
  process.argv = ["node", "video/build.ts", "notes/video-short", ...skipped];
  return import("../video/build");
}

function record(name: string) {
  process.argv = ["node", "video/record.ts", name];
  return import("../video/record");
}

it("без сцены live сдвигает следующие субтитры на её длину", async () => {
  await build("live");

  const subtitles = write.mock.calls.at(-1)![1];
  expect(subtitles.match(/-->/g)).toHaveLength(35);
  expect(subtitles).toContain("00:01:36,400 -->");
  expect(subtitles).not.toContain("And this is live");
  expect(encode.mock.calls.at(-1)![0]).toContain("159");
});

/** Громкость собранного звука в эту секунду ролика, в тех же единицах, что у записей. */
function levelAt(second: number): number {
  const track = encode.mock.calls.find(([, input]) => input)![1]!;
  return Math.round(track.readFloatLE(Math.round(second * 48_000) * 4) * 32_768);
}

const liveIndex = SCENES.findIndex(({ id }) => id === "live");
const live = SCENES[liveIndex];
const liveStart = SCENES.slice(0, liveIndex).reduce((sum, { seconds }) => sum + seconds, 0);
const firstLine = liveStart + live.lines[0].at! + 0.05;

it("в сцене live слышен звонок, а под голосом диктора он тише", async () => {
  await build();

  expect(levelAt(liveStart - 0.01)).toBe(0);
  expect(levelAt(firstLine)).toBe(VOICE_LEVEL + CALL_LEVEL * 0.3);
  expect(levelAt(liveStart + live.seconds / 2)).toBe(CALL_LEVEL);
  expect(levelAt(liveStart + live.seconds + 0.01)).toBe(0);
});

it("не срезает громкие места, где голос складывается со звонком", async () => {
  read.mockImplementation((file) => (file.endsWith("live-0.wav") ? wav(30_000) : readVoice(file)));
  sceneSound.mockImplementationOnce(() => new Int16Array(live.seconds * 48_000).fill(20_000));

  await build();

  expect(levelAt(firstLine)).toBe(36_000);
});

it.each([
  ["обрывается", new Int16Array(48_000).fill(CALL_LEVEL)],
  ["пустой", new Int16Array(live.seconds * 48_000)],
])("не собирает ролик, если звук сцены %s", async (_, samples) => {
  sceneSound.mockImplementationOnce(() => samples);

  await expect(build()).rejects.toThrow("live");
});

it("не принимает опечатку в имени пропускаемой сцены", async () => {
  await expect(build("lvie")).rejects.toThrow("lvie");
});

it("не принимает оборванную запись голоса", async () => {
  read.mockImplementation((file) => (file.endsWith("hook-1.wav") ? wav().subarray(0, 140) : readVoice(file)));

  await expect(build("live")).rejects.toThrow("hook-1.wav");
});

it("не принимает голос, записанный для прежнего текста", async () => {
  read.mockImplementation((file) => (file.endsWith("scam-9.txt") ? "It used to say this." : readVoice(file)));

  await expect(build("live")).rejects.toThrow("scam-9");
});

it("не собирает ролик из сцены короче, чем в сценарии", async () => {
  videoSeconds.mockImplementation((file) => plannedSeconds(file) - (file.endsWith("scam.mp4") ? 1 : 0));

  await expect(build("live")).rejects.toThrow("scam");
  expect(encode).not.toHaveBeenCalled();
});

it("закрывает Chrome, если приложение не открылось", async () => {
  chrome.open.mockRejectedValueOnce(new Error("приложение не запущено"));

  await expect(record("scam")).rejects.toThrow("приложение не запущено");
  expect(chrome.close).toHaveBeenCalledOnce();
});

it("не открывает Chrome для неизвестной съёмки", async () => {
  await expect(record("constructor")).rejects.toThrow("Что снимать");
  expect(openChrome).not.toHaveBeenCalled();
});
