import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { wordErrors, errorRate } from "@/lib/asr/metrics";
import { COPY } from "@/lib/call/copy";
import { createCallEngine, SAMPLE_LINE_MS, statusFor } from "@/lib/call/engine";
import type { CallLanguage, WorkerRequest, WorkerResponse } from "@/lib/call/messages";
import { createRestartingWorker, LOAD_SILENCE_MS, type WorkerThread } from "@/lib/call/restarting-worker";
import { createSegmenter, SAMPLE_RATE } from "@/lib/call/segmenter";
import { viewCall } from "@/lib/call/session";
import { assessCall } from "@/lib/stages/assess";
import { assignFolds, FOLDS } from "@/lib/stages/folds";
import { groupByCall } from "@/lib/stages/model";
import type { LabelledSegment } from "@/lib/stages/types";
import weights from "@/lib/stages/weights.json";
import { hideNumbers } from "@/lib/transcript/hide-numbers";
import { CallScreen } from "@/ui/CallScreen";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.doUnmock("@huggingface/transformers");
  vi.doUnmock("@/lib/call/gigaam");
  vi.doUnmock("onnxruntime-web/webgpu");
  vi.resetModules();
});

// Синтетические признаки с нужными решениями, без сети и без настоящей модели речи.
const sum = weights.stages.intimidation.weights.map((x, i) => x + weights.stages.demand_code.weights[i]);
const norm = Math.hypot(...sum);
const stop = sum.map(x => x / norm);
const calm = sum.map(() => 0.01);

function makeThread() {
  const sent: WorkerRequest[] = [];
  const thread = {
    sent,
    postMessage: (r: WorkerRequest) => { sent.push(r); },
    onmessage: null as WorkerThread["onmessage"],
    onerror: null as WorkerThread["onerror"],
    terminate: vi.fn(),
    reply: (data: WorkerResponse) => thread.onmessage?.({ data } as MessageEvent<WorkerResponse>),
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
  const engine = createCallEngine({ worker, model: weights, openMicrophone: vi.fn() });
  const html = (language: CallLanguage) => renderToStaticMarkup(createElement(CallScreen, {
    state: engine.getState(), language, engine, onLanguageChange: vi.fn(),
  }));
  return { threads, engine, html };
}

it.each([
  "Код екіліктерді үштіктерді төрттіктерді",
  "Код екеуден үшеуден төртеуден",
  "Код ондықтар бірліктер",
])("C20: формы чисел в расшифровке и в предупреждении — %s", text => {
  const { engine, threads, html } = setup();
  engine.load("kk");
  threads[0].reply({ type: "ready" });
  engine.startSample("kk", [text]);
  engine.stop();
  threads[0].reply({ type: "utterance", text, callId: 1, vector: stop });
  expect(html("kk").match(/<(?:mark|blockquote)>[^<]+/g)).toEqual(["<blockquote>Код •••", "<mark>Код •••"]);
});

it("C21: невидимый знак внутри обычного слова не превращает начало в число", () => {
  const text = "он\u200bлайн он\u200bсыз үш\u200bін төрт\u200bінші";
  expect(hideNumbers(text, "kk")).toBe(text);
});

it("контроль: обычные слова и порядковые остаются видимы", () => {
  const text = "Оны оның ондай онсыз онлайн үшін отыр үшінші первый";
  expect(hideNumbers(text, "kk")).toBe(text);
});

// Без WebGPU поток цел, после сбоя самой загрузки он заменяется новым: проверяются оба случая
it.each(["no-webgpu", "load"] as const)("C22: после гибели потока можно заново подготовить и первую модель — %s", (reason) => {
  const { engine, threads } = setup();
  engine.load("kk");
  threads[0].reply({ type: "ready" });
  engine.load("ru");
  threads[0].reply({ type: "failed", callId: null, reason });
  // Допустимо и сохранить уже загруженную модель в живом потоке.
  if (!threads[0].terminate.mock.calls.length) {
    expect(statusFor(engine.getState(), "kk")).toBe("ready");
    return;
  }
  expect.soft(statusFor(engine.getState(), "kk")).toBe("idle");
  engine.load("kk");
  expect(threads[1]?.sent).toEqual([{ type: "load", language: "kk" }]);
});

it("C23: при переходе на казахский ошибка WebGPU от Whisper неприменима", () => {
  const { engine, threads, html } = setup();
  engine.load("ru");
  threads[0].reply({ type: "failed", callId: null, reason: "no-webgpu" });
  expect(html("ru")).toContain(COPY.ru.errors["no-webgpu"]);
  expect(html("kk").includes(COPY.kk.errors["no-webgpu"])).toBe(false);
});

it("C23: смена языка во время подготовки Whisper не меняет её объём на объём GigaAM", () => {
  const { engine, threads, html } = setup();
  engine.load("ru");
  threads[0].reply({ type: "progress", loaded: 0.5 });
  expect(html("kk").includes(COPY.kk.downloadNote)).toBe(false);
});

it("смена языка до ready не меняет язык запроса в полёте", () => {
  const { engine, threads, html } = setup();
  engine.load("en");
  engine.load("kk");
  expect(threads[0].sent).toEqual([{ type: "load", language: "en" }]);
  threads[0].reply({ type: "ready" });
  expect(html("kk")).toContain(COPY.kk.loadModels);
  expect(html("ru")).toContain(COPY.ru.listen);
});

it("C24: после разреза одна тихая рамка не должна обрывать конец слова", () => {
  const s = createSegmenter();
  const voice = (frames: number) => new Float32Array(480 * frames).fill(0.1);
  const parts = [...s.push(voice(333)), ...s.push(new Float32Array(480)), ...s.push(voice(6)), ...s.flush()];
  expect(parts.map(p => p.length)).toEqual([333 * 480, 7 * 480]);
});

it("C25: тихий монолог с изменением частоты и громкости слышен и через минуту", () => {
  const s = createSegmenter();
  const second = Float32Array.from({ length: SAMPLE_RATE }, (_, i) => {
    const frame = Math.floor(i / 480);
    const amplitude = 0.014 + 0.0005 * Math.sin(frame);
    return amplitude * Math.sin(2 * Math.PI * (200 + 100 * (frame % 3)) * i / SAMPLE_RATE);
  });
  const parts = Array.from({ length: 60 }, () => s.push(second)).flat().concat(s.flush());
  expect(parts.reduce((total, p) => total + p.length, 0) / SAMPLE_RATE).toBeGreaterThan(59);
});

it.each(["нет API", "ошибка match", "ошибка чтения"] as const)("C26: загрузка без кеша — %s", async mode => {
  const { loadGigaam } = await import("@/lib/call/gigaam");
  const match = async () => {
    if (mode === "ошибка match") throw Error("cache");
    return { arrayBuffer: async () => { throw Error("read"); } };
  };
  vi.stubGlobal("caches", mode === "нет API" ? undefined : { open: async () => ({ match }) });
  // Останавливаем проверку при обращении к подменённой сети, файл модели не нужен.
  const fetch = vi.fn().mockRejectedValue(Error("mock fetch"));
  vi.stubGlobal("fetch", fetch);
  await expect(loadGigaam(vi.fn())).rejects.toThrow("mock fetch");
  expect(fetch).toHaveBeenCalledOnce();
});

it("при обрыве GigaAM частичный файл не кешируется, следующая попытка снова скачивает", async () => {
  const { loadGigaam } = await import("@/lib/call/gigaam");
  const put = vi.fn();
  vi.stubGlobal("caches", { open: async () => ({ match: async () => undefined, put }) });
  const fetch = vi.fn(async () => new Response(new Uint8Array(32)));
  vi.stubGlobal("fetch", fetch);
  const progress = vi.fn();
  for (let i = 0; i < 2; i++) await expect(loadGigaam(progress)).rejects.toThrow("не полностью");
  expect(fetch.mock.calls).toEqual(Array(2).fill([
    "https://huggingface.co/istupakov/gigaam-multilingual-ctc-onnx/resolve/4c720637e4ea0ac45869423c1e361bff34bda6b7/multilingual_ctc.int8.onnx",
  ]));
  expect(progress.mock.calls).toEqual([[32], [32]]);
  expect(put).not.toHaveBeenCalled();
});

it("C27: если ONNX отверг кешированный файл правильной длины, повтор не зациклен на том же файле", async () => {
  const create = vi.fn().mockRejectedValue(Error("invalid protobuf"));
  vi.doMock("onnxruntime-web/webgpu", () => ({ InferenceSession: { create } }));
  const { loadGigaam, GIGAAM_BYTES } = await import("@/lib/call/gigaam");
  const corrupt = { arrayBuffer: async () => new ArrayBuffer(GIGAAM_BYTES) };
  let saved: typeof corrupt | undefined = corrupt;
  const cache = { match: async () => saved, delete: async () => { saved = undefined; return true; } };
  vi.stubGlobal("caches", { open: async () => cache });
  const fetch = vi.fn().mockRejectedValue(Error("mock fetch"));
  vi.stubGlobal("fetch", fetch);
  for (let i = 0; i < 2; i++) await expect(loadGigaam(vi.fn())).rejects.toThrow();
  expect(create).toHaveBeenCalled();
  expect(fetch).toHaveBeenCalled();
});

async function workerFixture() {
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(Error("unexpected fetch")));
  const replies: WorkerResponse[] = [];
  const scope = {
    postMessage: (r: WorkerResponse) => { replies.push(r); },
    onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
  };
  vi.stubGlobal("self", scope);
  const embed = vi.fn(async () => ({ data: [1] }));
  const pipeline = vi.fn(async () => embed);
  const recognize = vi.fn(async () => "Код төрт");
  const loadGigaam = vi.fn<(progress: (bytes: number) => void) => Promise<typeof recognize>>(async () => recognize);
  vi.doMock("@huggingface/transformers", () => ({ pipeline, env: {}, LogLevel: { NONE: 0 } }));
  vi.doMock("@/lib/call/gigaam", () => ({ loadGigaam, GIGAAM_BYTES: 224_762_204 }));
  await import("@/lib/call/worker");
  const send = (data: WorkerRequest) => scope.onmessage!({ data } as MessageEvent<WorkerRequest>);
  const audio = { type: "audio", language: "kk", samples: new Float32Array(8000), callId: 1 } as const;
  return { send, replies, recognize, loadGigaam, pipeline, embed, audio };
}

it("казахская очередь без WebGPU, отмена до начала работы, повторное использование модели", async () => {
  const { send, replies, recognize, loadGigaam, pipeline, audio } = await workerFixture();
  send({ type: "load", language: "kk" });
  send(audio);
  send({ type: "forget" });
  send({ ...audio, callId: 2 });
  send({ type: "text", language: "kk", callId: 2, text: "Алло" });
  await vi.waitFor(() => expect(replies).toHaveLength(4));
  expect(replies).toMatchObject([
    { type: "ready" }, { callId: 1, text: null }, { callId: 2, text: "Код төрт" }, { callId: 2, text: "Алло" },
  ]);
  expect(loadGigaam).toHaveBeenCalledOnce();
  expect(recognize).toHaveBeenCalledOnce();
  expect(pipeline).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
});

it("C28: forget во время восстановления моделей отменяет ещё не начатое распознавание", async () => {
  const { send, replies, recognize, loadGigaam, audio } = await workerFixture();
  const gate = Promise.withResolvers<typeof recognize>();
  loadGigaam.mockReturnValueOnce(gate.promise);
  send(audio);
  await vi.waitFor(() => expect(loadGigaam).toHaveBeenCalledOnce());
  send({ type: "forget" });
  gate.resolve(recognize);
  await vi.waitFor(() => expect(replies).toHaveLength(1));
  expect(replies[0]).toMatchObject({ callId: 1, text: null });
  expect(recognize).not.toHaveBeenCalled();
});

it("C28: forget во время вычисления вектора не возвращает стёртый текст из потока", async () => {
  const { send, replies, embed, audio } = await workerFixture();
  const gate = Promise.withResolvers<{ data: number[] }>();
  embed.mockReturnValueOnce(gate.promise);
  send(audio);
  await vi.waitFor(() => expect(embed).toHaveBeenCalledOnce());
  send({ type: "forget" });
  gate.resolve({ data: [1] });
  await vi.waitFor(() => expect(replies).toHaveLength(1));
  expect(replies[0]).toEqual({ type: "utterance", callId: 1, text: null, vector: [] });
});

it("C29: байты непрерывно поступают медленнее одного процента за таймаут", async () => {
  const { send, loadGigaam, recognize } = await workerFixture();
  vi.useFakeTimers();
  const gate = Promise.withResolvers<typeof recognize>();
  loadGigaam.mockReturnValueOnce(gate.promise);
  const thread = makeThread();
  thread.postMessage = send;
  const worker = createRestartingWorker(() => thread);
  vi.spyOn(self, "postMessage").mockImplementation((r: WorkerResponse) => thread.reply(r));
  const received: WorkerResponse[] = [];
  worker.onmessage = ({ data }) => { received.push(data); };
  worker.postMessage({ type: "load", language: "kk" });
  await vi.advanceTimersByTimeAsync(0);
  const [progress] = loadGigaam.mock.calls[0];
  for (let i = 1; i <= 20; i++) {
    progress(100_000 * i);
    await vi.advanceTimersByTimeAsync(10_000);
  }
  gate.resolve(recognize);
  await vi.advanceTimersByTimeAsync(0);
  expect(received.at(-1)).toEqual({ type: "ready" });
  expect(thread.terminate).not.toHaveBeenCalled();
});

it("C9–C12: постоянный синхронный отказ при повторе завершает очередь ровно один раз", () => {
  vi.useFakeTimers();
  const first = makeThread();
  let attempts = 0;
  const worker = createRestartingWorker(() => {
    if (++attempts === 1) return first;
    throw Error("отказ");
  });
  const replies: WorkerResponse[] = [];
  worker.onmessage = ({ data }) => { replies.push(data); };
  for (let i = 0; i < 100; i++) worker.postMessage({ type: "text", callId: 1, language: "kk", text: String(i) });
  first.onerror?.(new Event("error") as ErrorEvent);
  vi.advanceTimersByTime(10 * LOAD_SILENCE_MS);
  expect(attempts).toBeLessThanOrEqual(301);
  // «lost» — не ответ на реплику, а весть о замене потока
  expect(replies.filter(({ type }) => type !== "lost")).toEqual(Array(100).fill({ type: "failed", callId: 1, reason: "recognition" }));
  expect(vi.getTimerCount()).toBe(0);
});

it("C30: синхронный отказ при отправке Б не лишает ответа уже принятую А со Стоп", () => {
  vi.useFakeTimers();
  const threads: ReturnType<typeof makeThread>[] = [];
  const worker = createRestartingWorker(() => {
    const thread = makeThread();
    const post = thread.postMessage;
    thread.postMessage = r => {
      if (r.type === "text" && r.text === "Б") throw new DOMException("clone", "DataCloneError");
      post(r);
    };
    threads.push(thread);
    return thread;
  });
  const engine = createCallEngine({ worker, model: weights, openMicrophone: vi.fn() });
  engine.load("ru");
  threads[0].reply({ type: "ready" });
  engine.startSample("ru", ["А", "Б"]);
  vi.advanceTimersByTime(2 * SAMPLE_LINE_MS);
  for (const t of threads.slice()) {
    if (t.sent.some(r => r.type === "text" && r.text === "А")) {
      t.reply({ type: "utterance", callId: 1, text: "А", vector: stop });
    }
  }
  vi.advanceTimersByTime(10 * LOAD_SILENCE_MS);
  expect(engine.getState()).toMatchObject({ pending: 0, view: { stoppedAt: 0, lines: ["А"] } });
});

it("C31: фоновая загрузка после сбоя не заполняет полосу другой модели", () => {
  const { engine, threads } = setup();
  engine.load("kk");
  threads[0].reply({ type: "ready" });
  engine.startSample("kk", ["Алло"]);
  engine.stop();
  threads[0].reply({ type: "failed", callId: 1, reason: "recognition" });
  engine.reset();
  engine.load("en");
  const active = threads.at(-1)!;
  if (active.sent[0].type === "load" && active.sent[0].language !== "en") {
    active.reply({ type: "progress", loaded: 1 });
    active.reply({ type: "ready" });
  }
  active.reply({ type: "progress", loaded: 0.1 });
  expect(engine.getState()).toMatchObject({ status: "loading", progress: 0.1 });
});

it("C32: длина невидимого промежутка не раскрывает код целиком", () => {
  const gap = "\u200b".repeat(48);
  const masked = hideNumbers("Код че" + gap + "тыре вос" + gap + "емь д" + gap + "ва од" + gap + "ин");
  expect(masked.replaceAll(gap, "")).toBe("Код •••");
});

it("C32: один невидимый знак в слитном восьмизначном коде", () => {
  const digits = "четыревосемь".repeat(4);
  expect(hideNumbers(digits)).toBe("•••");
  expect(hideNumbers(digits.slice(0, 3) + "\u200b" + digits.slice(3))).toBe("•••");
});

it.each(["ru", "kk", "en"] as const)("C18: двоичный поиск совпадает с линейным — %s", language => {
  for (let i = 0; i <= 12; i++) {
    const utterances = Array.from({ length: 12 }, (_, j) => ({ text: "Hi", vector: i === j ? stop : calm }));
    const levels = utterances.map((_, k) =>
      assessCall(weights, utterances.slice(0, k + 1).map(u => u.vector), language).level);
    const first = levels.indexOf("stop");
    expect(first).toBe(i === 12 ? -1 : i);
    expect(levels.slice(i).every(level => level === "stop")).toBe(true);
    expect(viewCall(weights, { language, utterances }).stoppedAt).toBe(first === -1 ? null : first);
  }
});

it("порядок реплик, разбиение и WER GigaAM по сохранённым расшифровкам", () => {
  const read = <T>(file: string): T[] =>
    readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
  const original = read<LabelledSegment>("data/stages.jsonl");
  const heard = read<{ callId: string; index: number; noise: string; text: string }>("data/stages-heard.jsonl");
  const families: string[][] = JSON.parse(readFileSync("data/scenario-families.json", "utf8"));
  const folds = assignFolds(groupByCall(original).map(([s]) => s.callId), families);
  const kk = original.filter(s => s.callId.startsWith("kk-"));
  const key = (s: { callId: string; index: number }) => s.callId + "/" + s.index;
  for (const [noise, wer] of [["moderate", 16], ["strong", 30]] as const) {
    const rows = heard.filter(s => s.noise === noise);
    expect(rows.map(key)).toEqual(kk.map(key));
    // Точность в docs/asr-check.md измерена на первых 489 репликах: те же записи слушал и Whisper
    const measured = rows.slice(0, 489);
    expect(Math.round(100 * errorRate(measured.map((s, i) => wordErrors(kk[i].text, s.text))))).toBe(wer);
    for (let fold = 0; fold < FOLDS; fold++) {
      const held = new Set(kk.filter(s => folds.get(s.callId) === fold).map(key));
      expect(held.size).toBeGreaterThan(0);
      expect(rows.filter(s => folds.get(s.callId) !== fold && held.has(key(s)))).toEqual([]);
    }
  }
});
