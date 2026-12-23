import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { createCallEngine, type EngineParts } from "@/lib/call/engine";
import type { CallLanguage, WorkerRequest, WorkerResponse } from "@/lib/call/messages";
import { openMicrophone } from "@/lib/call/microphone";
import { createRestartingWorker, type WorkerThread } from "@/lib/call/restarting-worker";
import { createSegmenter } from "@/lib/call/segmenter";
import { viewCall } from "@/lib/call/session";
import { assessCall } from "@/lib/stages/assess";
import weights from "@/lib/stages/weights.json";
import { CallScreen } from "@/ui/CallScreen";

// Детерминированные векторы для проверки пути до экрана, без загрузки моделей.
const sum = weights.stages.intimidation.weights.map((w, i) => w + weights.stages.demand_code.weights[i]);
const norm = Math.hypot(...sum);
const stop = sum.map(w => w / norm);
const calm = sum.map(() => 0.01);
const speech = (length: number) => Float32Array.from({ length }, (_, i) => 0.1 * Math.sin(i * 0.2));

function makeThread() {
  const sent: WorkerRequest[] = [];
  const thread = Object.assign(new EventTarget(), {
    sent,
    postMessage: (request: WorkerRequest) => void sent.push(request),
    terminate: vi.fn(),
    onmessage: null as WorkerThread["onmessage"],
    onerror: null as WorkerThread["onerror"],
    onmessageerror: null as ((event: MessageEvent) => void) | null,
    reply: (data: WorkerResponse) => thread.onmessage?.({ data } as MessageEvent<WorkerResponse>),
    crash: () => thread.onerror?.(new Event("error") as ErrorEvent),
  });
  return thread;
}

function setup(open?: EngineParts["openMicrophone"]) {
  const threads: ReturnType<typeof makeThread>[] = [];
  const worker = createRestartingWorker(() => {
    const thread = makeThread();
    threads.push(thread);
    return thread;
  });
  let feed: (samples: Float32Array) => void = () => {};
  const engine = createCallEngine({
    model: weights, worker,
    openMicrophone: open ?? (async (onAudio) => { feed = onAudio; return () => {}; }),
  });
  engine.load("en");
  threads[0].reply({ type: "ready" });
  const html = (language: CallLanguage) => renderToStaticMarkup(
    createElement(CallScreen, { engine, language, state: engine.getState(), onLanguageChange: vi.fn() }),
  );
  return { threads, engine, html, speak: (n = 4800) => feed(speech(n)) };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(["constructor", "postMessage"])("C9: синхронный отказ %s допускает повтор загрузки", (where) => {
  const thread = makeThread();
  const fail = () => { throw new DOMException("Blocked", "SecurityError"); };
  if (where === "postMessage") thread.postMessage = fail;
  const engine = createCallEngine({
    model: weights, openMicrophone: vi.fn(),
    worker: createRestartingWorker(where === "constructor" ? fail : () => thread),
  });
  expect.soft(() => engine.load("en")).not.toThrow();
  expect(engine.getState()).toMatchObject({ status: "idle", error: "load" });
});

it("C10: авария без ответа не теряет единственную реплику с поздним Стоп", async () => {
  const { engine, threads, speak } = setup();
  await engine.startMicrophone("kk");
  speak();
  engine.stop();
  const last = threads[0].sent.find(r => r.type === "audio")!;
  expect(last.language).toBe("kk");
  threads[0].crash();
  // Вариант с предварительной загрузкой и вариант с немедленной пересылкой.
  if (threads[1]?.sent[0]?.type === "load") threads[1].reply({ type: "ready" });
  const retried = threads[1]?.sent.filter(r => r.type === "audio") ?? [];
  expect.soft(retried.map(r => r.callId)).toEqual([last.callId]);
  for (const r of retried) threads[1].reply({ type: "utterance", callId: r.callId, text: "Код", vector: stop });
  threads[0].reply({ type: "utterance", callId: last.callId, text: "Поздно", vector: calm });
  expect(engine.getState()).toMatchObject({ status: "finished", pending: 0, view: { stoppedAt: 0, lines: ["Код"] } });
});

it("постоянная авария без новых запросов заканчивается за ограниченное число попыток", async () => {
  const { engine, threads, speak } = setup();
  await engine.startMicrophone("ru");
  speak();
  engine.stop();
  for (let i = 0; i < 10 && threads[i]; i++) threads[i].crash();
  expect(threads.length).toBeLessThan(10);
  expect(engine.getState()).toMatchObject({ status: "finished", pending: 0, error: "recognition" });
});

it("C11: после reset авария не отправляет старый звук в новый поток", async () => {
  const { engine, threads, speak } = setup();
  await engine.startMicrophone("ru");
  speak(16_000 * 12);
  engine.stop();
  expect(threads[0].sent.filter(r => r.type === "audio")).toHaveLength(2);
  engine.reset();
  threads[0].crash();
  const replay = threads.slice(1).flatMap(t => t.sent).filter(r => r.type === "audio");
  expect(replay.map(r => r.callId)).toEqual([]);
});

it("C11: reset во время речи не передаёт ещё не отправленный звук на распознавание", async () => {
  const { engine, threads, speak } = setup();
  await engine.startMicrophone("ru");
  speak();
  expect(threads[0].sent.map(r => r.type)).toEqual(["load"]);
  engine.reset();
  expect(threads[0].sent.map(r => r.type)).not.toContain("audio");
});

it("C12: если поток завис при загрузке, можно повторить попытку", () => {
  vi.useFakeTimers();
  const engine = createCallEngine({
    model: weights, worker: createRestartingWorker(makeThread), openMicrophone: vi.fn(),
  });
  engine.load("en");
  vi.advanceTimersByTime(60 * 60 * 1000);
  engine.reset();
  expect(engine.getState().status).toBe("idle");
});

it("C12: messageerror не оставляет вечное ожидание последней реплики", async () => {
  vi.useFakeTimers();
  const { engine, threads, speak } = setup();
  await engine.startMicrophone("en");
  speak();
  engine.stop();
  for (let i = 0; i < 10 && threads[i]; i++) {
    const event = new MessageEvent("messageerror");
    threads[i].dispatchEvent(event);
    threads[i].onmessageerror?.(event);
  }
  vi.advanceTimersByTime(60 * 60 * 1000);
  expect(engine.getState()).toMatchObject({ status: "finished", pending: 0, error: "recognition" });
});

it.each(["processorerror", "ended"])("C13: %s не оставляет активный захват без звука", async (event) => {
  const close = vi.fn(async () => {});
  const track = Object.assign(new EventTarget(), { stop: vi.fn(), onended: null as (() => void) | null });
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => stream } });
  vi.stubGlobal("AudioContext", class {
    close = close;
    audioWorklet = { addModule: async () => {} };
    createMediaStreamSource() { return { connect: vi.fn() }; }
  });
  const node = Object.assign(new EventTarget(), { port: {}, onprocessorerror: null as (() => void) | null });
  vi.stubGlobal("AudioWorkletNode", class { constructor() { return node; } });
  const { engine } = setup(openMicrophone);
  await engine.startMicrophone("en");
  expect(engine.getState().status).toBe("listening");
  if (event === "ended") {
    track.dispatchEvent(new Event(event));
    track.onended?.();
  } else {
    node.dispatchEvent(new Event(event));
    node.onprocessorerror?.();
    expect.soft(track.stop).toHaveBeenCalledOnce();
  }
  expect.soft(close).toHaveBeenCalledOnce();
  expect(engine.getState().status).not.toBe("listening");
});

it("C14: последние 180 мс непрерывной речи после разреза не являются отдельным щелчком", () => {
  const s = createSegmenter();
  const audio = speech(333 * 480 + 2880);
  const parts = [...s.push(audio), ...s.flush()];
  expect(parts.reduce((n, p) => n + p.length, 0)).toBeGreaterThanOrEqual(audio.length);
});

it.each([
  ["C15", "kk", "Код онды теріңіз", "онды"],
  ["C15", "kk", "Оннан кейін 48", "Оннан"],
  ["C16", "ru", "Код\u200bчетыре\u200bвосемь\u200bдва\u200bодин", "четыре"],
  ["C16", "en", "Code fo\u3164ur ei\u3164ght two one", "fo\u3164ur"],
] as const)("%s: число скрыто во всей разметке — %s %s", (_, language, text, visible) => {
  const { threads, engine, html } = setup();
  engine.startSample(language, [text]);
  engine.stop();
  threads[0].reply({ type: "utterance", callId: 1, text, vector: stop });
  const markup = html(language);
  expect(markup).toContain('role="alertdialog"');
  expect(markup.match(/<(?:mark|blockquote)>[^<]*/g)?.filter(s => s.includes(visible))).toEqual([]);
  expect(markup).not.toContain(visible);
});

it("C17: пока обрабатывается последняя фраза, повторный клик по Завершить не стирает её", () => {
  const { engine, html, threads } = setup();
  engine.startSample("ru", ["Завершающая фраза"]);
  engine.stop();
  expect(engine.getState()).toMatchObject({ status: "finished", pending: 1 });
  const enabled = html("ru").match(/<button(?![^>]*disabled)[^>]*>.*?<\/button>/gs) ?? [];
  // Действие той же кнопки в Conversation после перехода в finished.
  if (enabled.some(b => b.includes("Новый звонок"))) engine.reset();
  threads[0].reply({ type: "utterance", callId: 1, text: "Завершающая фраза", vector: stop });
  expect(html("ru").includes('role="alertdialog"')).toBe(true);
});

it("C18: удвоение длины разговора с поздним Стоп не учетверяет число вычислений", () => {
  function cost(n: number) {
    let reads = 0;
    const head = { ...weights.stages.contact, get bias() { reads++; return weights.stages.contact.bias; } };
    const model = { ...weights, stages: { ...weights.stages, contact: head } };
    const utterances = Array.from({ length: n }, (_, i) => ({ text: "Hi", vector: i === n - 1 ? stop : calm }));
    expect(viewCall(model, { language: "en", utterances }).stoppedAt).toBe(n - 1);
    return reads;
  }
  expect(cost(80)).toBeLessThanOrEqual(3 * cost(40));
});

it("C19: смена высоты и громкости без пауз не превращает конец монолога в тишину", () => {
  const s = createSegmenter();
  const parts: Float32Array[] = [];
  for (let i = 0; i < 2000; i++) {
    const level = 0.12 + 0.03 * Math.sin(i * 0.4);
    const hz = 200 + 100 * (i % 3);
    parts.push(...s.push(Float32Array.from({ length: 480 }, (_, j) =>
      level * Math.sin(2 * Math.PI * hz * j / 16_000))));
  }
  parts.push(...s.flush());
  expect(parts.reduce((n, p) => n + p.length, 0) / 16_000).toBeGreaterThan(59);
});

it("смена языка экрана после завершения сохраняет маску и один диалог", () => {
  const { engine, html, threads } = setup();
  engine.startSample("kk", ["Код он 48"]);
  engine.stop();
  threads[0].reply({ type: "utterance", callId: 1, text: "Код он 48", vector: stop });
  for (const lang of ["en", "ru", "kk"] as const) {
    const markup = html(lang);
    expect(markup.match(/role="alertdialog"/g)).toHaveLength(1);
    expect(markup).toContain("<blockquote>Код •••</blockquote>");
    expect(markup).toContain("<mark>Код •••</mark>");
  }
});

it("при позднем ответе после смены языка используется порог исходного звонка", () => {
  // Берём промежуточный вектор, на котором решения по двум порогам различаются.
  const vector = Array.from({ length: 101 }, (_, i) => stop.map((x, j) => calm[j] + (x - calm[j]) * i / 100))
    .find(v => assessCall(weights, [v], "ru").level === "stop" && assessCall(weights, [v], "kk").level !== "stop");
  expect(vector).toBeDefined();
  const { engine, html, threads } = setup();
  engine.startSample("kk", ["Код он 48"]);
  engine.stop();
  expect(html("ru")).toContain("Звонок окончен");
  threads[0].reply({ type: "utterance", callId: 1, text: "Код он 48", vector: vector! });
  expect(html("ru")).toContain("Код •••");
  expect(html("ru")).not.toContain('role="alertdialog"');
});
