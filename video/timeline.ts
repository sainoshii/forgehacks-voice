/**
 * Что говорит диктор и когда. По этому файлу делаются голос, субтитры и само видео.
 * `at` — секунда от начала сцены; без него фраза идёт сразу за предыдущей. Одна фраза — одна строка субтитров.
 */
export interface Line {
  text: string;
  at?: number;
}

export interface Scene {
  id: string;
  seconds: number;
  /** Подпись сверху, чтобы зритель понимал, что именно ему показывают. */
  caption?: string;
  /** В ролик идёт и звук самой сцены: под голосом диктора он тише. */
  hasSound?: boolean;
  lines: Line[];
}

export const SCENES: Scene[] = [
  {
    id: "hook",
    seconds: 15,
    lines: [
      { at: 0.4, text: "A scammer can fake a name, a bank and a friendly voice." },
      { at: 4.4, text: "But they still need six digits from you." },
      { at: 9.3, text: "Sixth Digit is built to warn you before the last one." },
    ],
  },
  {
    id: "problem",
    seconds: 16,
    lines: [
      { at: 0.6, text: "In 2025, account takeover cost people over 262 million dollars by November." },
      { at: 8.6, text: "The caller scares you, asks for secrecy, then asks for the code." },
    ],
  },
  {
    id: "idea",
    seconds: 11,
    // Рамки в кадре загораются по этим секундам: после правки сцену надо снять заново
    lines: [
      { at: 0.4, text: "So I built a second pair of ears." },
      { at: 3, text: "Put the call on speaker next to your computer." },
      { at: 6.4, text: "The conversation never leaves your browser." },
    ],
  },
  {
    id: "scam",
    seconds: 44,
    caption: "Sample call, fed in as text",
    lines: [
      { at: 0.4, text: "Here is a sample call." },
      { text: "It starts politely, with someone from your bank." },
      { at: 8.2, text: "He asks about a new phone." },
      { text: "Nothing alarming yet." },
      { at: 16.2, text: "Now, fear: someone else has signed in as you." },
      { text: "The app says, be careful." },
      { at: 24.2, text: "Then, isolation: don't tell anyone, not even your family." },
      { at: 32.1, text: "And the demand: six digits." },
      { at: 34.6, text: "Stop." },
      { text: "It tells you to hang up, and shows the sentence that triggered it." },
    ],
  },
  {
    id: "ordinary",
    seconds: 10,
    caption: "Sample call, 2x speed",
    lines: [
      { at: 0.4, text: "An ordinary call can mention money too." },
      { text: "The repair shop wants thirty dollars, and the screen stays calm." },
    ],
  },
  {
    id: "live",
    seconds: 19,
    caption: "Live microphone, fictional call, computer voice",
    hasSound: true,
    // Фразы стоят в паузах снятого звонка: первая задевает только начало первой реплики, вторая звучит, пока распознаётся последняя
    lines: [
      { at: 0.1, text: "And this is live: a phone on speaker, and the laptop listening." },
      { at: 13.8, text: "Speech is recognized right here, without any cloud service." },
    ],
  },
  {
    id: "languages",
    seconds: 11,
    caption: "Sample call, fed in as text",
    lines: [
      { at: 0.4, text: "It works in Russian and Kazakh too." },
      { text: "Kazakh needed a different speech model: the first one got half the words wrong in noise." },
    ],
  },
  {
    id: "how",
    seconds: 26,
    lines: [
      { at: 0.4, text: "How does it decide?" },
      { text: "One model turns speech into text." },
      { text: "Another turns each sentence into its meaning." },
      { at: 8.2, text: "Six small classifiers, trained for this project, look for contact, fear, isolation," },
      { text: "and a demand for a code, money or access." },
      { at: 17.6, text: "Money alone means caution." },
      { text: "Add pressure, or a clear request for a code, and it says stop." },
    ],
  },
  {
    id: "results",
    seconds: 17,
    lines: [
      { at: 0.5, text: "On synthetic English calls, it said stop in 46 of 48 scams," },
      { text: "and wrongly in 10 of 64 ordinary ones." },
      { at: 9.8, text: "Out of ten scam calls from YouTube, it caught seven." },
      { at: 14.2, text: "It can be wrong." },
    ],
  },
  {
    id: "end",
    seconds: 9,
    lines: [
      { at: 0.4, text: "Sixth Digit was built during ForgeHacks." },
      { at: 3.6, text: "If someone asks for your code, hang up before the sixth digit." },
    ],
  },
];
