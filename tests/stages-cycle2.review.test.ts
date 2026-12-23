import { describe, expect, it } from "vitest";
import { hideNumbers } from "@/lib/transcript/hide-numbers";
import { predict } from "@/lib/stages/linear";
import { meanVector } from "@/lib/stages/model";

describe("маскирование кодов при диктовке", () => {
  it.each([
    ["Код раз два три", "Код •••"],
    ["Код раздватри", "Код •••"],
    ["Code double one five", "Code •••"],
    ["Code doubleonefive", "Code •••"],
    ["Code one O two", "Code •••"],
    ["Code oneotwo", "Code •••"],
    ["The code is triple one", "The code is •••"],
    ["The code is triple oh", "The code is •••"],
    ["Код он он", "Код •••"],
    ["Код он он бір", "Код •••"],
    ["Код он онбір", "Код •••"],
    ["Код пять двоек", "Код •••"],
    ["Code three sevens", "Code •••"],
  ])("%s", (input, expected) => {
    expect(hideNumbers(input)).toBe(expected);
  });

  it.each(["Он один дома", "Разве он сказал?", "Oh, one moment please.", "Бір тілім торт алдым"])(
    "сохраняет обычную речь — %s",
    (text) => expect(hideNumbers(text)).toBe(text),
  );

  it("скрывает слитное числительное целиком и сохраняет слово с нечисловым окончанием", () => {
    const digits = "төртtwoтри".repeat(10_000);
    expect(hideNumbers(digits)).toBe("•••");
    expect(hideNumbers(digits + "abc")).toBe(digits + "abc");
  });
});

describe("валидация векторов на этапе предсказания", () => {
  it.each([Infinity, -Infinity])("отклоняет бесконечную координату %s", (value) => {
    expect(() => predict({ weights: [1], bias: 0 }, [value])).toThrow();
  });

  it("не отбрасывает молча лишнюю координату при усреднении", () => {
    expect(() => meanVector([[1], [3, 4]])).toThrow();
  });
});
