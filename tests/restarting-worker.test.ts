import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkerRequest, WorkerResponse } from "@/lib/call/messages";
import { ANSWER_SILENCE_MS, LOAD_SILENCE_MS, createRestartingWorker, type WorkerThread } from "@/lib/call/restarting-worker";

const text = (callId: number, value: string): WorkerRequest => ({ type: "text", callId, language: "en", text: value });
const heard = (callId: number, value: string): WorkerResponse => ({ type: "utterance", callId, text: value, vector: [] });
const failed = (callId: number | null): WorkerResponse => ({
  type: "failed",
  callId,
  reason: callId === null ? "load" : "recognition",
});

afterEach(() => void vi.useRealTimers());

function setup() {
  const threads: Array<WorkerThread & { sent: WorkerRequest[]; reply(data: WorkerResponse): void }> = [];
  const worker = createRestartingWorker(() => {
    const sent: WorkerRequest[] = [];
    const thread = {
      sent,
      postMessage: (m: WorkerRequest) => void sent.push(m),
      onmessage: null as WorkerThread["onmessage"],
      onerror: null as WorkerThread["onerror"],
      terminate: vi.fn(),
      reply: (data: WorkerResponse) => thread.onmessage?.({ data } as MessageEvent<WorkerResponse>),
    };
    threads.push(thread);
    return thread;
  });
  const received: WorkerResponse[] = [];
  worker.onmessage = ({ data }) => void received.push(data);
  return { worker, threads, received };
}

describe("рабочий поток после сбоя", () => {
  it("заменяется новым, реплики без ответа не теряются и идут в том же порядке", () => {
    const { worker, threads, received } = setup();
    [text(1, "А"), text(1, "Б"), text(1, "В")].forEach((m) => worker.postMessage(m));
    threads[0].reply(failed(1));
    expect(threads[0].terminate).toHaveBeenCalledOnce();
    expect(threads[1].sent).toEqual([text(1, "Б"), text(1, "В")]);
    threads[1].reply(heard(1, "Б"));
    threads[1].reply(heard(1, "В"));
    expect(received).toEqual([failed(1), heard(1, "Б"), heard(1, "В")]);
  });

  it("если ждать нечего, модели загружаются заранее, и экран об этом не узнаёт", () => {
    const { worker, threads, received } = setup();
    worker.postMessage(text(1, "А"));
    threads[0].reply(failed(1));
    expect(threads[1].sent).toEqual([{ type: "load", language: "en" }]);
    threads[1].reply({ type: "ready" });
    worker.postMessage(text(1, "Б"));
    threads[1].reply(heard(1, "Б"));
    expect(received).toEqual([failed(1), heard(1, "Б")]);
  });

  it("неудачная загрузка про запас не повторяется по кругу, но следующая реплика пробует снова", () => {
    const { worker, threads, received } = setup();
    worker.postMessage(text(1, "А"));
    threads[0].reply(failed(1));
    threads[1].reply(failed(null));
    expect(threads).toHaveLength(2);
    expect(received).toEqual([failed(1), { type: "lost" }]);
    worker.postMessage(text(1, "Б"));
    expect(threads[2].sent).toEqual([text(1, "Б")]);
  });

  it("после неудачной загрузки повторная попытка идёт в новом потоке", () => {
    const { worker, threads, received } = setup();
    worker.postMessage({ type: "load", language: "en" });
    threads[0].onerror?.(new Event("error") as ErrorEvent);
    expect(received).toEqual([failed(null)]);
    expect(threads).toHaveLength(1);
    worker.postMessage({ type: "load", language: "en" });
    threads[1].reply({ type: "ready" });
    expect(received).toEqual([failed(null), { type: "ready" }]);
  });

  it("запоздалый ответ заменённого потока не засчитывается", () => {
    const { worker, threads, received } = setup();
    worker.postMessage(text(1, "А"));
    worker.postMessage(text(1, "Б"));
    threads[0].reply(failed(1));
    threads[0].reply(heard(1, "Б"));
    expect(received).toEqual([failed(1)]);
  });

  it("поток упал без ответа: реплика отправляется ещё раз, но только один", () => {
    const { worker, threads, received } = setup();
    [text(1, "А"), text(1, "Б")].forEach((m) => worker.postMessage(m));
    threads[0].onerror?.(new Event("error") as ErrorEvent);
    expect(threads[1].sent).toEqual([text(1, "А"), text(1, "Б")]);
    threads[1].onerror?.(new Event("error") as ErrorEvent);
    expect(received).toEqual([{ type: "lost" }, failed(1)]);
    expect(threads[2].sent).toEqual([text(1, "Б")]);
  });

  it("поток перестал принимать сообщения: реплика уходит в новый поток, а не теряется", () => {
    const { worker, threads, received } = setup();
    worker.postMessage({ type: "load", language: "en" });
    threads[0].reply({ type: "ready" });
    threads[0].postMessage = () => {
      throw new Error("поток сломан");
    };
    worker.postMessage(text(1, "А"));
    expect(threads[0].terminate).toHaveBeenCalledOnce();
    threads[1].reply(heard(1, "А"));
    expect(received).toEqual([{ type: "ready" }, heard(1, "А")]);
  });

  it("молчание дольше срока считается сбоем, а скачивание с медленной сетью — нет", () => {
    vi.useFakeTimers();
    const { worker, threads, received } = setup();
    worker.postMessage({ type: "load", language: "kk" });
    for (let i = 1; i <= 5; i++) {
      vi.advanceTimersByTime(LOAD_SILENCE_MS - 1);
      threads[0].reply({ type: "progress", loaded: i / 10 });
    }
    expect(threads[0].terminate).not.toHaveBeenCalled();
    threads[0].reply({ type: "ready" });
    vi.advanceTimersByTime(10 * LOAD_SILENCE_MS); // ждать нечего — и сбоя нет
    expect(threads).toHaveLength(1);

    worker.postMessage(text(1, "А"));
    vi.advanceTimersByTime(ANSWER_SILENCE_MS);
    expect(threads[0].terminate).toHaveBeenCalledOnce();
    threads[1].reply(heard(1, "А"));
    expect(received.at(-1)).toEqual(heard(1, "А"));
  });

  it("стёртые реплики: ответы на них не доходят до экрана и не сдвигают ответы нового разговора", () => {
    const { worker, threads, received } = setup();
    [text(1, "А"), text(1, "Б")].forEach((m) => worker.postMessage(m));
    worker.postMessage({ type: "forget" });
    worker.postMessage(text(2, "В"));
    expect(threads[0].sent.at(-2)).toEqual({ type: "forget" });
    threads[0].reply(heard(1, "А"));
    threads[0].onerror?.(new Event("error") as ErrorEvent);
    expect(threads[1].sent).toEqual([text(2, "В")]);
    threads[1].reply(heard(2, "В"));
    expect(received).toEqual([heard(2, "В")]);
  });
});
