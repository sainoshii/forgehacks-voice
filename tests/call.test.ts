import { describe, expect, it } from "vitest";
import { SAMPLE_RATE, createSegmenter } from "@/lib/call/segmenter";
import { addUtterance, newCall, viewCall } from "@/lib/call/session";
import type { LinearModel } from "@/lib/stages/linear";
import type { StageModel } from "@/lib/stages/model";
import { STAGE_LABELS, type StageLabel } from "@/lib/stages/types";

const CHUNK = 512;

/** Тон вместо речи; `level` — громкость. */
const sound = (seconds: number, level: number) =>
  Float32Array.from({ length: Math.round(seconds * SAMPLE_RATE) }, (_, i) => level * Math.sin(i * 0.3));
const join = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((p) => Array.from(p)));

function segmentsOf(audio: Float32Array): number[] {
  const segmenter = createSegmenter();
  const found: Float32Array[] = [];
  for (let at = 0; at < audio.length; at += CHUNK) found.push(...segmenter.push(audio.subarray(at, at + CHUNK)));
  return [...found, ...segmenter.flush()].map((s) => s.length / SAMPLE_RATE);
}

describe("нарезка речи на реплики", () => {
  const quiet = (seconds: number) => sound(seconds, 0.002);
  const speech = (seconds: number) => sound(seconds, 0.2);

  it("тишина не даёт реплик", () => {
    expect(segmentsOf(quiet(5))).toEqual([]);
  });

  it("пауза делит речь на реплики, начало и конец не обрезаются", () => {
    const lengths = segmentsOf(join(quiet(1), speech(2), quiet(1.5), speech(1), quiet(1.5)));
    expect(lengths).toHaveLength(2);
    expect(lengths[0]).toBeGreaterThan(2);
    expect(lengths[0]).toBeLessThan(3.2);
    expect(lengths[1]).toBeGreaterThan(1);
  });

  it("короткая заминка реплику не рвёт, щелчок репликой не считается", () => {
    expect(segmentsOf(join(quiet(1), speech(1), quiet(0.3), speech(1), quiet(1.5)))).toHaveLength(1);
    expect(segmentsOf(join(quiet(1), speech(0.06), quiet(1.5)))).toEqual([]);
  });

  it("речь без пауз режется, чтобы предупреждение не ждало конца монолога", () => {
    const lengths = segmentsOf(join(quiet(1), speech(25), quiet(1.5)));
    expect(lengths.length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(10.5);
    expect(lengths.reduce((a, b) => a + b, 0)).toBeGreaterThan(24.5);
  });

  it("последняя реплика отдаётся при остановке", () => {
    expect(segmentsOf(join(quiet(1), speech(1)))).toHaveLength(1);
  });
});

const vectorOf = (...labels: StageLabel[]) => STAGE_LABELS.map((l) => Number(labels.includes(l)));
const unit = (label: StageLabel): LinearModel => ({ weights: STAGE_LABELS.map((l) => (l === label ? 10 : 0)), bias: -5 });
const flat: LinearModel = { weights: STAGE_LABELS.map(() => 0), bias: 0 };
const model: StageModel = {
  stages: Object.fromEntries(STAGE_LABELS.map((l) => [l, unit(l)])) as StageModel["stages"],
  upcomingDemand: { demand_code: flat, demand_money: flat, demand_access: flat },
  transitions: { "*": { intimidation: 0.2, isolation: 0.2, demand: 0.6 } },
};

describe("разговор на экране", () => {
  it("пустой звонок спокоен", () => {
    expect(viewCall(model, newCall("ru"))).toMatchObject({ lines: [], assessment: { level: "calm" }, stoppedAt: null });
  });

  it("числа на экран не попадают, даже если код диктуют по цифре с паузами", () => {
    const call = ["Код", "один", "один", "семь", "Один вопрос"].reduce((c, t) => addUtterance(c, t, vectorOf()), newCall("ru"));
    expect(viewCall(model, call).lines.slice(0, 4)).toEqual(["Код", "•••", "•••", "•••"]);
  });

  it("перенос внутри распознанного текста не сдвигает строки", () => {
    const call = addUtterance(addUtterance(newCall("ru"), "Алло,\nэто\u2028банк ", vectorOf("contact")), "Да", vectorOf());
    expect(viewCall(model, call).lines).toEqual(["Алло, это банк", "Да"]);
  });

  it("запоминает реплику, на которой сработал «Стоп», и не снимает его", () => {
    const steps = [vectorOf("contact"), vectorOf("intimidation"), vectorOf("demand_code"), vectorOf(), vectorOf("isolation")];
    const call = steps.reduce((c, v, i) => addUtterance(c, `Реплика ${"абвгд"[i]}`, v), newCall("ru"));
    expect(viewCall(model, call)).toMatchObject({ assessment: { level: "stop" }, warnedAt: 1, stoppedAt: 2 });
  });

  it("запоминает реплику, на которой звонок стал подозрительным", () => {
    const calm = addUtterance(newCall("ru"), "Алло", vectorOf("contact"));
    const warned = addUtterance(addUtterance(calm, "Вас взломали", vectorOf("intimidation")), "Да", vectorOf());
    expect(viewCall(model, calm)).toMatchObject({ assessment: { level: "calm" }, warnedAt: null });
    expect(viewCall(model, warned)).toMatchObject({ assessment: { level: "warning" }, warnedAt: 1, stoppedAt: null });
  });

  it("не меняет прежнее состояние и отклоняет испорченный вектор до добавления", () => {
    const before = addUtterance(newCall("ru"), "Алло", vectorOf("contact"));
    addUtterance(before, "Да", vectorOf());
    expect(before.utterances).toHaveLength(1);
    expect(() => addUtterance(before, "Да", [NaN])).toThrow();
  });
});
