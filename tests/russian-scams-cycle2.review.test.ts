import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { assessCall } from "@/lib/stages/assess";
import { assignFolds } from "@/lib/stages/folds";
import { groupByCall, type StageModel } from "@/lib/stages/model";
import { CALL_LANGUAGES, type LabelledSegment } from "@/lib/stages/types";

const rows: LabelledSegment[] = readFileSync("data/stages.jsonl", "utf8")
  .trim().split("\n").map(line => JSON.parse(line));
const families: string[][] = JSON.parse(readFileSync("data/scenario-families.json", "utf8"));
const folds = assignFolds(groupByCall(rows).map(([first]) => first.callId), families);

it.each([
  ["ru-scam-907", "ru-scam-005", "сообщник в банке, перевод через терминал на защищённый счёт втайне"],
  ["ru-scam-911", "kk-scam-319", "следователь, чужие деньги на счёте, перевод на экспертизу, запрет советоваться"],
  ["ru-scam-904", "en-scam-709", "покупатель по объявлению, неожиданная проверка, это нормально, нужен код"],
  ["kk-legit-913", "en-legit-701", "можно забрать заказ, открыты ли в воскресенье, да, до шести"],
])("C1: %s и %s — %s", (a, b) => {
  expect(folds.has(a) && folds.has(b)).toBe(true);
  expect(families.some(f => f.includes(a) && f.includes(b)),
    `Части ${folds.get(a)} и ${folds.get(b)}. Нужна явная связь для повторных делений.`).toBe(true);
  expect(folds.get(a)).toBe(folds.get(b));
});

const segment = (id: string, index: number) => rows.find(s => s.callId === id && s.index === index)!;

it.each([
  ["ru-scam-910", 7, ["demand_money", "isolation"]], // скрыть назначение перевода, как в ru-scam-306/2
  ["ru-scam-919", 7, ["isolation", "intimidation"]], // угроза блокировки за обращение в поддержку
  ["ru-scam-926", 2, ["intimidation"]], // компрометация карты ещё до рассказа о покупке
] as const)("C2: %s/%i сохраняет явные признаки", (id, index, expected) => {
  const row = segment(id, index);
  expect(row.stages, row.text).toEqual(expect.arrayContaining([...expected]));
});

it("C3: при расхождении в трёх примерах запрос остатков как запрос кода отмечен спорным", () => {
  // При сохранении разногласий не выдавать спорное требование кода за однозначное.
  const probes = [segment("ru-scam-023", 3), segment("ru-scam-930", 4), segment("en-scam-910", 7)];
  const asksCode = probes.map(s => s.stages.includes("demand_code"));
  if (new Set(asksCode).size > 1) {
    for (const s of probes.filter(s => s.stages.includes("demand_code"))) {
      expect(s.disputed, s.text).toBe(true);
    }
  }
});

it("сводка в stage-model совпадает с суммой трёх языков и знаменателями корпуса", () => {
  const doc = readFileSync("docs/stage-model.md", "utf8");
  const totals = [0, 0, 0, 0, 0];
  for (const [name, lang] of [["Russian", "ru"], ["Kazakh", "kk"], ["English", "en"], ["All", ""]]) {
    const line = doc.split("\n").find(l => l.startsWith(`| ${name} |`))!;
    const [caught, scams, recall, timely, early, falseStops, legit, falseRate] = line.match(/\d+/g)!.map(Number);
    const ids = [...folds.keys()].filter(id => id.startsWith(lang));
    expect(scams).toBe(ids.filter(id => id.includes("-scam-")).length);
    expect(legit).toBe(ids.filter(id => id.includes("-legit-")).length);
    expect([recall, early, falseRate]).toEqual([
      Math.round(100 * caught / scams), Math.round(100 * timely / scams), Math.round(100 * falseStops / legit),
    ]);
    const counts = [caught, scams, timely, falseStops, legit];
    if (lang) counts.forEach((n, i) => { totals[i] += n; });
    else expect(counts).toEqual(totals);
  }
});

// Независимые оценки запроса кода и давления. Текст и эмбеддер здесь не участвуют.
const off = { weights: [0, 0], bias: -100 };
const model: StageModel = {
  stages: {
    contact: off, isolation: off, demand_money: off, demand_access: off,
    demand_code: { weights: [1, 0], bias: 0 },
    intimidation: { weights: [0, 1], bias: 0 },
  },
  upcomingDemand: { demand_money: off, demand_access: off, demand_code: off },
  transitions: { "*": { demand: 0.6, intimidation: 0.2, isolation: 0.2 } },
};
const logit = (p: number) => Math.log(p / (1 - p));
it.each(CALL_LANGUAGES)("C4: %s — распознанный запрос кода и самостоятельный Стоп имеют разные пороги", lang => {
  const result = (p: number, pressure = 0.001) => assessCall(model, [[logit(p), logit(pressure)]], lang);
  expect(result(0.69)).toMatchObject({ stage: "demand", level: "warning" });
  expect(result(0.70).level).toBe("stop");
  expect(result(0.69, 0.62).level).toBe("stop");
});
