/** Сообщения между экраном и рабочим потоком, где живут модели. Звук и текст не покидают браузер. */
import { CALL_LANGUAGES, type CallLanguage } from "../stages/types";

export { CALL_LANGUAGES, type CallLanguage };

export type SpeechModel = "whisper" | "gigaam";

/** Казахский Whisper распознаёт плохо, GigaAM ошибается в нём втрое реже, см. docs/asr-check.md. */
export const SPEECH_MODELS: Record<CallLanguage, SpeechModel> = { ru: "whisper", en: "whisper", kk: "gigaam" };

/** Всё, на что поток обязан ответить. */
export type AnsweredRequest =
  /** Загрузить модели для микрофона на этом языке; `null` — только то, что нужно примеру, без распознавания речи. */
  | { type: "load"; language: CallLanguage | null }
  /** Реплика с микрофона, 16 кГц моно. */
  | { type: "audio"; callId: number; language: CallLanguage; samples: Float32Array }
  /** Готовый текст: пример звонка без микрофона. */
  | { type: "text"; callId: number; language: CallLanguage; text: string };

export type WorkerRequest =
  | AnsweredRequest
  /** Разговор стёрт: всё, что ещё не распознано, больше не нужно. Ответа на это сообщение нет. */
  | { type: "forget" };

export type WorkerResponse =
  /** Доля скачанного, от 0 до 1. */
  | { type: "progress"; loaded: number }
  | { type: "ready" }
  /** Поток заменён новым, загруженных моделей в нём нет. Приходит раньше сообщения о самом сбое. */
  | { type: "lost" }
  /** Модели сами загрузились заново после сбоя: для микрофона на этом языке или, если `null`, только для примера. */
  | { type: "restored"; language: CallLanguage | null }
  /** Ответ на каждую реплику; `text: null` — речи в ней не оказалось или разговор уже стёрт. */
  | { type: "utterance"; callId: number; text: string | null; vector: number[] }
  | { type: "failed"; callId: number | null; reason: FailureReason };

export type FailureReason = "no-webgpu" | "load" | "recognition";
