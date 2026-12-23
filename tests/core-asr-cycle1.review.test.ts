import { describe, expect, it } from "vitest";
import { charErrors, errorRate, wordErrors } from "@/lib/asr/metrics";

describe("WER/CER на синтетических строках", () => {
  it("сохраняет различия казахских букв и объединяет канонически равные формы", () => {
    expect(charErrors("ӘҒҚҢӨҰҮҺІ", "ағқңөұүһі")).toEqual({ errors: 1, length: 9 });
    expect(wordErrors("ҮЙ ЕЩЁ", "үи\u0306 еще\u0308")).toEqual({ errors: 0, length: 2 });
  });

  it("считает Unicode-коды за пределами BMP по одному и учитывает вставки и удаления", () => {
    expect(charErrors("а𐐨б", "аб")).toEqual({ errors: 1, length: 3 });
    expect(charErrors("аб", "а𐐨б")).toEqual({ errors: 1, length: 2 });
  });

  it("учитывает вставки с пустым эталоном в общем WER, допускает более 100%", () => {
    const extra = wordErrors("...", "ещё два");
    expect(extra).toEqual({ errors: 2, length: 0 });
    expect(() => errorRate([extra])).toThrow();
    expect(errorRate([extra, wordErrors("код", "кот")])).toBe(3);
  });
});
