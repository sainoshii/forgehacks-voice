/** Whisper на шуме и тишине выдаёт фразы из субтитров, на которых учился. Это не речь собеседника. */
const PHRASES = [
  /^(?:субтитры|редактор субтитров|корректор)(?:\s|$)/u,
  /^продолжение следует$/u,
  /^спасибо за (?:просмотр|внимание)$/u,
  /^(?:thanks|thank you) for watching$/u,
  /^(?:music|applause|музыка|аплодисменты)$/u,
  // Так при выбранном английском записываются стук, шорох и речь на другом языке
  /^(?:you|foreign|oh my god)$/u,
];

export function isNoisePhrase(text: string): boolean {
  const plain = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return plain === "" || PHRASES.some((phrase) => phrase.test(plain));
}
