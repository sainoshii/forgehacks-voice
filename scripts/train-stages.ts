/**
 * Обучение модели стадий и её проверка на разговорах, которых она не видела.
 *
 *   npm run stages:train
 *
 * Проверка перекрёстная, пять частей, делятся целые сценарии (data/scenario-families.json). Затем модель обучается на всех данных
 * и сохраняется в src/lib/stages/weights.json.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { env } from "@huggingface/transformers";
import { assessCall } from "../src/lib/stages/assess";
import { loadEmbedder } from "../src/lib/stages/embed";
import { FOLDS, assignFolds, groupOf } from "../src/lib/stages/folds";
import {
  demandPrefixes,
  groupByCall,
  nextSteps,
  scoreSegment,
  trainStageModel,
  upcomingDemand,
  type EmbeddedSegment,
  type StageModel,
} from "../src/lib/stages/model";
import { DEMANDS, STAGE_LABELS, isDemand, type LabelledSegment } from "../src/lib/stages/types";

const LANGS = ["ru", "kk", "en"];
const WEIGHT_DIGITS = 5;

env.cacheDir = join(".cache", "models");

const percent = (part: number, total: number) => (total === 0 ? "—" : `${((100 * part) / total).toFixed(0)}%`);
const isScam = (call: readonly LabelledSegment[]) => groupOf(call[0].callId).endsWith("scam");

interface Checked {
  call: EmbeddedSegment[];
  model: StageModel;
}

function reportStages(checked: readonly Checked[]): void {
  const rows = checked.flatMap(({ call, model }) => call.map((s) => ({ s, scores: scoreSegment(model, s.vector) })));
  for (const label of STAGE_LABELS) {
    const found = rows.filter((r) => r.scores[label] >= 0.5);
    const actual = rows.filter((r) => r.s.stages.includes(label));
    const correct = found.filter((r) => r.s.stages.includes(label)).length;
    console.log(`  ${label}: точность ${percent(correct, found.length)}, полнота ${percent(correct, actual.length)}`);
  }
}

function reportCalls(checked: readonly Checked[]): void {
  for (const lang of [...LANGS, ""]) {
    const inLang = checked.filter(({ call }) => call[0].callId.startsWith(lang));
    const stopAt = ({ call, model }: Checked) =>
      call.findIndex((_, i) => assessCall(model, call.slice(0, i + 1).map((s) => s.vector)).level === "stop");
    const scams = inLang.filter(({ call }) => isScam(call)).map((c) => ({ ...c, at: stopAt(c) }));
    const legit = inLang.filter(({ call }) => !isScam(call)).map((c) => ({ ...c, at: stopAt(c) }));
    const caught = scams.filter((c) => c.at >= 0);
    // Звонок без требования в «вовремя» не засчитывается, но остаётся в знаменателе
    const inTime = caught.filter((c) => c.at <= c.call.findIndex((s) => s.stages.some(isDemand)));
    const falseAlarms = legit.filter((c) => c.at >= 0);
    console.log(
      `  ${lang || "все"}: «Стоп» в ${caught.length}/${scams.length} мошеннических (${percent(caught.length, scams.length)}), ` +
        `не позже первого требования ${inTime.length} (${percent(inTime.length, scams.length)}), ` +
        `ложных ${falseAlarms.length}/${legit.length} (${percent(falseAlarms.length, legit.length)})`,
    );
  }
}

function reportNextMoves(checked: readonly Checked[]): void {
  const scams = checked.filter(({ call }) => isScam(call));
  const steps = scams.flatMap(({ call, model }) =>
    nextSteps(call).flatMap(({ at, next }) => {
      const [move] = assessCall(model, call.slice(0, at + 1).map((s) => s.vector)).nextMoves;
      return move ? [{ next, move }] : [];
    }),
  );
  const isRight = steps.filter(({ next, move }) => next.includes(move.step)).length;
  const alwaysDemand = steps.filter(({ next }) => next.includes("demand")).length;
  const known = scams.reduce((sum, { call }) => sum + nextSteps(call).length, 0);
  console.log(`  прогноз выдан в ${steps.length} из ${known} позиций`);
  console.log(`  следующий шаг: ${percent(isRight, steps.length)} из ${steps.length}; всегда «требование»: ${percent(alwaysDemand, steps.length)}`);

  const kinds = scams.flatMap(({ call, model }) =>
    demandPrefixes(call).map(({ prefix, demands }) => {
      const shares = upcomingDemand(model, prefix.map((s) => s.vector));
      return { demands, guess: DEMANDS.reduce((a, b) => (shares[b] > shares[a] ? b : a)) };
    }),
  );
  const isKindRight = kinds.filter(({ demands, guess }) => demands.includes(guess)).length;
  const alwaysMoney = kinds.filter(({ demands }) => demands.includes("demand_money")).length;
  console.log(`  вид требования заранее: ${percent(isKindRight, kinds.length)} из ${kinds.length}; всегда «деньги»: ${percent(alwaysMoney, kinds.length)}`);
}

const labelled: LabelledSegment[] = readFileSync(join("data", "stages.jsonl"), "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
const embed = await loadEmbedder("cpu");
const segments: EmbeddedSegment[] = [];
for (const segment of labelled) segments.push({ ...segment, vector: await embed(segment.text) });

const calls = groupByCall(segments);
const families: string[][] = JSON.parse(readFileSync(join("data", "scenario-families.json"), "utf8"));
const folds = assignFolds(calls.map(([first]) => first.callId), families);
const foldOf = (call: readonly LabelledSegment[]) => folds.get(call[0].callId);
const checked = Array.from({ length: FOLDS }, (_, fold) => {
  const model = trainStageModel(calls.filter((call) => foldOf(call) !== fold).flat());
  return calls.filter((call) => foldOf(call) === fold).map((call) => ({ call, model }));
}).flat();

console.log(`Разговоров ${calls.length}, реплик ${segments.length}. Проверка на невиденных сценариях.`);
console.log("Стадия реплики:");
reportStages(checked);
console.log("Звонок целиком:");
reportCalls(checked);
console.log("Предсказание:");
reportNextMoves(checked);

const rounded = JSON.stringify(trainStageModel(segments), (_, value: unknown) =>
  typeof value === "number" ? Number(value.toFixed(WEIGHT_DIGITS)) : value,
);
writeFileSync(join("src", "lib", "stages", "weights.json"), `${rounded}\n`);
console.log("Модель сохранена в src/lib/stages/weights.json");
