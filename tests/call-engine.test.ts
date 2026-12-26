import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_LINE_MS, createCallEngine, errorFor, isLoadingFor, isLoadingSample, statusFor, type EngineParts } from "@/lib/call/engine";
import type { WorkerRequest, WorkerResponse } from "@/lib/call/messages";
import { isNoisePhrase } from "@/lib/call/noise-phrases";
import type { StageModel } from "@/lib/stages/model";
import weights from "@/lib/stages/weights.json";

const VECTOR = Array.from({ length: 384 }, () => 0);

function setup(openMicrophone: EngineParts["openMicrophone"] = async () => () => {}) {
  const sent: WorkerRequest[] = [];
  const worker: EngineParts["worker"] = { postMessage: (m) => void sent.push(m), onmessage: null };
  const engine = createCallEngine({ model: weights as StageModel, worker, openMicrophone });
  const answer = (data: WorkerResponse) => worker.onmessage?.({ data } as MessageEvent<WorkerResponse>);
  const ready = () => {
    engine.load("en");
    answer({ type: "ready" });
  };
  return { engine, sent, answer, ready };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ход звонка", () => {
  it("загрузка: полоса не идёт назад, повторный запуск не грузит дважды", () => {
    const { engine, sent, answer } = setup();
    engine.load("en");
    engine.load("en");
    expect(sent).toEqual([{ type: "load", language: "en" }]);
    answer({ type: "progress", loaded: 0.6 });
    answer({ type: "progress", loaded: 0.4 });
    expect(engine.getState()).toMatchObject({ status: "loading", progress: 0.6 });
    answer({ type: "ready" });
    expect(engine.getState()).toMatchObject({ status: "ready", progress: 1 });
  });

  it("без WebGPU возвращается к началу с причиной, можно попробовать снова", () => {
    const { engine, answer } = setup();
    engine.load("en");
    answer({ type: "failed", callId: null, reason: "no-webgpu" });
    expect(engine.getState()).toMatchObject({ status: "idle", error: "no-webgpu" });
    engine.load("en");
    expect(engine.getState()).toMatchObject({ status: "loading", error: null });
  });

  it("казахскому нужна своя модель: готовность к русскому её не заменяет", () => {
    const { engine, sent, answer, ready } = setup();
    ready();
    expect(["ru", "en", "kk"].map((l) => statusFor(engine.getState(), l as "ru"))).toEqual(["ready", "ready", "idle"]);
    engine.load("ru");
    expect(sent).toHaveLength(1);
    engine.load("kk");
    expect(sent.at(-1)).toEqual({ type: "load", language: "kk" });
    // Поток после сбоя новый, прежней модели в нём нет
    answer({ type: "lost" });
    answer({ type: "failed", callId: null, reason: "load" });
    expect(engine.getState()).toMatchObject({ status: "idle", readyFor: [], error: "load" });
    engine.load("kk");
    answer({ type: "ready" });
    expect(statusFor(engine.getState(), "kk")).toBe("ready");
  });

  it("микрофон отключился: звонок окончен, сообщение остаётся и после ответа на последнюю реплику", async () => {
    let feed: (samples: Float32Array) => void = () => {};
    let lose = () => {};
    const { engine, answer, ready } = setup(async (onAudio, _, onLost) => {
      feed = onAudio;
      lose = onLost;
      return () => {};
    });
    ready();
    await engine.startMicrophone("ru");
    feed(new Float32Array(16_000).fill(0.2));
    lose();
    expect(engine.getState()).toMatchObject({ status: "finished", pending: 1, error: "microphone-lost" });
    answer({ type: "utterance", callId: 1, text: "Алло", vector: VECTOR });
    expect(engine.getState()).toMatchObject({ pending: 0, view: { lines: ["Алло"] }, error: "microphone-lost" });
  });

  it("пример идёт по репликам и заканчивается сам", () => {
    const { engine, sent, answer, ready } = setup();
    ready();
    engine.startSample("ru", ["Алло", "Код 4821"]);
    expect(sent.at(-1)).toMatchObject({ type: "text", text: "Алло" });
    vi.advanceTimersByTime(SAMPLE_LINE_MS);
    expect(engine.getState()).toMatchObject({ status: "listening", pending: 2 });
    answer({ type: "utterance", callId: 1, text: "Алло", vector: VECTOR });
    answer({ type: "utterance", callId: 1, text: "Код 4821", vector: VECTOR });
    expect(engine.getState()).toMatchObject({ pending: 0, view: { lines: ["Алло", "Код •••"] } });
    vi.advanceTimersByTime(SAMPLE_LINE_MS);
    expect(engine.getState().status).toBe("finished");
  });

  it("ответ по стёртому разговору не попадает в новый", () => {
    const { engine, answer, ready } = setup();
    ready();
    engine.startSample("ru", ["Алло"]);
    engine.reset();
    expect(engine.getState()).toMatchObject({ status: "ready", pending: 0, view: { lines: [] } });
    engine.startSample("ru", ["Привет"]);
    answer({ type: "utterance", callId: 1, text: "Алло", vector: VECTOR });
    expect(engine.getState()).toMatchObject({ pending: 1, view: { lines: [] } });
  });

  it("сбой одной реплики виден, но разговор и тревога остаются", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { engine, answer, ready } = setup();
    ready();
    engine.startSample("ru", ["Алло", "Да"]);
    answer({ type: "utterance", callId: 1, text: "Алло", vector: VECTOR });
    const { view } = engine.getState();
    answer({ type: "utterance", callId: 1, text: "Да", vector: [NaN] });
    expect(engine.getState()).toMatchObject({ status: "listening", error: "recognition" });
    expect(engine.getState().view).toBe(view);
  });

  it("микрофон: речь уходит в модель, при остановке звук закрыт и последняя реплика отдана", async () => {
    const close = vi.fn();
    let feed: (samples: Float32Array) => void = () => {};
    const { engine, sent, ready } = setup(async (onAudio) => {
      feed = onAudio;
      return close;
    });
    ready();
    await engine.startMicrophone("kk");
    feed(new Float32Array(16_000).fill(0.0001));
    feed(new Float32Array(16_000).fill(0.2));
    engine.stop();
    expect(close).toHaveBeenCalledOnce();
    expect(engine.getState()).toMatchObject({ status: "finished", pending: 1 });
    expect(sent.at(-1)).toMatchObject({ type: "audio", language: "kk", callId: 1 });
  });

  it("пока с микрофона не пошёл звук, экран не говорит, что слушает", async () => {
    let feed: (samples: Float32Array) => void = () => {};
    const { engine, ready } = setup(async (onAudio) => {
      feed = onAudio;
      return () => {};
    });
    ready();
    const opening = engine.startMicrophone("en");
    expect(engine.getState()).toMatchObject({ status: "listening", isOpening: true });
    await opening;
    feed(new Float32Array(128)); // открытый, но ещё немой микрофон отдаёт нули
    expect(engine.getState().isOpening).toBe(true);
    feed(new Float32Array(128).fill(0.0001));
    expect(engine.getState().isOpening).toBe(false);
  });

  it("остановка, отказ и пример не оставляют ожидание микрофона", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const denied = setup(async () => Promise.reject(new Error("NotAllowedError")));
    denied.ready();
    await denied.engine.startMicrophone("en");
    expect(denied.engine.getState().isOpening).toBe(false);

    const slow = setup();
    slow.ready();
    void slow.engine.startMicrophone("en");
    slow.engine.stop();
    expect(slow.engine.getState().isOpening).toBe(false);
    slow.engine.startSample("en", ["Hello"]);
    expect(slow.engine.getState()).toMatchObject({ status: "listening", isOpening: false });
  });

  it("нет доступа к микрофону — понятная ошибка; остановка до открытия закрывает микрофон", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const denied = setup(async () => Promise.reject(new Error("denied")));
    denied.ready();
    await denied.engine.startMicrophone("ru");
    expect(denied.engine.getState()).toMatchObject({ status: "ready", error: "microphone" });

    const close = vi.fn();
    const slow = setup(async () => close);
    slow.ready();
    const opening = slow.engine.startMicrophone("ru");
    slow.engine.stop();
    await opening;
    expect(close).toHaveBeenCalledOnce();
  });
});

describe("пример без модели речи", () => {
  it("загружает только модель смысла и потом начинается сам", () => {
    const { engine, sent, answer } = setup();
    engine.startSample("en", ["Hello", "Yes"]);
    expect(sent).toEqual([{ type: "load", language: null }]);
    expect(engine.getState()).toMatchObject({ status: "loading", isSampleReady: false });
    expect(isLoadingSample(engine.getState())).toBe(true);
    expect(isLoadingFor(engine.getState(), "en")).toBe(false);
    answer({ type: "ready" });
    expect(engine.getState()).toMatchObject({ status: "listening", isSampleReady: true });
    expect(sent.at(-1)).toMatchObject({ type: "text", language: "en", text: "Hello" });
  });

  it("повторное нажатие во время загрузки ничего не меняет", () => {
    const { engine, sent, answer } = setup();
    engine.startSample("en", ["Hello"]);
    engine.startSample("en", ["Another"]);
    expect(sent).toHaveLength(1);
    answer({ type: "ready" });
    expect(sent.at(-1)).toMatchObject({ type: "text", text: "Hello" });
  });

  it("следующий пример на любом языке начинается без загрузки", () => {
    const { engine, sent, answer } = setup();
    engine.startSample("en", ["Hello"]);
    answer({ type: "ready" });
    engine.reset();
    engine.startSample("kk", ["Алло"]);
    expect(sent.at(-1)).toMatchObject({ type: "text", language: "kk", text: "Алло" });
    expect(sent.filter(({ type }) => type === "load")).toHaveLength(1);
  });

  it("микрофону после примера всё ещё нужна подготовка", () => {
    const { engine, sent, answer } = setup();
    engine.startSample("en", ["Hello"]);
    answer({ type: "ready" });
    answer({ type: "utterance", callId: 1, text: "Hello", vector: VECTOR });
    engine.reset();
    expect(statusFor(engine.getState(), "en")).toBe("idle");
    engine.load("en");
    expect(sent.at(-1)).toEqual({ type: "load", language: "en" });
    answer({ type: "ready" });
    expect(["ru", "en", "kk"].map((l) => statusFor(engine.getState(), l as "ru"))).toEqual(["ready", "ready", "idle"]);
  });

  it("не загрузилось: ошибка видна на любом языке, а пример не начинается сам после другой загрузки", () => {
    const { engine, sent, answer } = setup();
    engine.startSample("en", ["Hello"]);
    answer({ type: "failed", callId: null, reason: "load" });
    expect(engine.getState()).toMatchObject({ status: "idle", isSampleReady: false });
    expect(errorFor(engine.getState(), "kk")).toBe("load");
    engine.load("en");
    answer({ type: "ready" });
    expect(engine.getState()).toMatchObject({ status: "ready", isSampleReady: true });
    expect(sent.at(-1)).toEqual({ type: "load", language: "en" });
  });

  it("поток заменён без моделей: пример снова начинается с загрузки", () => {
    const { engine, sent, answer, ready } = setup();
    ready();
    answer({ type: "lost" });
    engine.startSample("en", ["Hello"]);
    expect(sent.at(-1)).toEqual({ type: "load", language: null });
  });

  it("после замены потока готово только то, что снова загрузилось", () => {
    const { engine, answer, ready } = setup();
    ready();
    engine.startSample("en", ["Hello"]);
    answer({ type: "lost" });
    answer({ type: "failed", callId: 1, reason: "recognition" });
    engine.reset();
    expect(engine.getState()).toMatchObject({ readyFor: [], isSampleReady: false });
    answer({ type: "restored", language: null });
    expect(engine.getState()).toMatchObject({ readyFor: [], isSampleReady: true });
    answer({ type: "restored", language: "en" });
    expect(["ru", "en", "kk"].map((l) => statusFor(engine.getState(), l as "ru"))).toEqual(["ready", "ready", "idle"]);
  });

  it("микрофон после примера: поток заменён, и даже реплика без речи возвращает готовность", async () => {
    const { engine, sent, answer, ready } = setup(async (onAudio) => {
      onAudio(new Float32Array(16_000).fill(0.2));
      return () => {};
    });
    engine.startSample("en", ["Hello"]);
    answer({ type: "ready" });
    engine.reset();
    ready();
    await engine.startMicrophone("en");
    engine.stop();
    expect(sent.at(-1)).toMatchObject({ type: "audio", callId: 3 });
    answer({ type: "lost" });
    answer({ type: "utterance", callId: 3, text: null, vector: [] });
    engine.reset();
    expect(statusFor(engine.getState(), "en")).toBe("ready");
  });

  it("пример, выбранный во время восстановления, ждёт своей загрузки и начинается один раз", () => {
    const { engine, sent, answer, ready } = setup();
    ready();
    engine.startSample("en", ["Hello"]);
    answer({ type: "lost" });
    answer({ type: "failed", callId: 1, reason: "recognition" });
    engine.reset();
    engine.startSample("en", ["Again"]);
    answer({ type: "restored", language: null });
    expect(isLoadingSample(engine.getState())).toBe(true);
    answer({ type: "ready" });
    expect(sent.filter(({ type }) => type === "text").map((m) => "text" in m && m.text)).toEqual(["Hello", "Again"]);
  });
});

it("выдуманные распознаванием титры отбрасываются, речь — нет", () => {
  for (const t of ["", " ... ", "Продолжение следует...", "Субтитры сделал DimaTorzok", "[Music]", "Thanks for watching!", "you", "foreign", "Oh, my God."]) {
    expect(isNoisePhrase(t), t).toBe(true);
  }
  for (const t of ["Спасибо", "Thank you.", "Субтитрами не пользуюсь", "Код", "Are you there?", "A foreign transfer", "Oh my God, what do I do?"]) {
    expect(isNoisePhrase(t), t).toBe(false);
  }
});
