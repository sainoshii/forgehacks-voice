import { describe, expect, it } from "vitest";
import { charErrors, errorRate, normalizeTranscript, wordErrors } from "@/lib/asr/metrics";

describe("метрики распознавания речи", () => {
  it("не считает ошибкой регистр, «ё» и знаки препинания", () => {
    expect(wordErrors("Ещё раз, назовите код!", "еще раз назовите код")).toEqual({ errors: 0, length: 4 });
  });

  it("сохраняет казахские буквы", () => {
    expect(normalizeTranscript("Қауіпсіз ШОТ.")).toBe("қауіпсіз шот");
  });

  it("считает замену, пропуск и вставку", () => {
    expect(wordErrors("назовите код из смс", "назовите кот из смс").errors).toBe(1);
    expect(wordErrors("назовите код из смс", "назовите код").errors).toBe(2);
    expect(wordErrors("назовите код", "назовите мне код").errors).toBe(1);
  });

  it("пустая гипотеза — все слова ошибочны", () => {
    expect(wordErrors("назовите код", "")).toEqual({ errors: 2, length: 2 });
  });

  it("взвешивает долю ошибок по длине", () => {
    expect(errorRate([{ errors: 1, length: 1 }, { errors: 0, length: 9 }])).toBeCloseTo(0.1);
    expect(charErrors("код", "кот")).toEqual({ errors: 1, length: 3 });
  });

  it("отказывается считать по пустому эталону", () => {
    expect(() => errorRate([])).toThrow(/Нет эталонных слов/);
  });
});
