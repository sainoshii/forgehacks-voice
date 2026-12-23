import { expect, it, vi } from "vitest";

// Синтетические WAV по обе стороны границы, без файлов и загрузки модели.
const { transcribe, clips } = vi.hoisted(() => {
  function wav(samples: number) {
    const header = Buffer.from(
      "524946460000000057415645666d74201000000003000100803e000000fa0000040020006461746100000000",
      "hex",
    );
    header.writeUInt32LE(36 + samples * 4, 4);
    header.writeUInt32LE(samples * 4, 40);
    return Buffer.concat([header, Buffer.alloc(samples * 4)]);
  }
  return {
    transcribe: vi.fn(async (audio: Float32Array) => ({ text: audio.length ? "тест" : "" })),
    clips: new Map([["a.wav", wav(448_001)], ["b.wav", wav(448_000)]]),
  };
});

vi.mock("@huggingface/transformers", () => ({ env: {}, pipeline: async () => transcribe }));
vi.mock("node:fs", () => ({
  readdirSync: () => [...clips.keys()],
  readFileSync: (path: string) => path.endsWith("test.tsv")
    ? "0\ta.wav\tтест\n1\tb.wav\tтест\n"
    : clips.get(path.slice(-5)),
}));

it("пропускает 28 с + 1 сэмпл и принимает ровно 28 с для каждого языка", async () => {
  const argv = process.argv;
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    process.argv = ["node", "asr-check.ts", "--clips=1"];
    await import("../scripts/asr-check");
    expect(transcribe.mock.calls.map(([audio]) => audio.length)).toEqual([
      16_000, 448_000, 448_000, 448_000,
    ]);
  } finally {
    process.argv = argv;
    log.mockRestore();
  }
});
