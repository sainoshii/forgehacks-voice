/**
 * Обложка и картинки для галереи Devpost: npx tsx video/gallery.ts
 * Перед этим запустите приложение: npm run dev:local-models. Готовые PNG лежат в notes/gallery.
 */
import { fileURLToPath } from "node:url";
import { openChrome } from "./chrome";
import { APP_URL, WORK_DIR } from "./settings";

/** Размер картинки в точках страницы gallery.html. В пикселях она вдвое больше: 2400×1600. */
const WIDTH = 1200;
const HEIGHT = 800;
const DENSITY = 2;
/** Окно приложения немного шире картинки, иначе расшифровка не помещается. Точек экрана столько же: 1250 × 1,92 = 1200 × 2. */
const APP_WIDTH = 1250;
const APP_DENSITY = (WIDTH * DENSITY) / APP_WIDTH;
/** В снимок попадает верх окна: всё, кроме места под полосу с заголовком, её высота задана в gallery.html. */
const APP_HEIGHT = ((HEIGHT - 116) * DENSITY) / APP_DENSITY;
/** При такой высоте окна в расшифровке помещаются ровно четыре реплики. */
const FOUR_LINES_HEIGHT = 775;
const SAMPLE_TIMEOUT_MS = 90_000;

const SAMPLE_NOTE = "Sample call, fed in as text";
const SHOTS = [
  { name: "1-stop", title: "The caller asks for a code. It says stop.", note: SAMPLE_NOTE },
  { name: "2-be-careful", title: "It follows the scam, stage by stage.", note: SAMPLE_NOTE },
  { name: "3-start", title: "Open the page, put the call on speaker.", note: "" },
];
const CARDS = [
  { name: "4-how-it-decides", card: "how" },
  { name: "cover", card: "cover" },
];

const here = fileURLToPath(new URL(".", import.meta.url));
const shotFile = (name: string) => `${WORK_DIR}/gallery/${name}.png`;
const outputFile = (name: string) => `${here}../notes/gallery/${name}.png`;

const page = await openChrome({ width: APP_WIDTH, height: HEIGHT });

const setWindow = (width: number, height: number, deviceScaleFactor: number) =>
  page.send("Emulation.setDeviceMetricsOverride", { width, height: Math.ceil(height), deviceScaleFactor, mobile: false });
const setAppWindow = (height: number) => setWindow(APP_WIDTH, height, APP_DENSITY);

/** Снимает верх окна, когда всё, что появлялось плавно, уже на месте. */
async function shoot(name: string) {
  await page.waitFor("document.getAnimations().length === 0");
  await page.screenshot(shotFile(name), { y: 0, height: APP_HEIGHT });
}

/** Все снимки делаются за один показ примера мошенника. */
async function shootApp() {
  await page.open(APP_URL);
  await setAppWindow(APP_HEIGHT);
  await shoot("3-start");

  await setAppWindow(FOUR_LINES_HEIGHT);
  await page.evaluate(`document.querySelector(".samples button").click()`);
  // Последняя реплика перед просьбой назвать код
  await page.waitFor(`document.querySelector(".scroll li:last-child")?.textContent.startsWith("Okay, I won't tell")`, SAMPLE_TIMEOUT_MS);
  await shoot("2-be-careful");

  await setAppWindow(APP_HEIGHT);
  await page.waitFor(`document.querySelector("dialog[open]")`, SAMPLE_TIMEOUT_MS);
  await shoot("1-stop");
}

async function render() {
  await setWindow(WIDTH, HEIGHT, DENSITY);
  for (const { name, title, note } of SHOTS) {
    await page.open(`file://${here}gallery.html?shot`);
    await page.evaluate(`(async () => {
      document.querySelector("#shot h1").textContent = ${JSON.stringify(title)};
      document.querySelector("#shot p").textContent = ${JSON.stringify(note)};
      const picture = document.querySelector("#shot img");
      picture.src = ${JSON.stringify(`file://${shotFile(name)}`)};
      await picture.decode();
    })()`);
    await page.screenshot(outputFile(name));
  }
  for (const { name, card } of CARDS) {
    await page.open(`file://${here}gallery.html?${card}`);
    await page.screenshot(outputFile(name));
  }
}

try {
  await shootApp();
  await render();
} finally {
  await page.close();
}
