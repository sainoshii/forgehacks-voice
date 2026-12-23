import { expect, it } from "vitest";
import { MELS, decodeCtc, logMel } from "@/lib/call/gigaam";

it("признаки звука совпадают с эталоном", () => {
  const audio = Float32Array.from({ length: 1600 }, (_, i) =>
    0.3 * Math.sin((2 * Math.PI * 440 * i) / 16_000) + 0.1 * Math.sin((2 * Math.PI * 3000 * i) / 16_000));
  const { data, frames } = logMel(audio);
  expect([data.length, frames]).toEqual([MELS * 9, 9]);
  // Посчитано отдельно на Python по фильтрам из библиотеки onnx-asr
  expect(data[5 * 9]).toBeCloseTo(-6.993, 1);
  expect(data[12 * 9]).toBeCloseTo(6.1, 2);
  expect(data[12 * 9 + 8]).toBeCloseTo(6.1, 2);
});

it("тишина даёт конечные числа", () => {
  expect(logMel(new Float32Array(8000)).data.every(Number.isFinite)).toBe(true);
});

it("ответ модели: повтор подряд — один символ, через «пусто» — два, лишние пробелы убраны", () => {
  const [space, blank, s, a] = [0, 70, 45, 28];
  const steps = [space, s, s, a, blank, a, space, space, blank, space, s, space];
  const logProbs = steps.flatMap((best) => Array.from({ length: 71 }, (_, c) => (c === best ? 0 : -9)));
  expect(decodeCtc(logProbs, steps.length)).toBe("саа с");
});
