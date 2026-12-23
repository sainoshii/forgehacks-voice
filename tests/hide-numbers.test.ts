import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hideNumbers } from "@/lib/transcript/hide-numbers";

const ANY_NUMERAL = /\p{N}/u;

describe("скрытие чисел на экране звонка", () => {
  it.each([
    ["Назовите код 482 113 из SMS", "Назовите код ••• из SMS"],
    ["Код: 4, 8, 2, 1.", "Код: •••."],
    ["Переведите 15 000 тг до 20.11.2026", "Переведите ••• тг до •••"],
    ["Кодты айтыңыз: 48-21-13", "Кодты айтыңыз: •••"],
    ["Read me the code 4821, please", "Read me the code •••, please"],
  ])("%s", (input, expected) => {
    expect(hideNumbers(input)).toBe(expected);
  });

  it("не меняет текст без чисел", () => {
    const text = "Здравствуйте, служба безопасности банка — никому не говорите.\nСәлем!";
    expect(hideNumbers(text)).toBe(text);
  });

  // Примеры, на которых маскирование по контексту давало утечку (ревью Codex, четыре круга)
  it.each([
    "SMS-код: 48-21-13",
    "Код из SMS: 482  113",
    "SMS-код: 482113  15 000 тг",
    "SMS-код: 482113\r15 000 тг",
    "SMS-код: 482113\u202815 000 тг",
    "20.11.2026  4821 — код",
    "Заказ №12345  4821 — код",
    "Сумма KZT15000  4821 — код",
    "Код: 482  113 15 000 тг",
    "15 000 482  113 — код",
    "CVV: 482 15 000 тг",
    "PIN: 48 21 500 тг",
    "Код: 48-21 тг",
    "Клиент сообщил 4821 — PIN",
    "Карта: 23-11-2026 1234 5678 500 тг",
    "4400 4301 2345 6789 48 21 — PIN",
    "Код: 482113 4400 4301 2345 6789",
    "2026-11-20 900101 123456",
    "20.11.2026 4821 ваш код для входа",
    "IBAN: KZ86 125K ZT50 0410 0100",
    "Телефон: +7 (701) 555-12-34",
  ])("не оставляет ни одной цифры: %j", (input) => {
    expect(hideNumbers(input)).not.toMatch(ANY_NUMERAL);
  });

  it.each([
    ["полноширинные", "４８２１"],
    ["математические", "𝟒𝟖𝟐𝟏"],
    ["арабские", "٤٨٢١"],
    ["в кружках", "④⑧②①"],
    ["разбитые невидимыми знаками", "4\u200b8\u200b2\u200b1"],
    ["с комбинируемыми знаками", "4\u03018\u03012\u03011"],
    ["вплотную к буквам", "код4821смс"],
  ])("скрывает цифры: %s", (_name, input) => {
    expect(hideNumbers(input)).not.toMatch(ANY_NUMERAL);
  });

  it("не показывает, сколько было цифр", () => {
    expect(hideNumbers("код 4821")).toBe(hideNumbers("код 482113"));
  });

  it("не склеивает числа с разных строк", () => {
    expect(hideNumbers("4821\n482113")).toBe("•••\n•••");
  });

  it("не оставляет цифр ни в одной расшифровке из набора", () => {
    const texts = readFileSync("data/calls.jsonl", "utf8").trim().split("\n").map((line) => JSON.parse(line).text as string);
    for (const text of texts) expect(hideNumbers(text)).not.toMatch(ANY_NUMERAL);
  });

  it.each([
    ["короткие коды", "4821 — код; ".repeat(32_000)],
    ["цифры через пробелы", "1  ".repeat(100_000)],
    ["цифры через дефис", "1-".repeat(150_000)],
    ["одни пробелы", "1" + " ".repeat(300_000)],
  ])("обрабатывает 300 000+ символов за 500 мс: %s", (_name, text) => {
    const started = performance.now();
    hideNumbers(text);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
