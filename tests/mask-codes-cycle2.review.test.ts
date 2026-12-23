import { describe, expect, it } from "vitest";
import { hideNumbers } from "@/lib/transcript/hide-numbers";

describe("расшифровка звонка — Unicode", () => {
  it("маскирует каждый символ категории N, сохраняя соседние буквы", () => {
    const numbers: string[] = [];
    for (let cp = 0; cp <= 0x10ffff; cp++) {
      const char = String.fromCodePoint(cp);
      if (/\p{N}/u.test(char)) numbers.push(char);
    }
    expect(hideNumbers(numbers.join("Қ"))).toBe(numbers.map(() => "•••").join("Қ"));
  });

  it("сохраняет текст без чисел, включая диакритику и разделители", () => {
    const text = "Сәлем!\rБіз, сіз\u2028за\u0301мок\u2029phone\r\n📞";
    expect(hideNumbers(text)).toBe(text);
  });

  it.each([
    ["LF", "\n"],
    ["CRLF", "\r\n"],
    ["CR", "\r"],
    ["NEL", "\u0085"],
    ["LS", "\u2028"],
    ["PS", "\u2029"],
  ])("сохраняет %s между числами", (_name, separator) => {
    expect(hideNumbers("Код 48" + separator + "21 теңге")).toBe("Код •••" + separator + "••• теңге");
  });
});
