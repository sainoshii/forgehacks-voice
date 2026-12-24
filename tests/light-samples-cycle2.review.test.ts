import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { COPY } from "@/lib/call/copy";
import { createCallEngine, SAMPLE_LINE_MS, statusFor } from "@/lib/call/engine";
import { CALL_LANGUAGES, type CallLanguage, type WorkerRequest, type WorkerResponse } from "@/lib/call/messages";
import { createRestartingWorker, LOAD_SILENCE_MS, type WorkerThread } from "@/lib/call/restarting-worker";
import weights from "@/lib/stages/weights.json";
import { CallScreen } from "@/ui/CallScreen";

afterEach(() => { vi.useRealTimers(); });

const ready = { type: "ready" } as const;
const failed = { type: "failed", reason: "recognition", callId: 1 } as const;
const line = (text: string, callId = 1) => ({ type: "text", text, callId, language: "ru" } as const);
const refuse = () => { throw new DOMException("postMessage", "InvalidStateError"); };

function makeThread() {
  const sent: WorkerRequest[] = [];
  const thread = {
    sent,
    postMessage: (m: WorkerRequest) => { sent.push(m); },
    onmessage: null as WorkerThread["onmessage"],
    onerror: null as WorkerThread["onerror"],
    terminate: vi.fn(),
    reply: (data: WorkerResponse) => thread.onmessage?.({ data } as MessageEvent<WorkerResponse>),
    crash: () => thread.onerror?.(new Event("error") as ErrorEvent),
  };
  return thread;
}

function setup() {
  vi.useFakeTimers();
  const threads: ReturnType<typeof makeThread>[] = [];
  const worker = createRestartingWorker(() => {
    const t = makeThread();
    threads.push(t);
    return t;
  });
  let feed: (samples: Float32Array) => void = () => {};
  const engine = createCallEngine({
    worker, model: weights,
    openMicrophone: async (onAudio) => { feed = onAudio; return () => {}; },
  });
  const page = (language: CallLanguage) => renderToStaticMarkup(createElement(CallScreen, {
    engine, language, state: engine.getState(), onLanguageChange: vi.fn(),
  }));
  async function restoring() {
    engine.load("ru");
    threads[0].reply(ready);
    await engine.startMicrophone("ru");
    feed(new Float32Array(16000).fill(0.2));
    engine.stop();
    expect(threads[0].sent.at(-1)?.type).toBe("audio");
    threads[0].reply(failed);
    engine.reset();
    expect(threads[1].sent).toEqual([{ type: "load", language: "ru" }]);
    expect(page("ru")).toContain(COPY.ru.loadModels);
    return threads[1];
  }
  return { engine, page, worker, threads, restoring };
}

it.each(["ru", "kk"] as const)("C1: отказ принять load(%s) не скрывает восстановленный Whisper", async language => {
  const { restoring, engine, page } = setup();
  const t = await restoring();
  const post = t.postMessage;
  t.postMessage = refuse;
  engine.load(language);
  t.postMessage = post;
  expect(t.terminate).not.toHaveBeenCalled();
  expect(page(language)).toContain(COPY[language].errors.load);
  t.reply(ready);
  expect(engine.getState().readyFor).toContain("ru");
  expect.soft(statusFor(engine.getState(), "en")).toBe("ready");
  expect.soft(page("ru").includes(COPY.ru.listen)).toBe(true);
  expect(page("ru").includes(COPY.ru.errors.load)).toBe(false);
  if (language === "kk") expect(page("kk")).toContain(COPY.kk.errors.load);
});

it("C1: после отказа принять загрузку примера и успешного восстановления ошибка устаревает", async () => {
  const { restoring, engine, page } = setup();
  const t = await restoring();
  t.postMessage = refuse;
  engine.startSample("ru", ["А"]);
  // Следующие запросы уже могут уйти, в том числе нежелательный автозапуск.
  t.postMessage = m => { t.sent.push(m); };
  expect(page("ru")).toContain(COPY.ru.errors.load);
  t.reply(ready);
  expect(engine.getState().isSampleReady).toBe(true);
  expect(page("ru").includes(COPY.ru.errors.load)).toBe(false);
  expect(t.sent).toHaveLength(1);
});

it("C1: отказ при незавершённой стёртой реплике не скрывает уже готовую модель", () => {
  const { engine, threads, page } = setup();
  engine.load("ru");
  const t = threads[0];
  t.reply(ready);
  engine.startSample("ru", ["А"]);
  engine.reset();
  expect(t.sent.at(-1)).toEqual({ type: "forget" });
  t.postMessage = refuse;
  engine.load("kk");
  t.reply({ type: "utterance", callId: 1, text: null, vector: [] });
  expect(t.terminate).not.toHaveBeenCalled();
  expect(page("kk")).toContain(COPY.kk.errors.load);
  expect(engine.getState().readyFor).toContain("ru");
  expect(page("ru").includes(COPY.ru.listen)).toBe(true);
});

it("C3: между загрузкой и автозапуском подписчик не может запустить второй пример", () => {
  const { engine, threads } = setup();
  engine.subscribe(() => {
    if (engine.getState().status === "ready") engine.startSample("ru", ["Б"]);
  });
  engine.startSample("ru", ["А"]);
  threads[0].reply(ready);
  expect(threads[0].sent).toEqual([{ type: "load", language: null }, line("А")]);
});

it("C3: автозапуск не открывает окно для подготовки микрофона, прерывающей пример", () => {
  const { engine, threads } = setup();
  engine.subscribe(() => {
    if (engine.getState().status === "ready") engine.load("ru");
  });
  engine.startSample("ru", ["А", "Б"]);
  const t = threads[0];
  t.reply(ready);
  if (t.sent[1].type === "load") t.reply(ready);
  expect.soft(engine.getState().status).toBe("listening");
  expect(t.sent.filter(m => m.type === "load")).toEqual([{ type: "load", language: null }]);
});

it("C4: отказ нового потока на повторе тоже сообщает о его потере перед failed", () => {
  vi.useFakeTimers();
  const events: string[] = [];
  const first = makeThread();
  const second = makeThread();
  const queue = [first, second];
  const retry = createRestartingWorker(() => queue.shift()!);
  retry.onmessage = ({ data }) => { events.push(data.type); };
  retry.postMessage({ type: "load", language: "ru" });
  first.reply(ready);
  first.postMessage = second.postMessage = refuse;
  retry.postMessage(line("А"));
  expect(first.terminate).toHaveBeenCalledOnce();
  expect(second.terminate).toHaveBeenCalledOnce();
  expect(events).toEqual(["ready", "lost", "lost", "failed"]);
});

it.each(CALL_LANGUAGES)("C5: ожидание обработки текста не объявляет распознавание речи — %s", language => {
  const { engine, threads, page } = setup();
  engine.startSample(language, ["А"]);
  threads[0].reply(ready);
  expect(engine.getState().pending).toBe(1);
  const speech = { ru: "Распознаю речь", en: "Recognizing speech", kk: "Сөз танылып жатыр" };
  expect(page(language).includes(speech[language])).toBe(false);
});

it("зависшее восстановление не теряет явный запрос примера и не запускает его дважды", async () => {
  const { restoring, engine, threads } = setup();
  const t = await restoring();
  engine.startSample("ru", ["А", "Б"]);
  vi.advanceTimersByTime(LOAD_SILENCE_MS);
  expect(t.terminate).toHaveBeenCalledOnce();
  t.reply(ready);
  expect(engine.getState().status).toBe("loading");
  threads[2].reply(ready);
  vi.advanceTimersByTime(SAMPLE_LINE_MS);
  expect(threads[2].sent).toEqual([{ type: "load", language: null }, line("А", 3), line("Б", 3)]);
  expect(statusFor(engine.getState(), "ru")).toBe("listening");
  expect(engine.getState().readyFor).toEqual([]);
});

it("restored во время явной загрузки не снимает экран загрузки и не теряет вторую модель", async () => {
  const { restoring, engine, page } = setup();
  const t = await restoring();
  engine.load("kk");
  t.reply(ready);
  expect(engine.getState()).toMatchObject({ status: "loading", loadedFor: "kk", progress: 0 });
  expect(page("ru")).not.toContain(COPY.ru.listen);
  t.reply(ready);
  for (const language of CALL_LANGUAGES) expect(page(language)).toContain(COPY[language].listen);
});
