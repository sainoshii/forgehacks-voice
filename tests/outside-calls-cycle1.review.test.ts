import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { viewCall } from "@/lib/call/session";
import { assignFolds } from "@/lib/stages/folds";
import { groupByCall, nextSteps, stateKey, type StageModel } from "@/lib/stages/model";
import { CALL_LANGUAGES, NEXT_STEPS, type LabelledSegment } from "@/lib/stages/types";
import weights from "@/lib/stages/weights.json";

const rows: LabelledSegment[] = readFileSync("data/stages.jsonl", "utf8").trim().split("\n").map(line => JSON.parse(line));
const calls = groupByCall(rows);
const ids = calls.map(([s]) => s.callId);
const families: string[][] = JSON.parse(readFileSync("data/scenario-families.json", "utf8"));
const folds = assignFolds(ids, families);

describe("Новые английские звонки", () => {
  it("добавлены ровно две серии по 20 и 30 звонков, без полных повторов", () => {
    const series = (kind: string, n: number) => Array.from({ length: n }, (_, i) => `en-${kind}-${901 + i}`);
    const added = rows.filter(s => /^en-\w+-9/.test(s.callId));
    expect(added).toHaveLength(461);
    expect(new Set(added.map(s => s.callId))).toEqual(new Set([...series("scam", 20), ...series("legit", 30)]));
    const texts = calls.map(call => call.map(s => s.text).join(" ").toLowerCase().replace(/[^\p{L}]/gu, ""));
    expect(new Set(texts).size).toBe(calls.length);
  });

  it.each([
    ["en-scam-918", "kk-scam-426", "банк просит разрезать карту и передать курьеру"],
    ["en-scam-919", "kk-scam-329", "налог на вывод средств, иначе сгорит весь баланс"],
    ["en-scam-902", "ru-scam-301", "чужая покупка техники, отмена через удалённый доступ"],
  ])("%s и %s должны быть в одном семействе — %s", (a, b) => {
    expect.soft(folds.get(a)).toBe(folds.get(b));
    expect(families.some(f => f.includes(a) && f.includes(b))).toBe(true);
  });

  it.each([
    ["en-scam-906", 7], ["en-scam-910", 10], ["en-scam-917", 10],
  ] as const)("%s[%i] содержит угрозу за разглашение", (id, index) => {
    const row = rows.find(s => s.callId === id && s.index === index)!;
    expect(row.stages, row.text).toEqual(expect.arrayContaining(["isolation", "intimidation"]));
  });

  it("en-scam-907 начинается с представления и угрозы отключения", () => {
    const first = rows.find(s => s.callId === "en-scam-907" && s.index === 0)!;
    expect(first.stages, first.text).toEqual(expect.arrayContaining(["contact", "intimidation"]));
  });

  it("таблица переходов в weights.json согласуется с разметкой без загрузки модели смысла", () => {
    const steps = calls.flatMap(nextSteps);
    const keys = new Set(["*", ...steps.map(s => stateKey(s.reached))]);
    expect(new Set(Object.keys(weights.transitions))).toEqual(keys);
    const transitions: StageModel["transitions"] = weights.transitions;
    for (const key of keys) {
      const samples = steps.filter(s => key === "*" || stateKey(s.reached) === key);
      for (const step of NEXT_STEPS) {
        const hits = samples.reduce((n, s) => n + (s.next.includes(step) ? 1 / s.next.length : 0), 0);
        expect(transitions[key][step], key + "/" + step).toBeCloseTo((hits + 1) / (samples.length + NEXT_STEPS.length), 5);
      }
    }
  });
});

// Первая координата управляет логитом изоляции, вторая — требования доступа.
const off = { weights: [0, 0], bias: -30 };
const model: StageModel = {
  stages: {
    contact: off, intimidation: off, isolation: { weights: [1, 0], bias: 0 },
    demand_code: off, demand_money: off, demand_access: { weights: [0, 1], bias: 0 },
  },
  upcomingDemand: { demand_code: off, demand_money: off, demand_access: off },
  transitions: weights.transitions,
};
const line = (pressure = -30, demand = -30) => ({ text: "Okay.", vector: [pressure, demand] });

describe("Окно и первый сигнал в viewCall", () => {
  it.each(CALL_LANGUAGES)("%s — оба порядка, граница окна и повторный Стоп", language => {
    for (const reverse of [false, true]) {
      const [a, b] = reverse ? [line(10), line(-30, 10)] : [line(-30, 10), line(10)];
      for (const distance of [7, 8]) {
        const utterances = Array.from({ length: 600 }, () => line());
        utterances[293] = a;
        utterances[293 + distance] = b;
        utterances[590] = line(10, 10);
        const stop = distance === 7 ? 300 : 590;
        for (const length of [stop, stop + 1, 600]) {
          const view = viewCall(model, { language, utterances: utterances.slice(0, length) });
          expect(view.warnedAt).toBe(293);
          expect(view.stoppedAt).toBe(length > stop ? stop : null);
          expect(view.assessment.level).toBe(length > stop ? "stop" : "warning");
        }
      }
    }
  });

  it("казахский порог разделяет суммы 1.29 и 1.31", () => {
    const logit = (p: number) => Math.log(p / (1 - p));
    const utterances = [line(logit(0.39), logit(0.90)), line(logit(0.41))];
    expect(viewCall(model, { language: "kk", utterances })).toMatchObject({ warnedAt: 0, stoppedAt: 1 });
    expect(viewCall(model, { language: "en", utterances })).toMatchObject({ warnedAt: 0, stoppedAt: 0 });
  });
});
