/**
 * Расшифровка звонка на экране: все числа скрыты, без попытки отличить код от суммы или даты.
 *
 * Угадывание по контексту («это сумма, а это код») четыре круга ревью подряд пропускало коды в новых
 * сочетаниях, а в живой речи пунктуации ещё меньше. Для предупреждения сами числа не нужны,
 * поэтому правило простое: на экран не попадает ни одна цифра и ни одно однозначное числительное, в том числе слитно написанное.
 * Детектор работает с полным текстом.
 *
 * Слова вроде «один» и «one» скрываются только рядом с другим числом или друг с другом: одна такая цифра
 * не раскрывает код, а вопрос «вы дома одна?» должен остаться читаемым.
 */
import { wordKind, type WordKind } from "./number-words";

const HIDDEN = "•••";

/** Слово (буквы со знаками ударения) или число: `\p{N}` — цифры любой записи, в том числе «４» и «④». */
const TOKEN = /\p{L}[\p{L}\p{M}]*|\p{N}+/gu;
const STARTS_WITH_DIGIT = /^\p{N}/u;

/** Между соседними числами до трёх знаков, кроме переноса строки: «4, 8, 2, 1» — одно число. */
const SHORT_GAP = /^[^\r\n\u0085\u2028\u2029]{0,3}$/u;

/** На сколько слов вокруг искать число: «четыре, потом один, потом восемь». */
const NEARBY_WORDS = 3;

interface Token {
  start: number;
  end: number;
  kind: WordKind;
}

function tokenize(text: string): Token[] {
  return Array.from(text.matchAll(TOKEN), (match) => ({
    start: match.index,
    end: match.index + match[0].length,
    kind: STARTS_WITH_DIGIT.test(match[0]) ? "number" : wordKind(match[0]),
  }));
}

const isCertain = (kind: WordKind) => kind === "number" || kind === "kazakh";
const isMaybe = (kind: WordKind) => kind === "maybe" || kind === "kazakhMaybe";
const isKazakh = (kind: WordKind) => kind === "kazakh" || kind === "kazakhMaybe";

/** Последовательности чисел, между которыми нет ничего, кроме связок: «один, потом один, э, один». */
function numberRuns(tokens: readonly Token[]): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  tokens.forEach(({ kind }, i) => {
    if (kind === "other") {
      if (run.length > 0) runs.push(run);
      run = [];
    } else if (kind !== "link") {
      run.push(i);
    }
  });
  return run.length > 0 ? [...runs, run] : runs;
}

/** С трёх цифр подряд это уже код, даже если каждое слово по отдельности обычное. */
const CODE_LENGTH = 3;

/** «triple one» — три цифры, а «triple room» — ни одной лишней. */
const digitCount = (kinds: readonly WordKind[]) =>
  kinds.reduce((sum, kind, i) => sum + (kind === "triple" && i + 1 < kinds.length ? 2 : 1), 0);

/** Какие слова последовательности скрыть, глядя только на неё саму. */
function hiddenInRun(tokens: readonly Token[], run: readonly number[]): readonly number[] {
  const kinds = run.map((i) => tokens[i].kind);
  const isTen = (i: number) => tokens[i].kind === "kazakhTen";
  // «он» — число среди казахских чисел, повторённое («он он» — это 1010) или зажатое между числами («4 он 7»)
  const tensAreNumbers =
    kinds.some(isKazakh) ||
    kinds.some((kind, k) => {
      if (kind !== "kazakhTen" || k + 1 >= kinds.length) return false;
      return kinds[k + 1] === "kazakhTen" || (k > 0 && isCertain(kinds[k - 1]) && isCertain(kinds[k + 1]));
    });
  const numbers = tensAreNumbers ? run : run.filter((i) => !isTen(i));
  const isCode =
    kinds.some(isCertain) ||
    kinds.filter(isMaybe).length >= 2 ||
    digitCount(numbers.map((i) => tokens[i].kind)) >= CODE_LENGTH ||
    (tensAreNumbers && kinds.includes("kazakhTen"));
  return isCode ? numbers : [];
}

function hiddenTokens(tokens: readonly Token[]): Set<number> {
  const inRuns = numberRuns(tokens).flatMap((run) => hiddenInRun(tokens, run));
  const isNearNumber = (at: number) =>
    tokens.slice(Math.max(0, at - NEARBY_WORDS), at + NEARBY_WORDS + 1).some(({ kind }) => isCertain(kind));
  const nearby = tokens.flatMap(({ kind }, i) => (isMaybe(kind) && isNearNumber(i) ? [i] : []));
  return new Set([...inRuns, ...nearby]);
}

export function hideNumbers(text: string): string {
  const tokens = tokenize(text);
  const hidden = hiddenTokens(tokens);
  const parts: string[] = [];
  let end = 0;
  let isAfterHidden = false;
  tokens.forEach((token, i) => {
    if (!hidden.has(i)) {
      isAfterHidden = false;
      return;
    }
    const gap = text.slice(end, token.start);
    if (!isAfterHidden || !SHORT_GAP.test(gap)) parts.push(gap, HIDDEN);
    end = token.end;
    isAfterHidden = true;
  });
  return parts.join("") + text.slice(end);
}
