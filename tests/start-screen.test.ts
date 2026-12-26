/** Начальный экран: пример доступен сразу, настоящий звонок — после большой загрузки, кнопки делают то, что на них написано. */
import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COPY } from "@/lib/call/copy";
import { createCallEngine, type EngineParts } from "@/lib/call/engine";
import { CALL_LANGUAGES, type CallLanguage, type WorkerResponse } from "@/lib/call/messages";
import { SAMPLE_CALLS } from "@/lib/call/samples";
import type { StageModel } from "@/lib/stages/model";
import weights from "@/lib/stages/weights.json";
import { CallScreen } from "@/ui/CallScreen";
import { Setup } from "@/ui/Setup";

type AnyElement = ReactElement<{ children?: ReactNode; onClick?: () => void }>;

const elementsIn = (node: ReactNode): AnyElement[] =>
  Children.toArray(node).flatMap((child) =>
    isValidElement<AnyElement["props"]>(child) ? [child, ...elementsIn(child.props.children)] : [],
  );

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup(language: CallLanguage, openMicrophone: EngineParts["openMicrophone"] = vi.fn()) {
  const worker: EngineParts["worker"] = { postMessage: vi.fn(), onmessage: null };
  const engine = createCallEngine({ model: weights as StageModel, worker, openMicrophone });
  const answer = (data: WorkerResponse) => worker.onmessage?.({ data } as MessageEvent<WorkerResponse>);
  const page = () =>
    renderToStaticMarkup(createElement(CallScreen, { engine, language, state: engine.getState(), onLanguageChange: vi.fn() }))
      .replaceAll("&#x27;", "'");
  /** Хуков в `Setup` нет, поэтому кнопку можно найти в дереве, которое он вернул, и DOM не нужен. */
  const press = (label: string) => {
    const button = elementsIn(Setup({ engine, language, state: engine.getState() }))
      .find(({ type, props }) => type === "button" && Children.toArray(props.children).includes(label));
    expect(button, label).toBeDefined();
    button!.props.onClick!();
  };
  return { engine, worker, answer, page, press };
}

describe.each(CALL_LANGUAGES)("начальный экран — %s", (language) => {
  const copy = COPY[language];

  it("до загрузки доступны и пример, и подготовка к звонку, у каждого свой объём", () => {
    const { page } = setup(language);
    for (const text of [copy.sampleScam, copy.sampleOrdinary, copy.sampleNote, copy.loadModels, copy.downloadNote, copy.howTo]) {
      expect(page()).toContain(text);
    }
  });

  it("пока микрофон включается, нет ни «Слушаю», ни оценки разговора", async () => {
    let feed: (samples: Float32Array) => void = () => {};
    const { engine, answer, page } = setup(language, async (onAudio) => {
      feed = onAudio;
      return () => {};
    });
    const announced = () => page().match(/role="status"[^>]*>([^<]*)/)?.[1];
    engine.load(language);
    answer({ type: "ready" });
    await engine.startMicrophone(language);
    expect(announced()).toBe(copy.openingMicrophone);
    expect(page()).toContain(`>${copy.openingMicrophone}</h1>`);
    for (const text of [copy.status.listening, copy.levels.calm, copy.levelHints.calm]) expect(page()).not.toContain(text);

    feed(new Float32Array(128).fill(0.001));
    expect(announced()).toBe(copy.status.listening);
    expect(page()).toContain(`>${copy.levels.calm}</h1>`);
    expect(page()).not.toContain(copy.openingMicrophone);
  });

  it("пока готовится пример, сказано, что именно готовится, а язык не меняется", () => {
    const { engine, page } = setup(language);
    engine.startSample(language, ["Алло"]);
    const status = page().match(/role="status"[^>]*>([^<]*)/)?.[1];
    expect(status).toBe(copy.loadingSample.title);
    expect(page()).toMatch(/<select[^>]* disabled/);
    for (const text of [`<h1>${copy.loadingSample.title}</h1>`, copy.sampleNote]) expect(page()).toContain(text);
    for (const text of [copy.howTo, copy.downloadNote]) expect(page()).not.toContain(text);
  });

  it("после примера остаётся подготовка к звонку, а второй пример ничего не скачивает", () => {
    const { engine, answer, page } = setup(language);
    engine.startSample(language, ["Алло"]);
    answer({ type: "ready" });
    engine.reset();
    for (const text of [copy.sampleScam, copy.loadModels, copy.downloadNote]) expect(page()).toContain(text);
    expect(page()).not.toContain(copy.sampleNote);
  });

  it("нет WebGPU: ошибка видна, но примеры остаются", () => {
    const { engine, answer, page } = setup(language);
    engine.load(language);
    answer({ type: "failed", callId: null, reason: "no-webgpu" });
    for (const text of [copy.errors["no-webgpu"], copy.sampleScam, copy.sampleOrdinary]) expect(page()).toContain(text);
  });

  it.each(["scam", "ordinary"] as const)("кнопка примера запускает именно его, на языке экрана — %s", (kind) => {
    const { worker, answer, press } = setup(language);
    press(kind === "scam" ? copy.sampleScam : copy.sampleOrdinary);
    answer({ type: "ready" });
    const [text] = SAMPLE_CALLS[language][kind];
    expect(worker.postMessage).toHaveBeenLastCalledWith({ type: "text", callId: 1, language, text });
  });

  it("«Подготовить» и «Начать слушать» работают на языке экрана, примеры остаются и после подготовки", async () => {
    const { engine, worker, answer, page, press } = setup(language, async (onAudio) => {
      onAudio(new Float32Array(16_000).fill(0.2));
      return () => {};
    });
    press(copy.loadModels);
    expect(worker.postMessage).toHaveBeenLastCalledWith({ type: "load", language });
    answer({ type: "ready" });
    for (const text of [copy.sampleScam, copy.sampleOrdinary]) expect(page()).toContain(text);
    press(copy.listen);
    await vi.advanceTimersByTimeAsync(0);
    engine.stop();
    expect(worker.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: "audio", language }));
  });

  it("подготовка к звонку не выдаётся за подготовку примера", () => {
    const { engine, answer, page } = setup(language);
    engine.load(language);
    answer({ type: "progress", loaded: 0.4 });
    for (const text of [copy.howTo, copy.downloadNote, 'value="0.4"']) expect(page()).toContain(text);
    expect(page()).not.toContain(copy.loadingSample.title);
    expect(page()).not.toMatch(/<select[^>]* disabled/);
  });

  it("не загрузилось нужное примеру: ошибка показана один раз", () => {
    const { engine, answer, page } = setup(language);
    engine.startSample(language, ["Алло"]);
    answer({ type: "failed", callId: null, reason: "load" });
    expect(page().match(/role="alert"/g)).toHaveLength(1);
  });

  it("не дали доступ к микрофону: об этом сказано на экране", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { engine, answer, page } = setup(language, async () => Promise.reject(new Error("denied")));
    engine.load(language);
    answer({ type: "ready" });
    await engine.startMicrophone(language);
    expect(page()).toContain(copy.errors.microphone);
  });

  it("пока реплика разбирается, об этом сказано, после ответа надпись пропадает", () => {
    const { engine, answer, page } = setup(language);
    engine.startSample(language, ["Алло"]);
    answer({ type: "ready" });
    expect(page()).toContain(copy.processing);
    answer({ type: "utterance", callId: 1, text: null, vector: [] });
    expect(page()).not.toContain(copy.processing);
  });
});
