import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { createCallEngine, SAMPLE_LINE_MS, type EngineParts } from "@/lib/call/engine";
import type { WorkerRequest, WorkerResponse } from "@/lib/call/messages";
import { openMicrophone } from "@/lib/call/microphone";
import { createRestartingWorker, type WorkerThread } from "@/lib/call/restarting-worker";
import { createSegmenter } from "@/lib/call/segmenter";
import type { StageModel } from "@/lib/stages/model";
import { CallScreen } from "@/ui/CallScreen";

// Единственная координата задаёт логит давления. Вероятность требования денег равна 0,9: для кода есть отдельное правило.
const off = { weights: [0], bias: -100 };
const model: StageModel = {
  stages: {
    contact: off, isolation: off, demand_access: off, demand_code: off,
    intimidation: { weights: [1], bias: 0 },
    demand_money: { weights: [0], bias: Math.log(9) },
  },
  upcomingDemand: { demand_access: off, demand_money: off, demand_code: off },
  transitions: { "*": { intimidation: 0.2, isolation: 0.2, demand: 0.6 } },
};

function setup(open: EngineParts["openMicrophone"] = async () => () => {}) {
  const worker = Object.assign(new EventTarget(), {
    postMessage: vi.fn(), onmessage: null, onerror: null,
  }) as EventTarget & EngineParts["worker"] & { onerror: ((e: Event) => void) | null };
  const engine = createCallEngine({ worker, model, openMicrophone: open });
  const reply = (data: WorkerResponse) => worker.onmessage?.({ data } as MessageEvent<WorkerResponse>);
  const line = (vector: number[], text = "Алло", callId = 1) =>
    reply({ type: "utterance", callId, text, vector });
  engine.load("en");
  return { engine, worker, ready: () => reply({ type: "ready" }), line };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.doUnmock("@huggingface/transformers");
  vi.resetModules();
});

function capture() {
  const stop = vi.fn();
  const close = vi.fn(async () => {});
  const addModule = vi.fn(async () => {});
  const stream = { getTracks: () => [{ stop }] };
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => stream } });
  vi.stubGlobal("AudioContext", class {
    close = close;
    audioWorklet = { addModule };
    createMediaStreamSource() { return { connect: vi.fn() }; }
  });
  vi.stubGlobal("AudioWorkletNode", class { port = {}; });
  return { stop, close, addModule };
}

it("C1: при отказе AudioContext уже выданный поток закрывается", async () => {
  const { stop } = capture();
  vi.stubGlobal("AudioContext", class { constructor() { throw Error("context"); } });
  await expect(openMicrophone(vi.fn())).rejects.toThrow("context");
  expect(stop).toHaveBeenCalledOnce();
});

it("C1: при ошибке создания URL освобождаются и поток, и контекст", async () => {
  const { stop, close } = capture();
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => { throw Error("url"); });
  await expect(openMicrophone(vi.fn())).rejects.toThrow("url");
  expect([stop.mock.calls.length, close.mock.calls.length]).toEqual([1, 1]);
});

it("C2: остановка освобождает поток до завершения addModule", async () => {
  const { stop, close, addModule } = capture();
  const gate = Promise.withResolvers<void>();
  addModule.mockReturnValue(gate.promise);
  const { engine, ready } = setup(openMicrophone);
  ready();
  const opening = engine.startMicrophone("ru");
  await vi.waitFor(() => expect(addModule).toHaveBeenCalledOnce());
  engine.stop();
  const atStop = [stop.mock.calls.length, close.mock.calls.length];
  gate.resolve();
  await opening;
  expect(engine.getState().status).toBe("finished");
  expect(atStop).toEqual([1, 1]);
});

it("C3: запоздалый отказ в доступе после stop не возвращает экран подготовки", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { engine, ready } = setup(async () => { throw Error("denied"); });
  ready();
  const opening = engine.startMicrophone("kk");
  engine.stop();
  await opening;
  expect(engine.getState()).toMatchObject({ status: "finished", error: null });
});

it("C4: после вектора неверного размера следующая реплика всё ещё вызывает Стоп", () => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { engine, ready, line } = setup();
  ready();
  engine.startSample("ru", ["Сбой", "Код"]);
  line([], "Сбой");
  expect(engine.getState().error).toBe("recognition");
  vi.advanceTimersByTime(SAMPLE_LINE_MS);
  engine.stop();
  line([5], "Код");
  expect(engine.getState()).toMatchObject({
    status: "finished", pending: 0, error: null,
    view: { stoppedAt: 0, lines: ["Код"], assessment: { level: "stop" } },
  });
});

it("C5: ошибка запуска модуля Worker не оставляет бесконечную загрузку", () => {
  // Падение потока ловит обёртка, через которую движок работает в приложении
  const thread: WorkerThread = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null };
  const engine = createCallEngine({ model, worker: createRestartingWorker(() => thread), openMicrophone: vi.fn() });
  engine.load("en");
  thread.onerror?.(new Event("error") as ErrorEvent);
  expect(engine.getState()).toMatchObject({ status: "idle", error: "load" });
});

it.each([
  ["kk", "Код он 48", "он"],
  ["kk", "Код 48 он", "он"],
  ["ru", "К двумстам тысячам", "двумстам"],
  ["ru", "Код че\u200bтыре вос\u200bемь дв\u200bа од\u200bин", "че\u200bтыре"],
] as const)("C6: числительное скрыто в расшифровке и в диалоге — %s %s", (language, text, visible) => {
  const { engine, ready, line } = setup();
  ready();
  engine.startSample(language, [text]);
  engine.stop();
  line([5], text);
  const html = renderToStaticMarkup(createElement(CallScreen, { engine, language, state: engine.getState() }));
  for (const tag of ["mark", "blockquote"]) {
    const content = html.split("<" + tag + ">")[1]?.split("</" + tag + ">")[0];
    expect(content).toBeDefined();
    expect.soft(content).not.toContain(visible);
  }
});

it.each([3200, 16000])("C7: flush не теряет хвост речи длиной %i отсчётов", (size) => {
  const segmenter = createSegmenter();
  const audio = new Float32Array(size).fill(0.1);
  for (let i = 0; i < size; i += 128) segmenter.push(audio.subarray(i, i + 128));
  expect(segmenter.flush().map((segment) => segment.length)).toEqual([size]);
});

it.each(["ru", "kk", "en"] as const)("поздний ответ, порог и разметка предупреждения — %s", (language) => {
  vi.useFakeTimers();
  const { engine, ready, line } = setup();
  ready();
  engine.startSample(language, ["A", "B", "C"]);
  vi.advanceTimersByTime(2 * SAMPLE_LINE_MS);
  engine.stop();
  line([-Math.log(3)], "A 6843"); // 0,9 + 0,25
  const kk = language === "kk";
  expect(engine.getState().view.assessment.level).toBe(kk ? "warning" : "stop");
  line([5], "B 6843");
  line([-5], "C");
  const state = engine.getState();
  expect(state).toMatchObject({ status: "finished", pending: 0, view: { stoppedAt: kk ? 1 : 0 } });
  const html = renderToStaticMarkup(createElement(CallScreen, { engine, language, state }));
  expect(html).not.toContain("6843");
  expect(html.match(/role="alertdialog"/g)).toHaveLength(1);
  expect(html).toContain("aria-live=\"assertive\"");
  expect(html.match(/role="checkbox"/g)).toHaveLength(4);
  expect(html.match(/aria-checked="true"/g)).toHaveLength(2);
  expect(html).toContain(kk ? "<blockquote>B •••</blockquote>" : "<blockquote>A •••</blockquote>");
});

it("reset, новый звонок и ответ по старому звонку не снимают Стоп", () => {
  const { engine, ready, line } = setup();
  ready();
  engine.startSample("ru", ["A"]);
  engine.reset();
  engine.startSample("kk", ["B"]);
  engine.stop();
  line([5], "B", 3);
  line([-5], "A", 1);
  expect(engine.getState().view).toMatchObject({ lines: ["B"], assessment: { level: "stop" } });
});

async function workerFixture() {
  const responses: WorkerResponse[] = [];
  const scope = {
    postMessage: (msg: WorkerResponse) => responses.push(msg),
    onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
  };
  vi.stubGlobal("self", scope);
  vi.stubGlobal("navigator", { gpu: { requestAdapter: async () => ({}) } });
  const extract = vi.fn<(text: string) => Promise<{ data: number[] }>>(async () => ({ data: [1] }));
  const recognize = vi.fn(async () => ({ text: "Код 6843" }));
  const pipeline = vi.fn(async (task: string) => task === "feature-extraction" ? extract : recognize);
  const { env, LogLevel } = await import("@huggingface/transformers");
  const settings = { logLevel: env.logLevel };
  vi.doMock("@huggingface/transformers", () => ({ env: settings, LogLevel, pipeline }));
  await import("@/lib/call/worker");
  const send = (data: WorkerRequest) => scope.onmessage!({ data } as MessageEvent<WorkerRequest>);
  const wait = (n: number) => vi.waitFor(() => expect(responses).toHaveLength(n));
  return { send, wait, responses, pipeline, recognize, extract, settings, LogLevel };
}

it("C8: при ошибке модели в консоль не попадают ни исключение с текстом, ни тензоры", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { send, wait, extract, settings, LogLevel, responses } = await workerFixture();
  extract.mockImplementationOnce(async (text) => { throw Error(text); });
  send({ type: "load", language: "en" });
  send({ type: "audio", callId: 1, samples: new Float32Array(4800), language: "ru" });
  await wait(2);
  expect(responses[1]).toEqual({ type: "failed", callId: 1, reason: "recognition" });
  expect.soft(log.mock.calls.flat().map(String).join(" ")).not.toContain("6843");
  // Transformers.js 4.3.2 печатает input_ids и input_features при сбое session.run.
  expect(settings.logLevel).toBe(LogLevel.NONE);
});

it("повтор после сбоя получения модели, очередь и язык Whisper", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { send, wait, responses, pipeline, recognize } = await workerFixture();
  pipeline.mockRejectedValueOnce(Error("download"));
  send({ type: "load", language: "en" });
  await wait(1);
  send({ type: "load", language: "en" });
  send({ type: "audio", callId: 2, samples: new Float32Array(4800), language: "ru" });
  send({ type: "text", callId: 2, language: "ru", text: "Алло" });
  await wait(4);
  expect(responses).toMatchObject([
    { type: "failed", reason: "load", callId: null },
    { type: "ready" },
    { type: "utterance", text: "Код 6843" },
    { type: "utterance", text: "Алло" },
  ]);
  expect(recognize).toHaveBeenLastCalledWith(expect.any(Float32Array), expect.objectContaining({ language: "russian" }));
});
