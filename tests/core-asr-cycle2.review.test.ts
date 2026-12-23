import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseWav } from "@/lib/asr/wav";

describe("WAV", () => {
  // Моно, 16 кГц, IEEE float32, один сэмпл 0.5.
  const valid = Buffer.from(
    "524946462800000057415645666d74201000000003000100803e000000fa00000400200064617461040000000000003f",
    "hex",
  );
  it("читает значение сэмпла", () => {
    expect([...parseWav(valid)]).toEqual([0.5]);
  });

  it.each([0, 8, 12, 36])("отклоняет повреждённый идентификатор по смещению %i", (offset) => {
    const bad = Buffer.from(valid);
    bad[offset] |= 0x80;
    expect(() => parseWav(bad)).toThrow();
  });

  it.each([Infinity, -Infinity])("отклоняет %s", (sample) => {
    const bad = Buffer.from(valid);
    bad.writeFloatLE(sample, 44);
    expect(() => parseWav(bad)).toThrow();
  });
});

it("calls.jsonl соответствует описанию выборки в README", () => {
  const lines = readFileSync("data/calls.jsonl", "utf8").replace(/\r?\n$/, "").split(/\r?\n/);
  const ids = new Set<string>();
  const counts: Record<string, number> = {};
  for (const [i, line] of lines.entries()) {
    const row = JSON.parse(line);
    const at = "calls.jsonl, строка " + (i + 1);
    expect(Object.keys(row).sort(), at).toEqual(["id", "label", "lang", "scamType", "source", "text"]);
    expect(row.id, at).toMatch(/^\S+$/);
    expect(ids.has(row.id), at).toBe(false);
    ids.add(row.id);
    expect(["messages", "train-2", "train-3", "train-4", "train-5"], at).toContain(row.source);
    if (row.label === "legit") expect(row.scamType, at).toBeNull();
    else expect(row.scamType, at).toMatch(/\S/);
    expect(typeof row.text === "string" && /\S/.test(row.text), at).toBe(true);
    const turns = row.text.split("\n");
    if (turns.length > 1) expect(turns.every((s: string) => /^— \S/.test(s)), at).toBe(true);
    const key = row.lang + "/" + row.label;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  expect(ids.size).toBe(149);
  expect(counts).toEqual({ "kk/scam": 51, "kk/legit": 44, "ru/scam": 35, "ru/legit": 19 });
});
