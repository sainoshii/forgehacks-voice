/** Сообщения между экраном и рабочим потоком, где живут модели. Звук и текст не покидают браузер. */

export const CALL_LANGUAGES = ["ru", "kk", "en"] as const;
export type CallLanguage = (typeof CALL_LANGUAGES)[number];

export type WorkerRequest =
  | { type: "load" }
  /** Реплика с микрофона, 16 кГц моно. */
  | { type: "audio"; callId: number; language: CallLanguage; samples: Float32Array }
  /** Готовый текст: пример звонка без микрофона. */
  | { type: "text"; callId: number; text: string };

export type WorkerResponse =
  /** Доля скачанного, от 0 до 1. */
  | { type: "progress"; loaded: number }
  | { type: "ready" }
  /** Ответ на каждую реплику; `text: null` — речи в ней не оказалось. */
  | { type: "utterance"; callId: number; text: string | null; vector: number[] }
  | { type: "failed"; callId: number | null; reason: FailureReason };

export type FailureReason = "no-webgpu" | "load" | "recognition";
