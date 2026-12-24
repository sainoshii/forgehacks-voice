import { describe, expect, it } from "vitest";
import { assessCall } from "@/lib/stages/assess";
import { predict, train, type LinearModel } from "@/lib/stages/linear";
import {
  demandPrefixes,
  meanVector,
  nextSteps,
  stateKey,
  trainStageModel,
  upcomingDemand,
  type EmbeddedSegment,
  type StageModel,
} from "@/lib/stages/model";
import { STAGE_LABELS, type LabelledSegment, type StageLabel } from "@/lib/stages/types";

/** Вектор вместо смысла: по одной координате на метку, поэтому ответы модели задаются прямо. */
const vectorOf = (...labels: StageLabel[]) => STAGE_LABELS.map((label) => Number(labels.includes(label)));
const unit = (label: StageLabel, gain = 10): LinearModel => ({
  weights: STAGE_LABELS.map((l) => (l === label ? gain : 0)),
  bias: -gain / 2,
});
const model: StageModel = {
  stages: Object.fromEntries(STAGE_LABELS.map((l) => [l, unit(l)])) as StageModel["stages"],
  upcomingDemand: {
    demand_code: { weights: [0, 0, 0, 0, 0, 0], bias: 2 },
    demand_money: { weights: [0, 0, 0, 0, 0, 0], bias: -2 },
    demand_access: { weights: [0, 0, 0, 0, 0, 0], bias: -2 },
  },
  transitions: {
    "*": { intimidation: 0.2, isolation: 0.2, demand: 0.6 },
    "contact+intimidation": { intimidation: 0.1, isolation: 0.1, demand: 0.8 },
  },
};

const segment = (index: number, ...stages: StageLabel[]): LabelledSegment => ({ callId: "ru-scam-1", index, text: "—", stages });

describe("логистическая регрессия", () => {
  const vectors = [[0, 1], [0.1, 0.9], [1, 0], [0.9, 0.2], [0.2, 1.1], [1.1, 0.1]];
  const labels = [false, false, true, true, false, true];

  it("разделяет разделимые примеры", () => {
    const fitted = train(vectors, labels);
    vectors.forEach((v, i) => expect(predict(fitted, v) > 0.5).toBe(labels[i]));
  });

  it("обучается одинаково при повторе", () => {
    expect(train(vectors, labels)).toEqual(train(vectors, labels));
  });

  it("отказывается учиться на одном классе и считать вектор чужой длины", () => {
    expect(() => train(vectors, labels.map(() => true))).toThrow(/обоих классов/);
    expect(() => predict(unit("contact"), [1])).toThrow(/Длина вектора/);
  });
});

describe("разбор хода звонка", () => {
  const call = [segment(0, "contact"), segment(1), segment(2, "intimidation"), segment(3, "demand_code", "isolation")];

  it("находит следующий шаг, пропуская ответы жертвы", () => {
    expect(nextSteps(call).map(({ at, reached, next }) => [at, stateKey(reached), next])).toEqual([
      [0, "contact", ["intimidation"]],
      [1, "contact", ["intimidation"]],
      [2, "contact+intimidation", ["isolation", "demand"]],
    ]);
  });

  it("берёт начало звонка только до первого требования", () => {
    expect(demandPrefixes(call).map(({ prefix, demands }) => [prefix.length, demands])).toEqual([
      [1, ["demand_code"]],
      [2, ["demand_code"]],
      [3, ["demand_code"]],
    ]);
    expect(demandPrefixes([segment(0, "demand_money")])).toEqual([]);
    expect(demandPrefixes([segment(0, "contact")])).toEqual([]);
  });

  it("усредняет векторы и не принимает пустой список", () => {
    expect(meanVector([[0, 2], [2, 4]])).toEqual([1, 3]);
    expect(() => meanVector([])).toThrow(/Нет реплик/);
  });
});

describe("оценка звонка", () => {
  it("пустой звонок спокоен", () => {
    expect(assessCall(model, [], "ru")).toEqual({ level: "calm", stage: null, reached: [], nextMoves: [] });
  });

  it("обычное знакомство не вызывает тревоги и не пугает предсказаниями", () => {
    expect(assessCall(model, [vectorOf("contact"), vectorOf()], "ru")).toMatchObject({ level: "calm", stage: "contact", nextMoves: [] });
  });

  it("запугивание — предупреждение, и впереди скорее всего требование кода", () => {
    const result = assessCall(model, [vectorOf("contact"), vectorOf("intimidation")], "ru");
    expect(result).toMatchObject({ level: "warning", stage: "intimidation", reached: ["contact", "intimidation"] });
    expect(result.nextMoves[0]).toMatchObject({ step: "demand", demand: "demand_code" });
  });

  it.each(["demand_money", "demand_access"] as const)("одно требование «%s» без давления — ещё не «Стоп»", (demand) => {
    expect(assessCall(model, [vectorOf("contact"), vectorOf(demand)], "ru").level).toBe("warning");
  });

  it.each(["ru", "kk", "en"] as const)("%s: уверенная просьба назвать код — «Стоп» и без давления, неуверенная — нет", (language) => {
    const at = (probability: number) => 0.5 + Math.log(probability / (1 - probability)) / 10;
    const asksForCode = (probability: number) => vectorOf().map((_, i) => (STAGE_LABELS[i] === "demand_code" ? at(probability) : 0));
    expect(assessCall(model, [vectorOf("contact"), asksForCode(0.71)], language).level).toBe("stop");
    expect(assessCall(model, [vectorOf("contact"), asksForCode(0.69)], language).level).toBe("warning");
  });

  it("после просьбы назвать код «Стоп» не снимается", () => {
    const stopped = [vectorOf("demand_code"), ...Array.from({ length: 30 }, () => vectorOf())];
    expect(assessCall(model, stopped, "ru").level).toBe("stop");
  });

  it.each(["intimidation", "isolation"] as const)("требование вместе с «%s» — «Стоп» в любом порядке", (pressure) => {
    expect(assessCall(model, [vectorOf(pressure), vectorOf("demand_money")], "ru").level).toBe("stop");
    expect(assessCall(model, [vectorOf("demand_money"), vectorOf(pressure)], "ru").level).toBe("stop");
  });

  it("на казахском для «Стоп» нужно больше уверенности, чем на русском и английском", () => {
    // Требование около 0,93 и давление около 0,22: в сумме 1,15, между двумя порогами
    const at = (probability: number) => 0.5 + Math.log(probability / (1 - probability)) / 10;
    const borderline = vectorOf().map((_, i) => ({ demand_money: at(0.93), intimidation: at(0.22) })[STAGE_LABELS[i] as string] ?? 0);
    expect(assessCall(model, [borderline], "ru").level).toBe("stop");
    expect(assessCall(model, [borderline], "en").level).toBe("stop");
    expect(assessCall(model, [borderline], "kk").level).toBe("warning");
  });

  it("«Стоп» не снимается последующей спокойной речью", () => {
    const stopped = [vectorOf("intimidation"), vectorOf("demand_money"), vectorOf(), vectorOf()];
    expect(assessCall(model, stopped, "ru").level).toBe("stop");
  });

  it("давление и требование складываются, только если между ними не больше восьми реплик", () => {
    const withGap = (calmLines: number) => [vectorOf("intimidation"), ...Array.from({ length: calmLines }, () => vectorOf()), vectorOf("demand_money")];
    expect(assessCall(model, withGap(6), "ru").level).toBe("stop");
    expect(assessCall(model, withGap(7), "ru").level).toBe("warning");
  });

  it("«Стоп» остаётся, даже когда давление и требование давно позади", () => {
    const stopped = [vectorOf("intimidation"), vectorOf("demand_money"), ...Array.from({ length: 30 }, () => vectorOf())];
    expect(assessCall(model, stopped, "ru").level).toBe("stop");
  });

  it("вероятности следующих ходов в сумме дают единицу, в том числе для незнакомого состояния", () => {
    for (const labels of [["contact", "intimidation"], ["isolation"]] as StageLabel[][]) {
      const moves = assessCall(model, labels.map((l) => vectorOf(l)), "ru").nextMoves;
      expect(moves.reduce((sum, m) => sum + m.probability, 0)).toBeCloseTo(1);
    }
  });
});

it("обучение модели целиком восстанавливает стадии и вид будущего требования", () => {
  const demands: StageLabel[] = ["demand_code", "demand_money", "demand_access"];
  const segments: EmbeddedSegment[] = Array.from({ length: 12 }, (_, c) => {
    const demand = demands[c % 3];
    // Начало звонка слабо намекает на требование: так его можно предсказать заранее
    const hint = vectorOf("contact").map((v, i) => v + (STAGE_LABELS[i] === demand ? 0.3 : 0));
    const row = (index: number, vector: number[], ...stages: StageLabel[]) => ({ callId: `ru-scam-${c}`, index, text: "—", stages, vector });
    return [
      row(0, hint, "contact"),
      row(1, vectorOf("intimidation"), "intimidation"),
      row(2, vectorOf("isolation"), "isolation"),
      row(3, vectorOf(demand), demand),
    ];
  }).flat();
  const trained = trainStageModel(segments);
  const [first] = segments;
  const shares = upcomingDemand(trained, [first.vector]);
  expect(shares.demand_code).toBeGreaterThan(Math.max(shares.demand_money, shares.demand_access));
  expect(assessCall(trained, segments.slice(0, 4).map((s) => s.vector), "ru").level).toBe("stop");
  expect(assessCall(trained, [first.vector], "ru").stage).toBe("contact");
});
