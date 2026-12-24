import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { assessCall } from "@/lib/stages/assess";
import { assignFolds, FOLDS, groupOf } from "@/lib/stages/folds";
import { groupByCall, scoreSegment, type StageModel } from "@/lib/stages/model";
import { CALL_LANGUAGES, isDemand, type LabelledSegment } from "@/lib/stages/types";

const rows: LabelledSegment[] = readFileSync("data/stages.jsonl", "utf8")
  .trim().split("\n").map(line => JSON.parse(line));
const calls = new Map(groupByCall(rows).map(call => [call[0].callId, call]));
const families: string[][] = JSON.parse(readFileSync("data/scenario-families.json", "utf8"));
const folds = assignFolds([...calls.keys()], families);

it("числа одного разбиения совпадают в описании модели, README, Devpost и ролике", () => {
  const table = readFileSync("docs/stage-model.md", "utf8").split("\n");
  const readme = readFileSync("README.md", "utf8").replaceAll("**", "").split("\n");
  const jury = ["docs/devpost.md", "docs/video-script.md"].map(path => readFileSync(path, "utf8"));
  for (const name of ["English", "Russian", "Kazakh"]) {
    const numbers = (lines: string[]) => lines.find(line => line.startsWith("| " + name + " |"))!
      .match(/\d+/g)!.map(Number);
    const [hits, scams, recall, early, timely, errors, ordinary, falseRate] = numbers(table);
    expect(numbers(readme), name).toEqual([hits, scams, recall, early, scams, timely, errors, ordinary, falseRate]);
    if (name === "English") {
      for (const text of jury) {
        expect(text).toContain(hits + " of " + scams);
        expect(text).toContain(errors + " of " + ordinary);
      }
      expect(jury[0]).toContain(early + " of the " + scams);
    }
  }
});

it("каждая проверочная часть содержит оба вида звонков каждого языка", () => {
  for (const language of CALL_LANGUAGES) {
    for (const kind of ["legit", "scam"]) {
      const group = language + "-" + kind;
      const counts = Array.from({ length: FOLDS }, (_, i) =>
        [...folds].filter(([id, f]) => groupOf(id) === group && f === i).length);
      expect(Math.min(...counts), group + " " + counts.join(", ")).toBeGreaterThan(0);
    }
  }
});

it("перечень спорных меток совпадает с корпусом по звонку и позиции без повторов", () => {
  const doc = readFileSync("docs/disputed-labels.md", "utf8");
  const listed = [...doc.matchAll(/^\| ([a-z]{2}-(?:scam|legit)-\d+), (\d+):/gm)].map(m => m[1] + "/" + m[2]);
  const actual = rows.filter(s => s.disputed).map(s => s.callId + "/" + s.index);
  expect(listed.sort()).toEqual(actual.sort());
});

it.each([
  ["ru-scam-023", 3], ["ru-scam-930", 4], ["en-scam-910", 7],
] as const)("%s/%i — спорный запрос остатков учитывается как первое требование", (id, index) => {
  const call = calls.get(id)!;
  expect(call.find(s => s.stages.some(isDemand))).toMatchObject({
    index, stages: ["demand_code"], disputed: true,
  });
});

it("ru-scam-928/4 — сообщение матери о потере сознания сына требует метки страха или разбора", () => {
  // Как в ru-scam-324/2, объяснение, почему близкий не может говорить, само по себе пугает.
  const line = calls.get("ru-scam-928")![4];
  expect(line.stages.includes("intimidation") || line.disputed === true, line.text).toBe(true);
});

// Три независимых логита требований. Давление во всех репликах практически нулевое.
const off = { weights: [0, 0, 0], bias: -100 };
const model: StageModel = {
  stages: {
    contact: off, isolation: off, intimidation: off,
    demand_code: { weights: [1, 0, 0], bias: 0 },
    demand_money: { weights: [0, 1, 0], bias: 0 },
    demand_access: { weights: [0, 0, 1], bias: 0 },
  },
  transitions: { "*": { demand: 0.6, isolation: 0.2, intimidation: 0.2 } },
  upcomingDemand: { demand_code: off, demand_money: off, demand_access: off },
};
const logit = (p: number) => Math.log(p / (1 - p));
it.each(CALL_LANGUAGES)("%s — порог 0,7 применяется к коду отдельно даже при сильных других требованиях", lang => {
  const below = [logit(0.699999), 10, 10];
  const at = [logit(0.7), -100, -100];
  expect(scoreSegment(model, below).demand_code).toBeLessThan(0.7);
  expect(scoreSegment(model, at).demand_code).toBe(0.7);
  const repeated = Array.from({ length: 17 }, () => below);
  expect(assessCall(model, repeated, lang).level).toBe("warning");
  expect(assessCall(model, [...repeated, at, ...repeated], lang).level).toBe("stop");
});
