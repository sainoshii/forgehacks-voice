/** Модель стадий: шесть классификаторов реплики, вид будущего требования и таблица переходов между стадиями. */
import { predict, train, type LinearModel } from "./linear";
import {
  DEMANDS,
  NEXT_STEPS,
  STAGES,
  STAGE_LABELS,
  isDemand,
  stageOf,
  type Demand,
  type LabelledSegment,
  type NextStep,
  type Stage,
  type StageLabel,
} from "./types";

export type StageScores = Record<StageLabel, number>;
export type NextStepShares = Record<NextStep, number>;

export interface StageModel {
  stages: Record<StageLabel, LinearModel>;
  /** По началу звонка: чего потребуют — код, деньги или доступ. */
  upcomingDemand: Record<Demand, LinearModel>;
  /** Доли следующего шага для набора уже пройденных стадий; ключ — `stateKey`. */
  transitions: Record<string, NextStepShares>;
}

/** Реплика вместе с вектором смысла. */
export interface EmbeddedSegment extends LabelledSegment {
  vector: readonly number[];
}

/** Для состояний, которых не было в обучении. */
const ANY_STATE = "*";

export const stateKey = (reached: ReadonlySet<Stage>) => STAGES.filter((stage) => reached.has(stage)).join("+");

export function meanVector(vectors: readonly (readonly number[])[]): number[] {
  if (vectors.length === 0) throw new Error("Нет реплик: средний вектор посчитать нельзя");
  if (vectors.some((v) => v.length !== vectors[0].length)) throw new Error("Векторы реплик разной длины");
  return vectors[0].map((_, j) => vectors.reduce((sum, v) => sum + v[j], 0) / vectors.length);
}

function mapKeys<K extends string, V>(keys: readonly K[], value: (key: K) => V): Record<K, V> {
  return Object.fromEntries(keys.map((key) => [key, value(key)])) as Record<K, V>;
}

export function groupByCall<T extends LabelledSegment>(segments: readonly T[]): T[][] {
  const calls = new Map<string, T[]>();
  for (const segment of segments) calls.set(segment.callId, [...(calls.get(segment.callId) ?? []), segment]);
  return [...calls.values()];
}

/** Новый шаг мошенника после каждой реплики: пройденные стадии → стадии следующей его реплики. */
export function nextSteps(call: readonly LabelledSegment[]): Array<{ at: number; reached: Set<Stage>; next: NextStep[] }> {
  return call.flatMap((_, at) => {
    const following = call
      .slice(at + 1)
      .map((s) => NEXT_STEPS.filter((step) => s.stages.some((label) => stageOf(label) === step)))
      .find((steps) => steps.length > 0);
    if (!following) return [];
    return [{ at, reached: new Set(call.slice(0, at + 1).flatMap((s) => s.stages.map(stageOf))), next: following }];
  });
}

/** Начало звонка до первого требования и вид этого требования. */
export function demandPrefixes<T extends LabelledSegment>(call: readonly T[]): Array<{ prefix: T[]; demands: Demand[] }> {
  const first = call.findIndex((s) => s.stages.some(isDemand));
  if (first < 1) return [];
  const demands = call[first].stages.filter(isDemand);
  return Array.from({ length: first }, (_, i) => ({ prefix: call.slice(0, i + 1), demands }));
}

function trainTransitions(calls: readonly EmbeddedSegment[][]): Record<string, NextStepShares> {
  const counts = new Map<string, NextStepShares>();
  for (const { reached, next } of calls.flatMap(nextSteps)) {
    for (const key of [stateKey(reached), ANY_STATE]) {
      const row = counts.get(key) ?? mapKeys(NEXT_STEPS, () => 1); // сглаживание: ни один шаг не невозможен
      counts.set(key, mapKeys(NEXT_STEPS, (s) => row[s] + (next.includes(s) ? 1 / next.length : 0)));
    }
  }
  return Object.fromEntries(
    [...counts].map(([key, row]) => {
      const total = NEXT_STEPS.reduce((sum, s) => sum + row[s], 0);
      return [key, mapKeys(NEXT_STEPS, (s) => row[s] / total)];
    }),
  );
}

/** `heard` — те же реплики, какими их услышало распознавание: по ним модель привыкает к его ошибкам. */
export function trainStageModel(segments: readonly EmbeddedSegment[], heard: readonly EmbeddedSegment[] = []): StageModel {
  const calls = groupByCall(segments);
  const examples = [...segments, ...heard];
  const vectors = examples.map((s) => s.vector);
  const prefixes = calls.flatMap(demandPrefixes);
  const prefixVectors = prefixes.map(({ prefix }) => meanVector(prefix.map((s) => s.vector)));
  return {
    stages: mapKeys(STAGE_LABELS, (label) => train(vectors, examples.map((s) => s.stages.includes(label)))),
    upcomingDemand: mapKeys(DEMANDS, (d) => train(prefixVectors, prefixes.map(({ demands }) => demands.includes(d)))),
    transitions: trainTransitions(calls),
  };
}

export const scoreSegment = (model: StageModel, vector: readonly number[]): StageScores =>
  mapKeys(STAGE_LABELS, (label) => predict(model.stages[label], vector));

/** Доли видов требования в сумме дают единицу. */
export function upcomingDemand(model: StageModel, vectors: readonly (readonly number[])[]): Record<Demand, number> {
  const mean = meanVector(vectors);
  const raw = mapKeys(DEMANDS, (d) => predict(model.upcomingDemand[d], mean));
  const total = DEMANDS.reduce((sum, d) => sum + raw[d], 0);
  return mapKeys(DEMANDS, (d) => (total > 0 ? raw[d] / total : 1 / DEMANDS.length));
}

export const nextStepShares = (model: StageModel, reached: ReadonlySet<Stage>): NextStepShares =>
  model.transitions[stateKey(reached)] ?? model.transitions[ANY_STATE];
