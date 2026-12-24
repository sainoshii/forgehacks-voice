/** Какие модели загружает рабочий поток: примеру хватает модели смысла, речь нужна только микрофону. */
import { afterEach, expect, it, vi } from "vitest";
import type { WorkerRequest, WorkerResponse } from "@/lib/call/messages";

const GIGAAM_BYTES = 1000;
const text = { type: "text", callId: 1, language: "en", text: "Hello" } as const;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock("@huggingface/transformers");
  vi.doUnmock("@/lib/call/gigaam");
  vi.resetModules();
});

/** Настоящий поток, подменены только скачиваемые модели. WebGPU в этом браузере нет. */
async function setup() {
  const replies: WorkerResponse[] = [];
  const scope = {
    postMessage: (reply: WorkerResponse) => void replies.push(reply),
    onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
  };
  vi.stubGlobal("self", scope);
  vi.stubGlobal("navigator", {});
  const loaded: string[] = [];
  const pipeline = async (task: string, _: string, { device }: { device: string }) => {
    if (device === "webgpu") throw Error("WebGPU в этом браузере нет");
    loaded.push(task);
    return async () => ({ data: [1] });
  };
  const loadGigaam = async (onBytes: (bytes: number) => void) => {
    loaded.push("gigaam");
    onBytes(GIGAAM_BYTES / 2);
    return async () => "Алло";
  };
  vi.doMock("@huggingface/transformers", () => ({ pipeline, env: {}, LogLevel: { NONE: 0 } }));
  vi.doMock("@/lib/call/gigaam", () => ({ loadGigaam, GIGAAM_BYTES }));
  await import("@/lib/call/worker");
  const ask = async (...requests: WorkerRequest[]) => {
    replies.length = 0;
    requests.forEach((data) => scope.onmessage!({ data } as MessageEvent<WorkerRequest>));
    const answers = () => replies.filter(({ type }) => type !== "progress");
    await vi.waitFor(() => expect(answers()).toHaveLength(requests.length));
    return answers();
  };
  return { ask, loaded, replies };
}

it("пример готов и идёт без WebGPU и без модели речи", async () => {
  const { ask, loaded } = await setup();
  expect(await ask({ type: "load", language: null }, text)).toEqual([
    { type: "ready" },
    { type: "utterance", callId: 1, text: "Hello", vector: [1] },
  ]);
  expect(loaded).toEqual(["feature-extraction"]);
});

it("реплика примера в новом потоке не тянет за собой модель речи", async () => {
  const { ask, loaded } = await setup();
  await ask(text);
  expect(loaded).toEqual(["feature-extraction"]);
});

it("после примера догружается только модель речи, и полоса считает её одну", async () => {
  const { ask, loaded, replies } = await setup();
  expect(await ask({ type: "load", language: null })).toEqual([{ type: "ready" }]);
  await ask({ type: "load", language: "kk" });
  expect(loaded).toEqual(["feature-extraction", "gigaam"]);
  expect(replies).toEqual([{ type: "progress", loaded: 0.5 }, { type: "ready" }]);
});
