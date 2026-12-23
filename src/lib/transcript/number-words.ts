/** Числительные русского, казахского и английского языков, какими их пишет распознавание речи. */

/**
 * - `number` — однозначное числительное;
 * - `maybe` — бывает и числом, и обычным словом: «один», «one»;
 * - `weak` — чаще обычное слово: «семью», «раз», «oh», число только внутри последовательности чисел;
 * - `triple` — как `weak`, но означает три цифры: «triple one», «трижды ноль»;
 * - `kazakh` — однозначное казахское числительное;
 * - `kazakhMaybe` — «бір» (ещё и артикль) и «торт» (төрт без казахской буквы);
 * - `kazakhTen` — «он»: по-казахски десять, по-русски местоимение;
 * - `link` — связка или заминка между числами: «потом», «then», «сосын», «э».
 */
export type WordKind = "number" | "maybe" | "weak" | "triple" | "kazakh" | "kazakhMaybe" | "kazakhTen" | "link" | "other";

const RUSSIAN = [
  "(?:нол|нул)(?:ь|я|ю|ем|е|и|ей|ям|ями|ях|ик(?:а|у|ом|е|и|ов|ам|ами|ах)?)",
  "дв(?:а|е|ух|ум|умя)|тр(?:и|ех|ем|емя)|четыр(?:е|ех|ем|ьмя)",
  "(?:пят|шест|девят|десят)(?:ь|и|ью)|сем[ьи]|вос(?:емь|ем|ьми|емью|ьмью)",
  "(?:один|две|три|четыр|пят|шест|сем|восем|девят)надцат(?:ь|и|ью)|(?:два|три)дцат(?:ь|и|ью)",
  "сорока?|(?:пят|шест|сем|восем)ьдесят|(?:пят|шест|сем|восьм)идесяти|девяност[оа]",
  "ст[оа]|двести|двухсот|триста|трехсот|четыреста|четырехсот|(?:пят|шест|сем|восем|девят)ьсот|(?:пят|шест|сем|восьм|девят)исот",
  "(?:двум|трем|четырем|(?:пят|шест|сем|восьм|девят)и)стам|(?:двух|трех|четырех|(?:пят|шест|сем|восьм|девят)и)стах",
  "(?:двумя|тремя|четырьмя|(?:пят|шест|сем|восем|восьм|девят)ью)стами|(?:пят|шест|сем|восем|восьм)ьюдесятью",
  "тысяч(?:а|и|у|е|ей|ью|ам|ами|ах)?|(?:миллион|миллиард)(?:а|у|ов|ом|е|ы|ам|ами|ах)?|полтор[аы]|полутора",
  "(?:единиц|единичк|двойк|двоечк|тройк|троечк|четверк|четверочк|пятерк|пятерочк|шестерк|шестерочк|" +
    "семерк|семерочк|восьмерк|восьмерочк|девятк|девяточк|десятк|десяточк)(?:а|и|ы|у|е|ой|ей|ам|ами|ах)",
  "единиц|(?:единич|дво|двоеч|тро|троеч|четвер|четвероч|пятер|пятероч|шестер|шестероч|" +
    "семер|семероч|восьмер|восьмероч|девят|девяточ|десят|десяточ)[ео]к",
  "сот(?:ня|ни|ню|не|ней|ен|ням|нями|нях)",
].join("|");
const RUSSIAN_MAYBE = "один|одн(?:а|о|у|ой|ого|ому|им|ом)";
const RUSSIAN_WEAK = "семью|раз|дважды|(?:двойн|тройн)(?:ой|ая)";
const RUSSIAN_TRIPLE = "трижды";

const ENGLISH =
  "(?:zero|n[oa]ught|two|three|four|five|seven|eight|nine|ten|eleven|twelve)s?|zeroes|six(?:es)?|" +
  "(?:thir|four|fif|six|seven|eigh|nine)teens?|(?:twen|thir|for|fif|six|seven|eigh|nine)t(?:y|ies)|" +
  "hundreds?|thousands?|millions?|billions?";
const ENGLISH_MAYBE = "ones?";
const ENGLISH_WEAK = "ohs?|o|nil|double";
const ENGLISH_TRIPLE = "triple";

/** Казахские буквы распознавание часто заменяет русскими: «кырык», «сегиз», «уш». */
const KAZAKH_STEM =
  "н[оө]л|ек[іи]|[уү]ш|төрт|бес|алты|жет[іи]|сег[іи]з|то[гғ]ыз|жиырма|отыз|[кқ]ыры[кқ]|елу|алпыс|" +
  "жетп[іи]с|сексен|то[кқ]сан|ж[уү]з|мы[нң]|миллион|миллиард";
/** Падеж сразу после числа. Притяжательных окончаний здесь нет намеренно: «үшін» — это «для», «алтын» — «золото». */
const KAZAKH_CASE = "[дтн][іиы]|[гғкқ][еа]|[дтн][іиы][нң]|[дт][еа]|[дтн][еа]н|[мбп]ен";
/** «Екілік», «үштер», «жүздеген»: после них любые окончания, такое слово всё равно число. */
const KAZAKH_DERIVED = "(?:[дтл][іиы][гғкқ]|[дтл][еа]р|[дт][еа][гғ][еа]н)\\p{L}{0,10}";
const KAZAKH =
  `(?:${KAZAKH_STEM})(?:${KAZAKH_CASE}|${KAZAKH_DERIVED})?|он${KAZAKH_DERIVED}|` +
  "(?:ек[еі]у|[уү]шеу|т[өо]ртеу|бесеу|алтау|жетеу)\\p{L}{0,8}|" +
  "он(?:ды|[гғкқ]а|нан|ны[нң]|мен)";
/** «Онда» — ещё и «тогда», «бірлік» — ещё и «единство». */
const KAZAKH_MAYBE =
  "б[іи]р(?:[дт][іи]|[гк]е|[дтн][іи][нң]|[дт]ен?|мен|л(?:[іи][гк]|ер)\\p{L}{0,10})?|торт(?:т[іи]|ке)?|онда";
/** Начинаются как числа, но ими не являются. Порядковые не скрываются и в русском. */
const ORDINARY = new RegExp(
  `^(?:онлайн|онсыз|онда[йғ]|оны|оның|ондай|[уү]ш[іи]н|(?:${KAZAKH_STEM}|б[іи]р|он)[іиы]?нш[іиы])\\p{L}*$`,
  "u",
);

const LINK =
  "потом|затем|дальше|далее|еще|снова|опять|и|а|ну|э+|эм+|м+|так|теперь|" +
  "then|and|next|again|uh+|um+|now|" +
  "сосын|содан|кейін|және|тағы|енді";

const exact = (source: string) => new RegExp(`^(?:${source})$`, "u");

const KINDS: ReadonlyArray<[WordKind, RegExp]> = [
  ["maybe", exact([RUSSIAN_MAYBE, ENGLISH_MAYBE].join("|"))],
  ["weak", exact([RUSSIAN_WEAK, ENGLISH_WEAK].join("|"))],
  ["triple", exact([RUSSIAN_TRIPLE, ENGLISH_TRIPLE].join("|"))],
  ["kazakhMaybe", exact(KAZAKH_MAYBE)],
  ["kazakhTen", exact("он")],
  ["kazakh", exact(KAZAKH)],
  ["number", exact([RUSSIAN, ENGLISH].join("|"))],
  ["link", exact(LINK)],
];

/** Из чего может состоять слитная запись: «четыревосемь», «eighttwo», «онбір». */
const RUSSIAN_ENGLISH_PIECES = [RUSSIAN, RUSSIAN_MAYBE, "раз|дважды|трижды", ENGLISH, ENGLISH_MAYBE, "oh?|double|triple"];
const RUSSIAN_ENGLISH_PIECE = exact(RUSSIAN_ENGLISH_PIECES.join("|"));
const ANY_PIECE = exact([...RUSSIAN_ENGLISH_PIECES, KAZAKH, KAZAKH_MAYBE, "он"].join("|"));
/** «Ooo», «oho» — восклицания, а не нули. */
const EXCLAMATION = /^[oh]+$/u;
/** Длиннее числительных с окончаниями не бывает: «сегіздіктеріңізді». */
export const MAX_NUMERAL = 24;

/**
 * Сколько букв с места `from` складываются из числительных подряд, до одной из границ `ends`; 0 — нисколько.
 * Время линейно: у каждой позиции ограниченное число продолжений.
 */
export function gluedLength(word: string, from: number, ends: ReadonlySet<number>, piece = ANY_PIECE): number {
  const reachable = new Set([from]);
  let longest = 0;
  // Множество обходится в порядке добавления и пополняется по ходу: место, куда не дойти, не рассматривается
  for (const start of reachable) {
    if (ends.has(start)) longest = Math.max(longest, start - from);
    const limit = Math.min(MAX_NUMERAL, word.length - start);
    for (let length = 1; length <= limit; length++) {
      if (piece.test(word.slice(start, start + length))) reachable.add(start + length);
    }
  }
  return longest;
}

const isGluedFrom = (piece: RegExp, word: string) => gluedLength(word, 0, new Set([word.length]), piece) > 0;

/** Символы, которых не видно на экране, в том числе «буквы»-заполнители хангыля и пустой знак Брайля. */
export const INVISIBLE = "\\p{Cf}\\p{Default_Ignorable_Code_Point}\\u2800";

/** Невидимые символы и все знаки над и под буквами, кроме краткой (й) и двоеточия (ё). */
const OTHER_MARKS = new RegExp(`[^\\P{M}\\u0306\\u0308]|[${INVISIBLE}]`, "gu");

/** Ударение («четы́ре») и прочие знаки убираются, кроме нужных «й» и «ё»: они собираются в одну букву. */
export const toPlain = (word: string) => word.toLowerCase().replace(OTHER_MARKS, "").normalize("NFC").replace(/ё/g, "е");

export const isOrdinary = (word: string) => ORDINARY.test(toPlain(word));

export function wordKind(word: string): WordKind {
  const plain = toPlain(word);
  const known = KINDS.find(([, pattern]) => pattern.test(plain))?.[0];
  if (known) return known;
  if (EXCLAMATION.test(plain) || !isGluedFrom(ANY_PIECE, plain)) return "other";
  return isGluedFrom(RUSSIAN_ENGLISH_PIECE, plain) ? "number" : "kazakh";
}
