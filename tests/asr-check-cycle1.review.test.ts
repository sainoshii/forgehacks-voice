import { basename } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Запускаем реальную точку входа с файлами в памяти и без загрузки Transformers.js.
const { files, pipeline, transcribe, readTsv } = vi.hoisted(() => ({
  files: new Map<string, Buffer>(),
  pipeline: vi.fn(),
  transcribe: vi.fn(),
  readTsv: vi.fn(),
}));

vi.mock("@huggingface/transformers", () => ({ env: {}, pipeline }));
vi.mock("node:fs", () => ({
  readdirSync: () => [...files.keys()],
  readFileSync: (path: string) => path.endsWith("test.tsv")
    ? readTsv(path)
    : files.get(basename(path)),
}));

function chunk(id: string, body: Buffer, size = body.length) {
  const header = Buffer.alloc(8);
  header.write(id);
  header.writeUInt32LE(size, 4);
  return Buffer.concat([header, body, Buffer.alloc(body.length % 2)]);
}

function wave(...chunks: Buffer[]) {
  const header = Buffer.from("RIFF....WAVE");
  header.writeUInt32LE(4 + chunks.reduce((sum, part) => sum + part.length, 0), 4);
  return Buffer.concat([header, ...chunks]);
}

const format = Buffer.alloc(16);
format.writeUInt16LE(3);
format.writeUInt16LE(1, 2);
format.writeUInt32LE(16_000, 4);
format.writeUInt32LE(64_000, 8);
format.writeUInt16LE(4, 12);
format.writeUInt16LE(32, 14);
const fmt = chunk("fmt ", format);
const data = chunk("data", Buffer.alloc(64_000));
const valid = wave(fmt, data);
const originalArgs = process.argv;

async function run(clips = "1") {
  process.argv = ["node", "asr-check.ts", "--clips=" + clips];
  await import("../scripts/asr-check");
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  files.clear();
  readTsv.mockImplementation(() =>
    [...files.keys()].map((file) => ["0", file, "тест"].join("\t")).join("\n"),
  );
  pipeline.mockResolvedValue(transcribe);
  transcribe.mockResolvedValue({ text: "тест" });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  process.argv = originalArgs;
  vi.restoreAllMocks();
});

describe("отбор и RTF", () => {
  it("сортирует по имени, пропускает длинный клип, учитывает padding и исключает прогрев", async () => {
    files.set("d.wav", wave(fmt, chunk("data", Buffer.alloc(3 * 64_000))));
    files.set("b.wav", wave(chunk("JUNK", Buffer.alloc(1)), fmt, data));
    files.set("a.wav", wave(fmt, chunk("data", Buffer.alloc(28 * 64_000 + 4))));
    files.set("c.wav", wave(fmt, chunk("data", Buffer.alloc(2 * 64_000))));
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    transcribe.mockImplementation(async () => {
      now += 150;
      return { text: "тест" };
    });
    await run("2");
    expect(transcribe.mock.calls.map(([audio]) => audio.length)).toEqual([
      16_000, 16_000, 32_000, 16_000, 32_000, 16_000, 32_000,
    ]);
    for (const lang of ["ru_ru", "en_us", "kk_kz"]) {
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining(
        lang + ": клипов 2, WER 0.0%, CER 0.0%, RTF 0.10",
      ));
    }
  });
});

describe("проверка входа до загрузки модели", () => {
  it.each(["abc", "1.5", "0", "-2", "Infinity"])("отклоняет --clips %s", async (value) => {
    files.set("a.wav", valid);
    await expect(run(value)).rejects.toThrow(/clips/i);
    expect(pipeline).not.toHaveBeenCalled();
  });

  it("указывает пустой набор или его путь", async () => {
    await expect(run()).rejects.toThrow(/ru_ru|fleurs/i);
    expect(pipeline).not.toHaveBeenCalled();
  });

  it("при отсутствии test.tsv сообщает путь до запуска pipeline", async () => {
    readTsv.mockImplementation((path: string) => {
      throw Object.assign(new Error("ENOENT: " + path), { code: "ENOENT", path });
    });
    await expect(run()).rejects.toThrow(/ru_ru.*test\.tsv/);
    expect(pipeline).not.toHaveBeenCalled();
  });
});

describe("WAV", () => {
  const badHeader = Buffer.from(valid);
  badHeader.write("XXXX");
  const badSize = Buffer.from(valid);
  badSize.writeUInt32LE(4, 4);
  const nan = Buffer.alloc(4);
  nan.writeFloatLE(NaN);

  it.each([
    ["обрезанный data", wave(fmt, chunk("data", Buffer.alloc(4), 8))],
    ["обрезанный fmt", wave(chunk("fmt ", Buffer.alloc(2), 16))],
    ["неполный float32", wave(fmt, chunk("data", Buffer.alloc(3)))],
    ["нет fmt", wave(data)],
    ["не RIFF", badHeader],
    ["данные вне RIFF", badSize],
    ["нет сэмплов", wave(fmt, chunk("data", Buffer.alloc(0)))],
    ["NaN", wave(fmt, chunk("data", nan))],
  ] as const)("пропускает повреждённый файл с указанием пути: %s", async (_, invalid) => {
    files.set("bad.wav", invalid);
    files.set("good.wav", valid);
    await run();
    expect.soft(console.warn).toHaveBeenCalledWith(expect.stringContaining("bad.wav"));
    expect(transcribe.mock.calls.slice(1).map(([audio]) => audio.length)).toEqual([
      16_000, 16_000, 16_000,
    ]);
  });
});
