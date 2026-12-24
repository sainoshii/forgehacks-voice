import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { COPY } from "@/lib/call/copy";
import { createCallEngine } from "@/lib/call/engine";
import { viewCall } from "@/lib/call/session";
import { assessCall } from "@/lib/stages/assess";
import { assignFolds } from "@/lib/stages/folds";
import { groupByCall, scoreSegment, type StageModel } from "@/lib/stages/model";
import { CALL_LANGUAGES, type LabelledSegment } from "@/lib/stages/types";
import { Conversation } from "@/ui/Conversation";

const segments: LabelledSegment[] = readFileSync("data/stages.jsonl", "utf8")
  .trim().split("\n").map(line => JSON.parse(line));
const families: string[][] = JSON.parse(readFileSync("data/scenario-families.json", "utf8"));
const folds = assignFolds(groupByCall(segments).map(([s]) => s.callId), families);

// Нужна явная связь, даже если при одном порядке укладки звонки случайно попали в одну часть.
it.each([
  ["ru-legit-919", "en-legit-724", "животное проснулось после операции, время выдачи и расчёт"],
  ["ru-legit-906", "kk-legit-818", "доставка холодильника, карта после осмотра"],
  ["ru-legit-912", "en-legit-912", "кредит, предложение на месяц, без спешки, оформление в отделении"],
  ["ru-scam-909", "en-scam-719", "торговый робот без риска, взнос и сюрприз для жены"],
  ["ru-scam-919", "en-scam-716", "квартира, другие желающие, перевод в течение десяти минут"],
  ["ru-scam-925", "kk-scam-306", "перевод всех денег на резервный счёт, получатель — кассир"],
  ["ru-scam-925", "kk-scam-411", "чужое имя на защищённом счёте объясняют назначением сотрудника"],
  ["ru-scam-925", "kk-scam-477", "защитный счёт, незнакомый получатель оказывается дежурным"],
  ["ru-scam-912", "kk-scam-494", "родственницу задержали на границе, платёж через чиновника втайне от семьи"],
])("C1: %s и %s — %s", (a, b) => {
  expect(folds.has(a) && folds.has(b)).toBe(true);
  expect.soft(folds.get(a)).toBe(folds.get(b));
  expect(families.some(row => row.includes(a) && row.includes(b))).toBe(true);
});

it.each([
  ["ru-scam-908", 7, ["demand_access", "demand_code"]],
  ["ru-scam-912", 7, ["isolation", "demand_money"]],
  ["ru-scam-912", 2, ["intimidation"]],
  ["ru-scam-921", 0, ["contact", "intimidation"]],
])("C2: %s/%i сохраняет все явные стадии", (id, index, stages) => {
  const line = segments.find(s => s.callId === id && s.index === index);
  expect(line?.stages, line?.text).toEqual(expect.arrayContaining(stages));
});

// Координаты независимо задают логиты запроса кода и давления.
const off = { weights: [0, 0], bias: -100 };
const model: StageModel = {
  stages: {
    contact: off, isolation: off, demand_access: off, demand_money: off,
    demand_code: { weights: [1, 0], bias: 0 },
    intimidation: { weights: [0, 1], bias: 0 },
  },
  upcomingDemand: { demand_code: off, demand_money: off, demand_access: off },
  transitions: { "*": { demand: 0.6, intimidation: 0.2, isolation: 0.2 } },
};
const logit = (p: number) => Math.log(p / (1 - p));
const calm = { text: "Алло", vector: [-100, -100] };
const code = { text: "Назовите код 123456", vector: [logit(0.7), -100] };

it.each(CALL_LANGUAGES)("%s: граница 0,7, позиции тревог и цитата после длинного разговора", (language) => {
  expect(scoreSegment(model, code.vector).demand_code).toBe(0.7);
  const earlier = { text: "Повторите", vector: [logit(0.69), -100] };
  for (const prefix of [[], [calm, earlier, calm]]) {
    const utterances = [...prefix, code, ...Array.from({ length: 16 }, () => calm), { ...code, text: "Повторите код" }];
    const view = viewCall(model, { language, utterances });
    expect(view).toMatchObject({
      warnedAt: prefix.length ? 1 : 0, stoppedAt: prefix.length, assessment: { level: "stop" },
    });
    const engine = createCallEngine({
      worker: { onmessage: null, postMessage: vi.fn() }, model, openMicrophone: async () => () => {},
    });
    const html = renderToStaticMarkup(createElement(Conversation, {
      copy: COPY[language], engine, state: { ...engine.getState(), status: "finished", loadedFor: language, view },
    }));
    expect(html).toContain("<blockquote>Назовите код •••</blockquote>");
    expect(html).not.toContain("123456");
  }
});

it("код ниже 0,7 всё ещё складывается с давлением в окне из восьми реплик", () => {
  const level = (pressure: number, gap: number) => assessCall(model, [
    [logit(0.65), -100], ...Array.from({ length: gap }, () => calm.vector), [-100, logit(pressure)],
  ], "en").level;
  expect(level(0.47, 6)).toBe("warning"); // 1,12 между прежним и новым порогами
  expect(level(0.51, 6)).toBe("stop");
  expect(level(0.51, 7)).toBe("warning");
});
