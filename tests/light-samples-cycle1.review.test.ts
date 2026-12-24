import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { COPY } from "@/lib/call/copy";
import { createCallEngine, SAMPLE_LINE_MS, statusFor } from "@/lib/call/engine";
import { CALL_LANGUAGES, type CallLanguage, type WorkerRequest, type WorkerResponse } from "@/lib/call/messages";
import { createRestartingWorker, LOAD_SILENCE_MS, type WorkerThread } from "@/lib/call/restarting-worker";
import { SAMPLE_CALLS } from "@/lib/call/samples";
import weights from "@/lib/stages/weights.json";
import { CallScreen } from "@/ui/CallScreen";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.doUnmock("@huggingface/transformers");
  vi.doUnmock("@/lib/call/gigaam");
  vi.resetModules();
});

function thread() {
  const sent: WorkerRequest[] = [];
  const t = {
    sent,
    postMessage: (m: WorkerRequest) => { sent.push(m); },
    terminate: vi.fn(),
    onmessage: null as WorkerThread["onmessage"],
    onerror: null as WorkerThread["onerror"],
    reply: (data: WorkerResponse) => t.onmessage?.({ data } as MessageEvent<WorkerResponse>),
    crash: () => t.onerror?.(new Event("error") as ErrorEvent),
  };
  return t;
}

const failed = { type: "failed", callId: 1, reason: "recognition" } as const;
const ready = { type: "ready" } as const;
const heard = (callId: number): WorkerResponse => ({ type: "utterance", callId, text: null, vector: [] });
const reject = () => { throw new DOMException("postMessage", "InvalidStateError"); };

function setup() {
  vi.useFakeTimers();
  const threads: ReturnType<typeof thread>[] = [];
  const worker = createRestartingWorker(() => {
    const t = thread();
    threads.push(t);
    return t;
  });
  let feed: (samples: Float32Array) => void = () => {};
  const openMicrophone = vi.fn(async (onAudio: typeof feed) => {
    feed = onAudio;
    return () => {};
  });
  const engine = createCallEngine({ worker, model: weights, openMicrophone });
  const page = (language: CallLanguage) => renderToStaticMarkup(createElement(CallScreen, {
    engine, state: engine.getState(), language, onLanguageChange: vi.fn(),
  })).replaceAll("&#x27;", "'");
  async function record() {
    engine.load("ru");
    threads[0].reply(ready);
    await engine.startMicrophone("ru");
    feed(new Float32Array(16000).fill(0.2));
    engine.stop();
    expect(threads[0].sent.at(-1)).toMatchObject({ type: "audio", callId: 1 });
  }
  return { engine, threads, page, record, openMicrophone };
}

it("C1: до ответа нового потока после сбоя речи нельзя обещать готовность микрофона", async () => {
  const { engine, threads, page, record } = setup();
  await record();
  threads[0].reply(failed);
  expect(threads[1].sent).toEqual([{ type: "load", language: "ru" }]);
  expect(engine.getState().pending).toBe(0);
  engine.reset();
  expect(page("ru").includes(COPY.ru.listen)).toBe(false);
  threads[1].reply(ready);
  expect(statusFor(engine.getState(), "ru")).toBe("ready");
});

it("C1: новый пример не заканчивается в очереди за зависшей фоновой загрузкой", () => {
  const { engine, threads } = setup();
  engine.startSample("ru", ["А"]);
  threads[0].reply(ready);
  engine.stop();
  threads[0].reply(failed);
  expect(threads[1].sent).toEqual([{ type: "load", language: null }]);
  engine.reset();
  engine.startSample("en", SAMPLE_CALLS.en.ordinary);
  vi.advanceTimersByTime(SAMPLE_CALLS.en.ordinary.length * SAMPLE_LINE_MS);
  expect(engine.getState()).toMatchObject({ status: "loading", pending: 0 });
  expect(threads[1].sent.filter(m => m.type === "text")).toEqual([]);
});

it.each(["sample", "microphone"])("C2: успешное восстановление после двух аварий учитывается — %s", async kind => {
  const { engine, threads, record } = setup();
  if (kind === "microphone") await record();
  else {
    engine.startSample("ru", ["А"]);
    threads[0].reply(ready);
    engine.stop();
  }
  threads[0].crash();
  threads[1].crash();
  expect(threads[2].sent).toEqual([{ type: "load", language: kind === "sample" ? null : "ru" }]);
  engine.reset();
  threads[2].reply(ready);
  expect.soft(engine.getState().isSampleReady).toBe(true);
  expect(statusFor(engine.getState(), "en")).toBe(kind === "sample" ? "idle" : "ready");
});

it("C3: отказ отправки Б при принятой А не выгружает речь из живого потока", () => {
  const { engine, threads } = setup();
  engine.load("en");
  const t = threads[0];
  t.reply(ready);
  engine.startSample("kk", ["А", "Б"]);
  const post = t.postMessage;
  t.postMessage = m => m.type === "text" && m.text === "Б" ? reject() : post(m);
  vi.advanceTimersByTime(2 * SAMPLE_LINE_MS);
  expect(engine.getState().error).toBe("recognition");
  t.reply(heard(1));
  expect(t.terminate).not.toHaveBeenCalled();
  expect(engine.getState().pending).toBe(0);
  engine.reset();
  expect(statusFor(engine.getState(), "ru")).toBe("ready");
});

it.each([
  ["ru", "Часть речи не распозналась"],
  ["en", "Part of the speech wasn't recognized"],
  ["kk", "Сөздің бір бөлігі танылмады"],
] as const)("C4: ошибка анализа текста не сообщает о сбое распознавания речи — %s", (language, speechError) => {
  const { engine, threads, page, openMicrophone } = setup();
  engine.startSample(language, SAMPLE_CALLS[language].ordinary);
  threads[0].reply(ready);
  threads[0].reply(failed);
  expect(openMicrophone).not.toHaveBeenCalled();
  expect(page(language)).toContain('role="alert"');
  expect.soft(page(language).includes(speechError)).toBe(false);
  engine.stop();
  expect(page(language).includes(speechError)).toBe(false);
});

it("падение при восстановлении не отменяет следующую явную загрузку", () => {
  const { engine, threads } = setup();
  engine.startSample("en", ["А"]);
  threads[0].reply(ready);
  engine.stop();
  threads[0].reply(failed);
  engine.reset();
  engine.load("kk");
  threads[1].reply({ type: "progress", loaded: 1 });
  threads[1].crash();
  expect(threads[2].sent).toEqual([{ type: "load", language: "kk" }]);
  threads[2].reply({ type: "progress", loaded: 0.25 });
  expect(engine.getState()).toMatchObject({ status: "loading", progress: 0.25 });
  threads[2].reply(ready);
  threads[1].crash();
  threads[1].reply(ready);
  expect(engine.getState()).toMatchObject({ status: "ready", isSampleReady: true, readyFor: ["kk"] });
});

it("пример → подготовка → микрофон → пример на другом языке без новой загрузки", async () => {
  const { engine, threads, openMicrophone } = setup();
  engine.startSample("ru", ["А"]);
  const t = threads[0];
  t.reply(ready);
  t.reply(heard(1));
  engine.stop();
  engine.reset();
  engine.load("en");
  t.reply(ready);
  await engine.startMicrophone("ru");
  engine.stop();
  engine.reset();
  engine.startSample("kk", ["Б"]);
  expect(t.sent.filter(m => m.type === "load")).toEqual([
    { type: "load", language: null }, { type: "load", language: "en" },
  ]);
  expect(t.sent.at(-1)).toMatchObject({ type: "text", text: "Б", language: "kk" });
  expect(openMicrophone).toHaveBeenCalledOnce();
});

it("таймаут примера, поздний ready, успешная подготовка и обратный переход", async () => {
  const { engine, threads, openMicrophone } = setup();
  engine.startSample("en", ["А"]);
  engine.startSample("kk", ["Б"]);
  engine.load("ru");
  expect(threads[0].sent).toEqual([{ type: "load", language: null }]);
  vi.advanceTimersByTime(LOAD_SILENCE_MS);
  expect(engine.getState()).toMatchObject({ status: "idle", error: "load" });
  engine.load("ru");
  threads[0].reply(ready);
  expect(engine.getState().status).toBe("loading");
  threads[1].reply(ready);
  expect(threads[1].sent).toEqual([{ type: "load", language: "ru" }]);
  await engine.startMicrophone("en");
  engine.stop();
  engine.reset();
  engine.startSample("kk", ["В"]);
  expect(threads[1].sent.at(-1)).toMatchObject({ type: "text", text: "В", language: "kk" });
  expect(openMicrophone).toHaveBeenCalledOnce();
});

it("отказ принять load, повтор, поздние ответы и один запуск без микрофона", () => {
  const { engine, threads, openMicrophone } = setup();
  engine.load("ru");
  threads[0].reply(ready);
  threads[0].postMessage = reject;
  engine.load("kk");
  threads[1].reply({ type: "failed", callId: null, reason: "load" });
  engine.startSample("en", ["А"]);
  threads[2].reply(ready);
  threads[0].crash();
  threads[1].reply(ready);
  vi.advanceTimersByTime(SAMPLE_LINE_MS);
  expect(threads[2].sent).toEqual([
    { type: "load", language: null }, { type: "text", language: "en", callId: 1, text: "А" },
  ]);
  expect(openMicrophone).not.toHaveBeenCalled();
});

it.each(CALL_LANGUAGES)("заголовки, описания и место ошибки на языке %s", language => {
  const { engine, threads, page } = setup();
  const html = () => page(language);
  expect(html().match(/<h[12]/g)).toEqual(["<h1", "<h2", "<h2"]);
  expect(html().match(/aria-describedby="sample-download"/g)).toHaveLength(2);
  expect(html()).toContain('id="sample-download">' + COPY[language].sampleNote);
  expect(html()).toContain('aria-describedby="download"');
  expect(html()).toContain('id="download">' + COPY[language].downloadNote);
  engine.startSample(language, ["А"]);
  expect(html()).toMatch(/<select[^>]*disabled/);
  const failure = { type: "failed", reason: "load", callId: null } as const;
  threads[0].reply(failure);
  for (const l of CALL_LANGUAGES) {
    expect(page(l).split("</section>")[0]).toContain(COPY[l].errors.load);
    expect(page(l)).not.toMatch(/<select[^>]*disabled/);
  }
  engine.load(language);
  threads[1].reply(failure);
  expect(html().split("</section>")[0]).not.toContain('role="alert"');
  expect(html().split("</section>")[1]).toContain(COPY[language].errors.load);
});

it("worker: забытая при загрузке реплика, повтор E5, затем только Whisper для ru и en", async () => {
  const replies: WorkerResponse[] = [];
  const scope = {
    postMessage: (data: WorkerResponse) => { replies.push(data); },
    onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
  };
  const ask = (data: WorkerRequest) => scope.onmessage!({ data } as MessageEvent<WorkerRequest>);
  vi.stubGlobal("self", scope);
  const requestAdapter = vi.fn(async () => ({}));
  vi.stubGlobal("navigator", { gpu: { requestAdapter } });
  vi.spyOn(console, "error").mockImplementation(() => {});
  const embed = vi.fn(async () => ({ data: [1] }));
  const whisper = vi.fn(async () => ({ text: "Hi" }));
  const gate = Promise.withResolvers<void>();
  let attempts = 0;
  const pipeline = vi.fn(async (task: string, name: string, options: {
    progress_callback: (info: { status: string; name: string; file: string; loaded: number }) => void;
  }) => {
    const progress = (file: string, loaded: number) => options.progress_callback({ status: "progress", name, file, loaded });
    if (task === "feature-extraction") {
      if (++attempts === 1) throw Error("download failed");
      progress("tokenizer.json", 17e6);
      progress("model.onnx", 50.5e6);
      await gate.promise;
      return embed;
    }
    progress("encoder.onnx", 283e6);
    return whisper;
  });
  vi.doMock("@huggingface/transformers", () => ({ pipeline, env: {}, LogLevel: { NONE: 0 } }));
  vi.doMock("@/lib/call/gigaam", () => ({ GIGAAM_BYTES: 1, loadGigaam: vi.fn() }));
  await import("@/lib/call/worker");
  ask({ type: "load", language: null });
  await vi.waitFor(() => expect(replies).toEqual([{ type: "failed", reason: "load", callId: null }]));
  replies.length = 0;
  ask({ type: "text", callId: 1, language: "ru", text: "А" });
  await vi.waitFor(() => expect(replies.at(-1)).toEqual({ type: "progress", loaded: 0.5 }));
  expect(requestAdapter).not.toHaveBeenCalled();
  ask({ type: "forget" });
  gate.resolve();
  await vi.waitFor(() => expect(replies.at(-1)).toEqual(heard(1)));
  expect(embed).not.toHaveBeenCalled();
  replies.length = 0;
  ask({ type: "load", language: "ru" });
  ask({ type: "load", language: "en" });
  await vi.waitFor(() => expect(replies).toEqual([{ type: "progress", loaded: 0.5 }, ready, ready]));
  expect(requestAdapter).toHaveBeenCalledOnce();
  expect(pipeline.mock.calls.map(([task]) => task)).toEqual([
    "feature-extraction", "feature-extraction", "automatic-speech-recognition",
  ]);
});
