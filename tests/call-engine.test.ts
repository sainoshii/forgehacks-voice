import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_LINE_MS, createCallEngine, statusFor, type EngineParts } from "@/lib/call/engine";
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
    answer({ type: "failed", callId: null, reason: "load" });
    // Поток после сбоя новый, прежней модели в нём нет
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

it("выдуманные распознаванием титры отбрасываются, речь — нет", () => {
  for (const t of ["", " ... ", "Продолжение следует...", "Субтитры сделал DimaTorzok", "[Music]", "Thanks for watching!"]) {
    expect(isNoisePhrase(t), t).toBe(true);
  }
  for (const t of ["Спасибо", "Thank you.", "Субтитрами не пользуюсь", "Код"]) expect(isNoisePhrase(t), t).toBe(false);
});
