import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assignFolds, FOLDS } from "@/lib/stages/folds";
import { demandPrefixes, groupByCall, nextSteps } from "@/lib/stages/model";
import { DEMANDS, STAGE_LABELS, isDemand, type LabelledSegment } from "@/lib/stages/types";
import { hideNumbers } from "@/lib/transcript/hide-numbers";

describe("диктовка кода при смешанной записи", () => {
  it.each([
    ["Код он, он, 5", "Код •••"],
    ["Код он он ноль", "Код •••"],
    ["Код 7 он он", "Код •••"],
    ["Code triple naught", "Code •••"],
    ["Code naught naught naught", "Code •••"],
    ["Code triple nought", "Code •••"],
    ["Код он онтөрт", "Код •••"],
    ["Код он, он, нөл", "Код •••"],
    ["Код 7 раздва", "Код •••"],
    ["Код че\u0301тыре семе\u0301\u0308рки", "Код •••"],
    ["Code o\u0301ne o\u0301ne o\u0301ne", "Code •••"],
    ["Code tripleOdoubleone", "Code •••"],
    ["Code double oh", "Code double oh"],
    ["Он назвал 5 цифр", "Он назвал ••• цифр"],
    ["Oh, triple-check the address.", "Oh, triple-check the address."],
  ])("%s", (input, output) => expect(hideNumbers(input)).toBe(output));

  it.each([
    "ноль один два три четыре пять шесть семь восемь девять",
    "нөл бір екі үш төрт бес алты жеті сегіз тоғыз",
    "zero one two three four five six seven eight nine",
  ])("скрывает все трёхзначные комбинации, включая ведущие нули — %s", (alphabet) => {
    const digits = alphabet.split(" ");
    for (const a of digits) for (const b of digits) for (const c of digits) {
      for (const gap of [" ", ""]) {
        const input = [a, b, c].join(gap);
        expect(hideNumbers(input), input).toBe("•••");
      }
    }
  });
});

describe("данные для docs/stage-model.md", () => {
  const segments: LabelledSegment[] = readFileSync("data/stages.jsonl", "utf8")
    .trim().split("\n").map((line) => JSON.parse(line));
  const calls = groupByCall(segments);
  const families: string[][] = JSON.parse(readFileSync("data/scenario-families.json", "utf8"));

  it("воспроизводит знаменатели прогнозов и единственный звонок без требования", () => {
    const scams = calls.filter(([s]) => s.callId.includes("-scam-"));
    const prefixes = scams.flatMap(demandPrefixes);
    expect(scams).toHaveLength(114);
    expect(scams.flatMap(nextSteps)).toHaveLength(359);
    expect(prefixes).toHaveLength(218);
    const money = prefixes.filter((p) => p.demands.includes("demand_money")).length;
    expect(Math.round(100 * money / prefixes.length)).toBe(58);
    expect(scams.filter((call) => !call.some((s) => s.stages.some(isDemand)))
      .map(([s]) => s.callId)).toEqual(["ru-scam-017"]);
  });

  it("делит сценарии в порядке обучающего скрипта, оставляя оба класса для каждой модели", () => {
    const ids = calls.map(([s]) => s.callId);
    const folds = assignFolds(ids, families);
    expect(families).toHaveLength(54);
    expect(new Set(folds.keys())).toEqual(new Set(ids));
    for (const family of families) expect(new Set(family.map((id) => folds.get(id))).size).toBe(1);
    for (let fold = 0; fold < FOLDS; fold++) {
      const train = calls.filter(([s]) => folds.get(s.callId) !== fold);
      expect(train.length).toBeLessThan(calls.length);
      const labels = train.flat().map((s) => s.stages);
      const targets = train.flatMap(demandPrefixes).map((p) => p.demands);
      for (const l of STAGE_LABELS) expect(new Set(labels.map((row) => row.includes(l))).size).toBe(2);
      for (const d of DEMANDS) expect(new Set(targets.map((row) => row.includes(d))).size).toBe(2);
    }
  });
});
