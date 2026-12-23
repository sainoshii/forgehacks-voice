/** Доля ошибок распознавания: сколько слов или символов надо вставить, удалить или заменить. */

/** Приводит эталон и гипотезу к одному виду: регистр, «ё», знаки препинания и пробелы не считаются ошибкой. */
export function normalizeTranscript(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFC")
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Расстояние Левенштейна между последовательностями. */
export function editDistance<T>(a: readonly T[], b: readonly T[]): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      current.push(Math.min(previous[j] + 1, current[j - 1] + 1, substitution));
    }
    previous = current;
  }
  return previous[b.length];
}

export interface ErrorCount {
  errors: number;
  length: number;
}

export function wordErrors(reference: string, hypothesis: string): ErrorCount {
  const ref = normalizeTranscript(reference).split(" ").filter(Boolean);
  const hyp = normalizeTranscript(hypothesis).split(" ").filter(Boolean);
  return { errors: editDistance(ref, hyp), length: ref.length };
}

export function charErrors(reference: string, hypothesis: string): ErrorCount {
  const ref = [...normalizeTranscript(reference)];
  const hyp = [...normalizeTranscript(hypothesis)];
  return { errors: editDistance(ref, hyp), length: ref.length };
}

/** Общая доля ошибок по набору: сумма ошибок / сумма длин эталонов. */
export function errorRate(counts: readonly ErrorCount[]): number {
  const length = counts.reduce((sum, c) => sum + c.length, 0);
  if (length === 0) throw new Error("Нет эталонных слов: долю ошибок посчитать нельзя");
  return counts.reduce((sum, c) => sum + c.errors, 0) / length;
}
