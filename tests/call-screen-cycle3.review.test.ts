import { Children, createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { COPY } from "@/lib/call/copy";
import { createCallEngine, SAMPLE_LINE_MS, statusFor } from "@/lib/call/engine";
import type { CallLanguage, WorkerRequest, WorkerResponse } from "@/lib/call/messages";
import { ANSWER_SILENCE_MS, LOAD_SILENCE_MS, createRestartingWorker, type WorkerThread } from "@/lib/call/restarting-worker";
import { SAMPLE_CALLS } from "@/lib/call/samples";
import { createSegmenter } from "@/lib/call/segmenter";
import { viewCall } from "@/lib/call/session";
import { assessCall } from "@/lib/stages/assess";
import weights from "@/lib/stages/weights.json";
import { hideNumbers } from "@/lib/transcript/hide-numbers";
import { CallScreen } from "@/ui/CallScreen";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.doUnmock("react");
  vi.doUnmock("onnxruntime-web/webgpu");
  vi.resetModules();
});

// Управляем решениями классификаторов, без распознавания и скачивания моделей.
const calm = weights.stages.intimidation.weights.map(() => 0.01);
const sum = weights.stages.intimidation.weights.map((x, i) => x + weights.stages.demand_code.weights[i]);
const norm = Math.hypot(...sum);
const stop = sum.map(x => x / norm);
const warning = weights.stages.intimidation.weights.map(x => x * 0.003);
const answer = (text: string, vector = stop): WorkerResponse => ({ type: "utterance", callId: 1, text, vector });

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

function setup(language: CallLanguage = "ru") {
  vi.useFakeTimers();
  const threads: ReturnType<typeof thread>[] = [];
  const worker = createRestartingWorker(() => {
    const t = thread();
    threads.push(t);
    return t;
  });
  const engine = createCallEngine({ worker, model: weights, openMicrophone: vi.fn() });
  engine.load(language);
  const first = threads[0];
  first.reply({ type: "ready" });
  const html = () => renderToStaticMarkup(createElement(CallScreen, { engine, state: engine.getState(), language }));
  return { engine, first, threads, html };
}

it.each([
  ["ru", "онлайн", "четыре восемь два один"],
  ["kk", "үшін", "төрт сегіз екі бір"],
] as const)("C33: невидимый разделитель после обычного слова не раскрывает код — %s", (language, prefix, code) => {
  const { engine, first, html } = setup(language);
  const text = prefix + "\u200b" + code.replaceAll(" ", "\u200b");
  engine.startSample(language, [text]);
  first.reply(answer(text));
  const markup = html().replaceAll("\u200b", "");
  expect.soft(markup.match(/<blockquote>[^<]+/g)).toEqual(["<blockquote>" + prefix + "•••"]);
  expect(markup.match(/<mark>[^<]+/g)).toEqual(["<mark>" + prefix + "•••"]);
});

it.each([
  ["ru", "Код заканчивается двумя ноликами", "Код заканчивается •••"],
  ["kk", "Код бірлерді нөлдерді", "Код •••"],
] as const)("C34: формы названий цифр — %s", (language, text, expected) => {
  expect(hideNumbers(text, language)).toBe(expected);
});

// Замечание C35 отклонено: «сто|лица» не отличить от «сто» и следующего слова, а лишнее скрыть безопаснее, чем показать код.
it("C35: число перед невидимым знаком скрывается, даже если это начало обычного слова", () => {
  expect(hideNumbers("Сто\u200bлица")).toBe("•••\u200bлица");
});

it("C36: пустые после нормализации части не дают квадратичного числа нормализаций", () => {
  // Считаем работу вместо сравнения времени на разных машинах.
  const spy = vi.spyOn(String.prototype, "normalize");
  function count(size: number) {
    spy.mockClear();
    hideNumbers("x" + "\u200b\u0301".repeat(size));
    return spy.mock.calls.length;
  }
  const small = count(64);
  const large = count(128);
  spy.mockRestore();
  expect(large).toBeLessThanOrEqual(3 * small + 10);
});

const reject = () => { throw new DOMException("postMessage", "InvalidStateError"); };

it("C37: сломанный поток без принятых запросов не лишает следующую реплику Стоп", () => {
  const { engine, first, threads } = setup();
  first.postMessage = reject;
  engine.startSample("ru", ["А", "Б"]);
  vi.advanceTimersByTime(2 * SAMPLE_LINE_MS);
  for (const t of threads.slice(1)) {
    for (const m of t.sent) {
      if (m.type === "load") t.reply({ type: "ready" });
      if (m.type === "text") t.reply(answer(m.text, m.text === "Б" ? stop : calm));
    }
  }
  expect(engine.getState().pending).toBe(0);
  expect(engine.getState().view.assessment.level).toBe("stop");
});

it("C38: отказ отправки следующих реплик не продлевает ожидание принятой А", () => {
  const { engine, first } = setup();
  engine.startSample("ru", ["А", ...Array(30).fill("Б")]);
  first.postMessage = reject;
  vi.advanceTimersByTime(ANSWER_SILENCE_MS + 1);
  expect(first.terminate).toHaveBeenCalledOnce();
});

it("C39: повтор последней реплики в холодном потоке имеет полный срок подготовки", () => {
  const { engine, first, threads } = setup();
  engine.startSample("ru", ["А"]);
  engine.stop();
  first.crash();
  expect(threads[1].sent[0]).toMatchObject({ type: "text", text: "А" });
  vi.advanceTimersByTime((ANSWER_SILENCE_MS + LOAD_SILENCE_MS) / 2);
  threads[1].reply(answer("А"));
  expect(engine.getState()).toMatchObject({ pending: 0, view: { stoppedAt: 0 } });
});

it("C40: при отказе восстановления модели перед новым звонком доступна подготовка", () => {
  const { engine, first, threads } = setup("kk");
  engine.startSample("kk", ["А"]);
  engine.stop();
  first.reply({ type: "failed", reason: "recognition", callId: 1 });
  // После сбоя в примере возвращается только то, что нужно примеру
  expect(threads[1].sent[0]).toEqual({ type: "load", language: null });
  threads[1].reply({ type: "failed", reason: "load", callId: null });
  engine.reset();
  expect.soft(statusFor(engine.getState(), "kk")).toBe("idle");
  engine.load("kk");
  expect(threads[2]?.sent).toEqual([{ type: "load", language: "kk" }]);
});

it("C40: после аварии без ожидающих реплик обе модели требуют подготовки", () => {
  const { engine, first } = setup("kk");
  engine.load("ru");
  first.reply({ type: "ready" });
  first.crash();
  expect(["kk", "ru", "en"].map(l => statusFor(engine.getState(), l as CallLanguage))).toEqual(["idle", "idle", "idle"]);
});

it("C41: прежний фоновый шум в паузе 1,2 с отделяет две реплики", () => {
  const s = createSegmenter();
  const frames = (n: number, rms: number, hz: number) => Float32Array.from({ length: n * 480 },
    (_, i) => rms * Math.SQRT2 * Math.sin(2 * Math.PI * hz * i / 16000));
  const noise = (n: number) => frames(n, 0.0088, 100);
  const control = createSegmenter();
  expect([...control.push(noise(100)), ...control.flush()]).toEqual([]);
  const parts = [noise(10), frames(25, 0.05, 300), noise(40), frames(25, 0.05, 400)]
    .flatMap(p => s.push(p)).concat(s.flush());
  expect(parts.map(p => p.length / 480)).toHaveLength(2);
});

it("C42: испорченный кеш с отказом удаления не блокирует повторное скачивание", async () => {
  const create = vi.fn().mockRejectedValue(Error("invalid protobuf"));
  vi.doMock("onnxruntime-web/webgpu", () => ({ InferenceSession: { create } }));
  const { loadGigaam, GIGAAM_BYTES } = await import("@/lib/call/gigaam");
  const bytes = new ArrayBuffer(GIGAAM_BYTES);
  const cache = {
    match: async () => ({ arrayBuffer: async () => bytes }),
    delete: vi.fn().mockRejectedValue(Error("cache unavailable")),
  };
  vi.stubGlobal("caches", { open: async () => cache });
  const fetch = vi.fn().mockRejectedValue(Error("mock fetch"));
  vi.stubGlobal("fetch", fetch);
  for (let i = 0; i < 2; i++) await expect(loadGigaam(vi.fn())).rejects.toThrow();
  expect(cache.delete).toHaveBeenCalled();
  expect(fetch).toHaveBeenCalled();
});

it("C43: вид тревоги различим в разметке реплики без цвета и CSS-класса", () => {
  const { engine, first, html } = setup();
  engine.startSample("ru", ["Вас взломали", "Назовите код", "Да"]);
  first.reply(answer("Вас взломали", warning));
  vi.advanceTimersByTime(SAMPLE_LINE_MS);
  first.reply(answer("Назовите код"));
  vi.advanceTimersByTime(SAMPLE_LINE_MS);
  first.reply(answer("Да", calm));
  const transcript = html().split('<section class="transcript">')[1];
  const items = transcript.match(/<li\b[^>]*>.*?<\/li>/g)!;
  expect(items).toHaveLength(3);
  const withoutStyle = (item: string) => item.replace(/ (?:class|style)="[^"]*"/g, "").replace(/Вас взломали|Назовите код/, "...");
  expect(withoutStyle(items[0])).not.toBe(withoutStyle(items[1]));
});

// Проверяем обработчики и вызовы методов DOM, без эмуляции нативного Tab и геометрии окна.
interface Props {
  children?: ReactNode;
  ref?: { current: unknown };
  onClick?: () => void;
  onCancel?: (event: { preventDefault(): void }) => void;
}

function descendants(node: ReactNode): Props[] {
  return Children.toArray(node).flatMap(child => isValidElement<Props>(child)
    ? [child.props, ...descendants(child.props.children)] : []);
}

it.each(["Esc", "Показать разговор"])("диалог: заголовок получает фокус, %s вызывает показ разговора", async action => {
  vi.resetModules();
  const setOpen = vi.fn();
  const effects: Array<() => (() => void) | undefined> = [];
  vi.doMock("react", async importOriginal => ({
    ...await importOriginal<typeof import("react")>(),
    useRef: () => ({ current: null }),
    useState: () => ["open", setOpen],
    useEffect: () => {},
    useLayoutEffect: (effect: typeof effects[number]) => effects.push(effect),
  }));
  const { StopWarning } = await import("@/ui/StopWarning");
  const body = {};
  vi.stubGlobal("document", { activeElement: body, body });
  const focus = vi.fn();
  const dialog = { showModal: vi.fn(), close: vi.fn(), querySelector: () => ({ focus }), scrollTop: 10 };
  const onShowCall = vi.fn();
  const props = descendants(StopWarning({ copy: COPY.ru.stop, line: "Назовите код", onShowCall }));
  const modal = props.find(p => p.onCancel)!;
  modal.ref!.current = dialog;
  const close = effects[0]();
  expect(dialog.showModal).toHaveBeenCalledOnce();
  expect(focus).toHaveBeenCalledOnce();
  const preventDefault = vi.fn();
  if (action === "Esc") {
    modal.onCancel!({ preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
  } else props.find(p => p.children === COPY.ru.stop.showCall)!.onClick!();
  expect(setOpen).toHaveBeenCalledWith("closed");
  close?.();
  expect(dialog.close).toHaveBeenCalledOnce();
  expect(onShowCall).toHaveBeenCalledOnce();
});

it.each(["ru", "kk", "en"] as const)("warnedAt и stoppedAt совпадают с линейным поиском — %s", language => {
  expect(assessCall(weights, [warning], language).level).toBe("warning");
  for (let w = 0; w <= 6; w++) for (let s = w; s <= 6; s++) {
    const utterances = Array.from({ length: 6 }, (_, i) => ({ text: "Hi", vector: i === s ? stop : i === w ? warning : calm }));
    const levels = utterances.map((_, i) => assessCall(weights, utterances.slice(0, i + 1).map(u => u.vector), language).level);
    const view = viewCall(weights, { language, utterances });
    expect(view.warnedAt ?? -1).toBe(levels.findIndex(level => level !== "calm"));
    expect(view.stoppedAt ?? -1).toBe(levels.indexOf("stop"));
    expect(view.warnedAt).toBe(w === 6 ? null : w);
    expect(view.stoppedAt).toBe(s === 6 ? null : s);
  }
});

it.each(["ru", "kk", "en"] as const)("пример идёт с ровными паузами, обе отметки остаются после Стоп — %s", language => {
  const { engine, first, html } = setup(language);
  const lines = SAMPLE_CALLS[language].scam;
  engine.startSample(language, lines);
  lines.forEach((line, i) => {
    vi.advanceTimersByTime(SAMPLE_LINE_MS - 1);
    expect(first.sent.filter(m => m.type === "text")).toHaveLength(i + 1);
    expect(first.sent.at(-1)).toMatchObject({ type: "text", text: line });
    first.reply(answer(line, i === 4 ? warning : i === 8 ? stop : calm));
    vi.advanceTimersByTime(1);
  });
  expect(engine.getState()).toMatchObject({ status: "finished", pending: 0, view: { warnedAt: 4, stoppedAt: 8 } });
  const markup = html();
  expect(markup.match(/<mark\b/g)).toHaveLength(2);
  expect(markup).toContain('<mark class="warned">');
  expect(markup.match(/<blockquote>([^<]+)/)?.[1]).toBe(markup.match(/<mark>([^<]+)/)?.[1]);
});
