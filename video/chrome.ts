/** Управляет установленным Google Chrome напрямую, без дополнительных библиотек: открыть страницу, нажать, снять кадры. */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const START_TIMEOUT_MS = 15_000;

export interface Frame {
  file: string;
  /** Секунды, те же часы, что `Date.now() / 1000`. */
  time: number;
}

interface ChromeOptions {
  width: number;
  height: number;
  /** Масштаб страницы, как Ctrl и плюс: 4/3 — это 133%. Кадры остаются размером width × height. */
  zoom?: number;
  flags?: string[];
}

interface Message {
  id?: number;
  method?: string;
  params?: { data: string; sessionId: number; metadata: { timestamp: number } };
  result?: Record<string, unknown>;
  error?: { message: string };
}

async function pageSocket(profile: string): Promise<WebSocket> {
  const portFile = `${profile}/DevToolsActivePort`;
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (!existsSync(portFile) || !readFileSync(portFile, "utf8").includes("\n")) {
    if (Date.now() > deadline) throw new Error("Chrome не запустился");
    await sleep(100);
  }
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const socket = new WebSocket(targets.find(({ type }) => type === "page")!.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error("Chrome не отвечает"));
  });
  return socket;
}

export type Chrome = Awaited<ReturnType<typeof openChrome>>;

export async function openChrome({ width, height, zoom = 1, flags = [] }: ChromeOptions) {
  // Настройки, кэш и кадры только этого запуска. При закрытии удаляется одна эта папка
  const folder = mkdtempSync(join(tmpdir(), "sixth-digit-"));
  mkdirSync(`${folder}/Default`);
  mkdirSync(`${folder}/frames`);
  // Масштаб хранится в настройках Chrome как степень числа 1,2
  const zoomLevel = Math.log(zoom) / Math.log(1.2);
  writeFileSync(`${folder}/Default/Preferences`, JSON.stringify({ partition: { default_zoom_level: { x: zoomLevel } } }));
  const chrome = spawn(
    CHROME,
    ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${folder}`, "--no-first-run", "--hide-scrollbars", "--lang=en-US", ...flags, "about:blank"],
    { stdio: "ignore" },
  );
  const removeFolder = () => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  // Если скрипт упадёт, Chrome без окна не должен остаться работать в фоне
  const abandon = () => {
    chrome.kill();
    removeFolder();
  };
  process.once("exit", abandon);
  const socket = await pageSocket(folder);
  const answers = new Map<number, (message: Message) => void>();
  let onFrame: ((params: NonNullable<Message["params"]>) => void) | null = null;
  let lastId = 0;

  const send = (method: string, params: object = {}) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN) throw new Error(`${method}: Chrome закрылся`);
      const id = ++lastId;
      answers.set(id, ({ result, error }) => (error ? reject(new Error(`${method}: ${error.message}`)) : resolve(result ?? {})));
      socket.send(JSON.stringify({ id, method, params }));
    });
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(String(data)) as Message;
    if (message.id !== undefined) {
      answers.get(message.id)?.(message);
      answers.delete(message.id);
    } else if (message.method === "Page.screencastFrame") {
      onFrame?.(message.params!);
    }
  };
  socket.onclose = () => answers.forEach((answer) => answer({ error: { message: "Chrome закрылся" } }));

  /** Выполняет выражение на странице и ждёт, если это обещание. */
  async function evaluate<T>(expression: string): Promise<T> {
    const answer = (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true })) as {
      result: { value: T };
      exceptionDetails?: { exception?: { description?: string }; text: string };
    };
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
    return answer.result.value;
  }

  async function waitFor(condition: string, timeoutMs = 10_000) {
    const deadline = Date.now() + timeoutMs;
    while (!(await evaluate<boolean>(`Boolean(${condition})`))) {
      if (Date.now() > deadline) throw new Error(`Не дождались: ${condition}`);
      await sleep(50);
    }
  }

  async function open(url: string) {
    const { errorText } = await send("Page.navigate", { url });
    if (errorText) throw new Error(`Не открывается ${url}: ${errorText}`);
    await sleep(200);
    await waitFor("document.readyState === 'complete'", 30_000);
    await evaluate("document.fonts.ready.then(() => true)");
  }

  /** Снимок страницы. Если задана полоса, то только она и с прозрачным фоном. */
  async function screenshot(file: string, band?: { y: number; height: number }) {
    if (band) await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    const clip = band && { x: 0, y: band.y, width, height: band.height, scale: 1 };
    const { data } = await send("Page.captureScreenshot", { format: "png", clip });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(String(data), "base64"));
  }

  /** Снимает экран, пока не вызвана возвращённая функция. Кадр приходит, только когда картинка меняется. */
  async function record() {
    const frames: Frame[] = [];
    onFrame = ({ data, sessionId, metadata }) => {
      // Последний кадр может прийти, когда Chrome уже закрывается
      send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      const file = `${folder}/frames/${frames.length}.jpg`;
      writeFileSync(file, Buffer.from(data, "base64"));
      frames.push({ file, time: metadata.timestamp });
    };
    await send("Page.startScreencast", { format: "jpeg", quality: 95, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
    return async () => {
      await send("Page.stopScreencast");
      onFrame = null;
      return frames;
    };
  }

  async function close() {
    socket.close();
    chrome.kill();
    if (chrome.exitCode === null && chrome.signalCode === null) await once(chrome, "exit");
    removeFolder();
    process.off("exit", abandon);
  }

  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  return { send, evaluate, waitFor, open, screenshot, record, close };
}
