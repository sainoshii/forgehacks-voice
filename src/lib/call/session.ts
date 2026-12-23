/** Разговор: услышанные реплики и то, что из них показывается на экране. Полный текст живёт только в памяти. */
import { assessCall, type CallAssessment } from "../stages/assess";
import type { StageModel } from "../stages/model";
import { hideNumbers } from "../transcript/hide-numbers";

interface Utterance {
  text: string;
  vector: readonly number[];
}

export interface Call {
  utterances: readonly Utterance[];
}

export interface CallView {
  /** Реплики для экрана, числа скрыты. */
  lines: string[];
  assessment: CallAssessment;
  /** Номер реплики, на которой впервые сработал «Стоп». */
  stoppedAt: number | null;
}

export const emptyCall: Call = { utterances: [] };

const LINE = "\n";
const LINE_BREAKS = /[\s\u0085]+/gu;

export function addUtterance(call: Call, text: string, vector: readonly number[]): Call {
  if (!vector.every(Number.isFinite)) throw new Error("Вектор реплики испорчен, реплика не добавлена");
  return { utterances: [...call.utterances, { text: text.replace(LINE_BREAKS, " ").trim(), vector }] };
}

export function viewCall(model: StageModel, call: Call): CallView {
  const vectors = call.utterances.map((u) => u.vector);
  const isStop = (length: number) => assessCall(model, vectors.slice(0, length)).level === "stop";
  const assessment = assessCall(model, vectors);
  const stoppedAt = assessment.level === "stop" ? vectors.findIndex((_, i) => isStop(i + 1)) : null;
  // Числа ищутся во всём разговоре сразу: код часто диктуют по цифре, и каждая попадает в свою реплику
  const lines = vectors.length === 0 ? [] : hideNumbers(call.utterances.map((u) => u.text).join(LINE)).split(LINE);
  return { lines, assessment, stoppedAt };
}
