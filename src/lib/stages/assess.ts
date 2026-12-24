/** Оценка звонка по репликам, услышанным к этому моменту: стадия, тревога и вероятный следующий ход. */
import { nextStepShares, scoreSegment, upcomingDemand, type StageModel, type StageScores } from "./model";
import { DEMANDS, STAGES, STAGE_LABELS, stageOf, type CallLanguage, type Demand, type NextStep, type Stage } from "./types";

/** Стадия считается пройденной с этой вероятности. */
const REACHED = 0.5;

/**
 * «Стоп», когда вероятности требования и давления в сумме не меньше порога. Само по себе требование денег или доступа
 * бывает и в обычном звонке, а с запугиванием или изоляцией — уже нет.
 * Пороги выбраны перекрёстной проверкой, см. docs/stage-model.md: ложных «Стоп» в обычных звонках около
 * одного из десяти. При одном пороге на все языки в казахских их было бы заметно больше, чем в английских.
 */
const STOP_THRESHOLD: Record<CallLanguage, number> = { ru: 1.15, kk: 1.3, en: 1.15 };

/**
 * Просьба назвать код, пароль или данные карты с такой оценкой — «Стоп» и без давления: многие мошенники просят
 * вежливо, а сказанное уже не вернуть. Цена: иногда «Стоп» появится и на настоящем курьере.
 */
const CODE_ALONE = 0.7;

/**
 * Давление и требование складываются только в пределах стольких реплик подряд. Иначе в длинном обычном разговоре
 * рано или поздно находятся две чуть похожие реплики, никак не связанные друг с другом.
 */
const RELATED_UTTERANCES = 8;

export type AlertLevel = "calm" | "warning" | "stop";

export type NextMove =
  | { step: Exclude<NextStep, "demand">; probability: number }
  | { step: "demand"; demand: Demand; probability: number };

export interface CallAssessment {
  level: AlertLevel;
  /** Самая поздняя пройденная стадия; `null` — признаков нет. */
  stage: Stage | null;
  reached: Stage[];
  /** Вероятные следующие ходы, от самого вероятного. Пусто, пока звонок не вызывает подозрений. */
  nextMoves: NextMove[];
}

const atLeastOne = (probabilities: readonly number[]) => 1 - probabilities.reduce((none, p) => none * (1 - p), 1);

function isStopWithin(scores: readonly StageScores[], language: CallLanguage): boolean {
  const demand = Math.max(...scores.map((s) => atLeastOne(DEMANDS.map((d) => s[d]))));
  const pressure = Math.max(...scores.map((s) => Math.max(s.intimidation, s.isolation)));
  return demand + pressure >= STOP_THRESHOLD[language];
}

/** Проверяется каждый отрезок звонка, а не только последний: однажды сработав, «Стоп» не снимается. */
const isStop = (scores: readonly StageScores[], language: CallLanguage) =>
  scores.some((s) => s.demand_code >= CODE_ALONE) ||
  scores.some((_, last) => isStopWithin(scores.slice(Math.max(0, last + 1 - RELATED_UTTERANCES), last + 1), language));

export function assessCall(
  model: StageModel,
  vectors: readonly (readonly number[])[],
  language: CallLanguage,
): CallAssessment {
  if (vectors.length === 0) return { level: "calm", stage: null, reached: [], nextMoves: [] };

  const scores = vectors.map((vector) => scoreSegment(model, vector));
  const seen = new Set(STAGE_LABELS.filter((label) => scores.some((s) => s[label] >= REACHED)).map(stageOf));
  const reached = STAGES.filter((stage) => seen.has(stage));
  const isSuspicious = reached.some((stage) => stage !== "contact");
  const level: AlertLevel = isStop(scores, language) ? "stop" : isSuspicious ? "warning" : "calm";
  const stage = reached.at(-1) ?? null;
  if (level === "calm") return { level, stage, reached, nextMoves: [] };

  const steps = nextStepShares(model, seen);
  const demands = upcomingDemand(model, vectors);
  const nextMoves: NextMove[] = [
    { step: "intimidation", probability: steps.intimidation },
    { step: "isolation", probability: steps.isolation },
    ...DEMANDS.map((demand) => ({ step: "demand" as const, demand, probability: steps.demand * demands[demand] })),
  ];
  return { level, stage, reached, nextMoves: nextMoves.toSorted((a, b) => b.probability - a.probability) };
}
