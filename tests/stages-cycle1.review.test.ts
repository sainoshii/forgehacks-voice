import { describe, expect, it } from "vitest";
import { hideNumbers } from "@/lib/transcript/hide-numbers";
import { assessCall } from "@/lib/stages/assess";
import { predict, train } from "@/lib/stages/linear";
import { upcomingDemand, type StageModel } from "@/lib/stages/model";
import weights from "@/lib/stages/weights.json";

describe("расшифровка звонка", () => {
  it.each([
    ["Код четыре-восемь-екі-one", "Код •••"],
    ["Код четыревосемьдваодин", "Код •••"],
    ["Код четыревосемь-дваодин", "Код •••"],
    ["Код төртсегізекібір", "Код •••"],
    ["Code four eighttwo one", "Code •••"],
    ["Код төртtwoтри", "Код •••"],
    ["Код сегізтоғызжетітөртбесалтыекіүш", "Код •••"],
    ["Код он бір, он бір", "Код •••"],
    ["Код один, потом один, потом один", "Код •••, потом •••, потом •••"],
    ["Код единичка, двоечка, троечка", "Код •••"],
    ["Код раз-два-три", "Код •••"],
    ["Код төрт, сегіз, екіні айтыңыз", "Код ••• айтыңыз"],
  ])("скрывает код — %s", (input, expected) => {
    expect(hideNumbers(input)).toBe(expected);
  });

  it.each([
    "Oh, one moment please.",
    "Я заберу семью в пять.",
    "Тридевятое царство, трибуна, телефон, stone, someone, бесік",
  ])("сохраняет смысл обычной речи — %s", (input) => {
    expect(hideNumbers(input)).toBe(input.replace("пять", "•••"));
  });
});

describe("численная устойчивость", () => {
  it("переносит смещение и масштаб признаков в веса, включая постоянный столбец", () => {
    const x = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    const y = [false, false, false, true];
    const transform = ([a, b]: number[]) => [100 + 7 * a, -3 + 0.5 * b, 4];
    const base = train(x, y);
    const scaled = train(x.map(transform), y);
    for (const v of [...x, [0.35, -0.2]]) {
      expect(predict(scaled, transform(v))).toBeCloseTo(predict(base, v), 7);
    }
  });

  it("не теряет «Стоп» молча при некорректном векторе", () => {
    const { intimidation, demand_money } = weights.stages;
    const sum = intimidation.weights.map((w, i) => w + demand_money.weights[i]);
    const norm = Math.hypot(...sum);
    const signal = sum.map((w) => w / norm);
    expect(assessCall(weights, [signal], "ru").level).toBe("stop");
    const invalid = signal.with(0, NaN);
    expect(() => assessCall(weights, [signal, invalid], "ru")).toThrow();
  });

  it("не обучается на векторах разной размерности", () => {
    expect(() => train([[1, 2], [3]], [true, false])).toThrow();
  });

  it("не обучается при нехватке меток", () => {
    expect(() => train([[1], [2], [3]], [true, false])).toThrow();
  });

  it("нормирует даже очень малые оценки требований", () => {
    const rare = { weights: [0], bias: -1000 };
    const model: StageModel = {
      ...weights,
      upcomingDemand: { demand_access: rare, demand_code: rare, demand_money: rare },
    };
    const shares = upcomingDemand(model, [[1]]);
    for (const p of Object.values(shares)) expect(p).toBeCloseTo(1 / 3);
  });
});
