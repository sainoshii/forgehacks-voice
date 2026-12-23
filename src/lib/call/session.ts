/** Разговор: услышанные реплики и то, что из них показывается на экране. Полный текст живёт только в памяти. */
import { assessCall, type CallAssessment } from "../stages/assess";
import type { StageModel } from "../stages/model";
import type { CallLanguage } from "../stages/types";
import { hideNumbers } from "../transcript/hide-numbers";

interface Utterance {
  text: string;
  vector: readonly number[];
}

export interface Call {
  language: CallLanguage;
  utterances: readonly Utterance[];
}

export interface CallView {
  /** Реплики для экрана, числа скрыты. */
  lines: string[];
  assessment: CallAssessment;
  /** Номер реплики, после которой звонок впервые вызвал подозрение: «Будьте осторожны» или сразу «Стоп». */
  warnedAt: number | null;
  /** Номер реплики, на которой впервые сработал «Стоп». */
  stoppedAt: number | null;
}

export const newCall = (language: CallLanguage): Call => ({ language, utterances: [] });

const LINE = "\n";
const LINE_BREAKS = /[\s\u0085]+/gu;

export function addUtterance(call: Call, text: string, vector: readonly number[]): Call {
  if (!vector.every(Number.isFinite)) throw new Error("Вектор реплики испорчен, реплика не добавлена");
  return { ...call, utterances: [...call.utterances, { text: text.replace(LINE_BREAKS, " ").trim(), vector }] };
}

/** Двоичный поиск: тревога считается по максимумам за разговор, поэтому, появившись, уже не пропадает. */
function firstWhere(length: number, holds: (index: number) => boolean): number {
  let low = 0;
  let high = length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (holds(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
}

export function viewCall(model: StageModel, call: Call): CallView {
  const vectors = call.utterances.map((u) => u.vector);
  const levelAfter = (index: number) => assessCall(model, vectors.slice(0, index + 1), call.language).level;
  const assessment = assessCall(model, vectors, call.language);
  const warnedAt = assessment.level === "calm" ? null : firstWhere(vectors.length, (i) => levelAfter(i) !== "calm");
  const stoppedAt = assessment.level === "stop" ? firstWhere(vectors.length, (i) => levelAfter(i) === "stop") : null;
  // Числа ищутся во всём разговоре сразу: код часто диктуют по цифре, и каждая попадает в свою реплику
  const lines = vectors.length === 0 ? [] : hideNumbers(call.utterances.map((u) => u.text).join(LINE), call.language).split(LINE);
  return { lines, assessment, warnedAt, stoppedAt };
}
