/**
 * Снимает сцены с приложением: npx tsx video/record.ts scam|ordinary|languages
 * Перед этим запустите приложение: npm run dev:local-models. Готовые сцены лежат в .cache/video/scenes.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { openChrome, type Chrome, type Frame } from "./chrome";
import { encodeFrames, type Clip } from "./encode";
import { APP_HEIGHT, APP_URL, lineStart, SCENE_DIR, secondsOf, WIDTH } from "./settings";

/** Приложение свёрстано под ширину 1440, в кадре она растянута до 1920. */
const ZOOM = 4 / 3;
const MOVE_MS = 900;
const SAMPLE_SPEED_UP = 2;

const BUTTON = {
  scam: ".samples button:nth-of-type(1)",
  ordinary: ".samples button:nth-of-type(2)",
  end: ".actions .end",
  newCall: ".actions .primary:not(:disabled)",
};

const now = () => Date.now() / 1000;

type Page = Awaited<ReturnType<typeof openApp>>;

async function openApp(chrome: Chrome) {
  await chrome.open(APP_URL);
  // Приложение помнит язык с прошлой съёмки, а каждая сцена должна начинаться с английского
  await chrome.evaluate("localStorage.clear()");
  await chrome.open(APP_URL);
  // Chrome без окна не рисует указатель мыши, поэтому рисуем его сами
  await chrome.evaluate(`document.body.insertAdjacentHTML("beforeend", \`
    <style>
      #video-cursor { position: fixed; left: -6px; top: -4px; z-index: 99; pointer-events: none; opacity: 0;
        transition: transform ${MOVE_MS}ms cubic-bezier(.4, 0, .2, 1), opacity .3s; filter: drop-shadow(0 2px 3px #10244455); }
      #video-mark { position: fixed; z-index: 98; pointer-events: none; opacity: 0; border-radius: 12px;
        background: #1955db24; box-shadow: 0 0 0 2px #1955db; transition: opacity .3s; }
      #video-click { position: fixed; z-index: 98; width: 44px; height: 44px; margin: -22px; border-radius: 50%;
        pointer-events: none; opacity: 0; border: 3px solid #1955db; }
      #video-click.on { animation: video-click .5s ease-out; }
      @keyframes video-click { from { opacity: .9; transform: scale(.3) } to { opacity: 0; transform: scale(1.5) } }
    </style>
    <div id="video-mark"></div><div id="video-click"></div>
    <svg id="video-cursor" width="30" height="30" viewBox="0 0 24 24"><path d="M5 3 19 12l-7 1-3 7z" fill="#fff" stroke="#102444" stroke-width="1.6" stroke-linejoin="round"/></svg>\`)`);

  const find = (target: string) =>
    `(document.querySelector(${JSON.stringify(target)}) ?? (() => { throw new Error("нет на экране: ${target.replaceAll('"', "'")}") })())`;
  const box = (target: string) =>
    chrome.evaluate<{ x: number; y: number; width: number; height: number }>(
      `(() => { const { x, y, width, height } = ${find(target)}.getBoundingClientRect(); return { x, y, width, height }; })()`,
    );

  /** Ставит указатель в точку: доля ширины и высоты элемента. */
  async function point(target: string, [right, down] = [0.5, 0.5]) {
    const { x, y, width, height } = await box(target);
    const [left, top] = [x + width * right, y + height * down];
    await chrome.evaluate(`Object.assign(document.getElementById("video-cursor").style, { opacity: 1, transform: "translate(${left}px, ${top}px)" })`);
    await sleep(MOVE_MS);
    await chrome.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: left, y: top });
    return { x: left, y: top };
  }

  const hideCursor = () => chrome.evaluate(`document.getElementById("video-cursor").style.opacity = 0`);

  /** Обводит содержимое элемента рамкой; без аргумента убирает её. */
  async function mark(target?: string) {
    if (!target) return chrome.evaluate(`document.getElementById("video-mark").style.opacity = 0`);
    const { x, y, width, height } = await chrome.evaluate<{ x: number; y: number; width: number; height: number }>(
      `(() => { const range = document.createRange(); range.selectNodeContents(${find(target)});
        const { x, y, width, height } = range.getBoundingClientRect(); return { x, y, width, height }; })()`,
    );
    const [side, edge] = [12, 5];
    await chrome.evaluate(`Object.assign(document.getElementById("video-mark").style, { opacity: 1,
      left: "${x - side}px", top: "${y - edge}px", width: "${width + side * 2}px", height: "${height + edge * 2}px" })`);
  }

  /** Нажимает настоящей мышью и возвращает время нажатия. */
  async function click(target: string) {
    const { x, y } = await point(target);
    await chrome.evaluate(`(() => { const ring = document.getElementById("video-click"); ring.className = "";
      ring.style.left = "${x}px"; ring.style.top = "${y}px"; void ring.offsetWidth; ring.className = "on"; })()`);
    const press = { x, y, button: "left", clickCount: 1 };
    await chrome.send("Input.dispatchMouseEvent", { type: "mousePressed", ...press });
    await chrome.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...press });
    return now();
  }

  return { ...chrome, point, hideCursor, mark, click };
}

/** Один раз запускает пример до съёмки, чтобы на записи он начинался без загрузки модели. */
async function warmUp(page: Page) {
  await page.click(BUTTON.scam);
  await page.waitFor(`document.querySelector("${BUTTON.end}")`, 60_000);
  await page.click(BUTTON.end);
  await page.waitFor(`document.querySelector("${BUTTON.newCall}")`);
  await page.click(BUTTON.newCall);
  await page.waitFor(`document.querySelector("${BUTTON.scam}")`);
}

async function until(time: number) {
  await sleep(Math.max(0, (time - now()) * 1000));
}

const save = (frames: Frame[], scene: string, clips: Clip[]) => encodeFrames(frames, clips, `${SCENE_DIR}/${scene}.mp4`);

/** Сцены 3 и 4 сняты подряд: стартовый экран, затем пример мошенника целиком и без склеек. */
async function recordScam(page: Page) {
  const intro = secondsOf("idea");
  await page.point(".setup h1", [0.8, 1.2]);
  const stop = await page.record();
  await sleep(500);
  const start = now();
  // Рамка загорается, когда диктор начинает фразу, указатель к этому времени уже на месте
  const [speaker, privacy] = [start + lineStart("idea", 1), start + lineStart("idea", 2)];
  await until(speaker - MOVE_MS / 1000);
  await page.point(".live .instruction", [0.79, 1]);
  await page.mark(".live .instruction");
  await until(privacy - MOVE_MS / 1000);
  await page.mark();
  await page.point("footer p", [1.05, 1]);
  await page.mark("footer");
  await until(privacy + 2.9);
  await page.mark();
  await until(start + intro - MOVE_MS / 1000 - 0.1);
  const pressed = await page.click(BUTTON.scam);
  await sleep(1500);
  await page.hideCursor();
  await until(pressed + secondsOf("scam") + 0.5);
  const frames = await stop();
  await save(frames, "idea", [{ from: pressed - intro, to: pressed }]);
  await save(frames, "scam", [{ from: pressed, to: pressed + secondsOf("scam") }]);
}

async function recordOrdinary(page: Page) {
  const length = secondsOf("ordinary") * SAMPLE_SPEED_UP;
  const beforeClick = 1.2;
  await page.point(BUTTON.ordinary, [1.6, 1.1]);
  const stop = await page.record();
  await sleep(800);
  const pressed = await page.click(BUTTON.ordinary);
  await sleep(1500);
  await page.hideCursor();
  await until(pressed + length);
  const frames = await stop();
  await save(frames, "ordinary", [{ from: pressed - beforeClick, to: pressed - beforeClick + length, speed: SAMPLE_SPEED_UP }]);
}

async function recordLanguages(page: Page) {
  // Список языков рисует сама система, в кадр он не попадает: меняем значение и показываем результат
  const choose = (language: string) =>
    page.evaluate(`(() => { const select = document.querySelector("header select");
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "${language}");
      select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  const switching = 3.9;
  const ending = secondsOf("languages") - switching;
  /** Полный экран «Стоп» появляется на 34-й секунде примера. */
  const endOfCall = 37.4;

  await page.point("header .language", [-0.6, 1.6]);
  const stop = await page.record();
  await sleep(500);
  const start = now();
  await page.point("header .language", [0.6, 0.6]);
  await choose("ru");
  await until(start + 2);
  await choose("kk");
  await until(start + 2.6);
  const pressed = await page.click(BUTTON.scam);
  await sleep(1500);
  await page.hideCursor();
  await until(pressed + endOfCall + 0.3);
  const frames = await stop();
  await save(frames, "languages", [
    { from: start, to: start + switching },
    { from: pressed + endOfCall - ending, to: pressed + endOfCall },
  ]);
}

const RECORDINGS = { scam: recordScam, ordinary: recordOrdinary, languages: recordLanguages };
const name = process.argv[2] as keyof typeof RECORDINGS;
if (!Object.hasOwn(RECORDINGS, name)) throw new Error(`Что снимать: ${Object.keys(RECORDINGS).join(", ")}`);

const chrome = await openChrome({ width: WIDTH, height: APP_HEIGHT, zoom: ZOOM });
try {
  const page = await openApp(chrome);
  await warmUp(page);
  await RECORDINGS[name](page);
} finally {
  await chrome.close();
}
