import { useSyncExternalStore } from "react";
import type { StageModel } from "../stages/model";
import weights from "../stages/weights.json";
import { createCallEngine, type CallEngine, type CallState } from "./engine";
import { openMicrophone } from "./microphone";
import { createRestartingWorker } from "./restarting-worker";

/** Один движок на страницу: модели занимают сотни мегабайт, второй раз их загружать нельзя. */
let shared: CallEngine | null = null;

function callEngine(): CallEngine {
  shared ??= createCallEngine({
    model: weights as StageModel,
    worker: createRestartingWorker(() => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })),
    openMicrophone,
  });
  return shared;
}

export function useCall(): { state: CallState; engine: CallEngine } {
  const engine = callEngine();
  return { state: useSyncExternalStore(engine.subscribe, engine.getState), engine };
}
