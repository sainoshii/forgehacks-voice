import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SCAM_TYPES } from "@/lib/domain";
import { EMBEDDING_MODEL } from "@/lib/stages/embed";
import { FOLDS, assignFolds } from "@/lib/stages/folds";
import { STAGE_LABELS, isDemand, type LabelledSegment } from "@/lib/stages/types";
import weights from "@/lib/stages/weights.json";

const EMBEDDING_SIZE = 384;

function readLines<T>(path: string): T[] {
  return readFileSync(path, "utf8").trim().split("\n").map((line) => JSON.parse(line) as T);
}

interface Call {
  id: string;
  lang: string;
  label: "scam" | "legit";
  scamType: string | null;
  text: string;
}

const calls = [...readLines<Call>("data/calls.jsonl"), ...readLines<Call>("data/calls-forgehacks.jsonl")];
const segments = readLines<LabelledSegment>("data/stages.jsonl");
const byCall = Map.groupBy(segments, (s) => s.callId);

describe("размеченные разговоры", () => {
  it("услышанные реплики относятся к известным казахским, по две на каждую: помехи слабее и сильнее", () => {
    const heard = readLines<{ callId: string; index: number; noise: string; text: string }>("data/stages-heard.jsonl");
    const known = new Set(segments.filter((s) => s.callId.startsWith("kk")).map((s) => `${s.callId}/${s.index}`));
    expect(new Set(heard.map((h) => `${h.callId}/${h.index}/${h.noise}`)).size).toBe(heard.length);
    expect(heard).toHaveLength(2 * known.size);
    for (const h of heard) {
      expect(known.has(`${h.callId}/${h.index}`), h.callId).toBe(true);
      expect(h.text.trim()).not.toBe("");
      expect(["moderate", "strong"]).toContain(h.noise);
    }
  });

  it("числа совпадают с data/README.md", () => {
    const count = (lang: string, label: string) => calls.filter((c) => c.lang === lang && c.label === label).length;
    expect(["ru", "kk", "en"].map((lang) => [count(lang, "scam"), count(lang, "legit")])).toEqual([[35, 64], [51, 69], [28, 34]]);
    expect(segments).toHaveLength(1084);
    expect(segments.filter((s) => s.disputed)).toHaveLength(13);
  });

  it("идентификаторы не повторяются, схема известна", () => {
    expect(new Set(calls.map((c) => c.id)).size).toBe(calls.length);
    for (const call of calls) {
      if (call.label === "scam") expect(SCAM_TYPES, call.id).toContain(call.scamType);
      else expect(call.scamType, call.id).toBeNull();
    }
  });

  it("семейства сценариев: каждый звонок не больше одного раза, виды не смешаны", () => {
    const families: string[][] = JSON.parse(readFileSync("data/scenario-families.json", "utf8"));
    const labels = new Map(calls.map((c) => [c.id, c.label]));
    expect(new Set(families.flat()).size).toBe(families.flat().length);
    for (const family of families) {
      expect(family.length).toBeGreaterThan(1);
      expect(new Set(family.map((id) => labels.get(id) ?? "нет такого звонка")).size, family[0]).toBe(1);
      expect(labels.has(family[0]), family[0]).toBe(true);
    }

    const folds = assignFolds(calls.map((c) => c.id), families);
    expect(folds.size).toBe(calls.length);
    for (const family of families) expect(new Set(family.map((id) => folds.get(id))).size, family[0]).toBe(1);
    const sizes = Array.from({ length: FOLDS }, (_, fold) => [...folds.values()].filter((f) => f === fold).length);
    expect(Math.min(...sizes)).toBeGreaterThan(calls.length / FOLDS / 2);
  });

  it("реплики покрывают каждый разговор целиком и по порядку", () => {
    const plain = (text: string) => text.replace(/[—\s]+/g, "");
    for (const call of calls) {
      const rows = byCall.get(call.id) ?? [];
      expect(rows.map((r) => r.index), call.id).toEqual(rows.map((_, i) => i));
      expect(plain(rows.map((r) => r.text).join("")), call.id).toBe(plain(call.text));
    }
  });

  it("в обычных разговорах есть только знакомство, в мошеннических — давление или требование", () => {
    for (const call of calls) {
      const stages = (byCall.get(call.id) ?? []).flatMap((s) => s.stages);
      for (const stage of stages) expect(STAGE_LABELS, call.id).toContain(stage);
      if (call.label === "legit") expect(stages.filter((s) => s !== "contact"), call.id).toEqual([]);
      else expect(stages.some((s) => isDemand(s) || s === "isolation"), call.id).toBe(true);
    }
  });
});

it("веса подходят к модели смысла", () => {
  expect(EMBEDDING_MODEL).toBe("Xenova/multilingual-e5-small");
  for (const { weights: row, bias } of [...Object.values(weights.stages), ...Object.values(weights.upcomingDemand)]) {
    expect(row).toHaveLength(EMBEDDING_SIZE);
    expect([...row, bias].every(Number.isFinite)).toBe(true);
  }
  for (const shares of Object.values(weights.transitions)) {
    expect(Object.values(shares).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
  }
});
