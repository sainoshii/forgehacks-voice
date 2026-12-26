/**
 * Собирает видео из снятых сцен, карточек, голоса и субтитров:
 *   npx tsx video/build.ts notes/video-draft          — всё целиком
 *   npx tsx video/build.ts notes/video-short live     — без сцены live
 * До этого нужны сцены (record.ts, а live.mp4 снята на телефон), начало ролика (render.sh) и голос: .cache/video/voice/<сцена>-<номер фразы>.wav,
 * рядом .txt с произнесённым текстом. По нему видно, что фразу в сценарии поправили, а голос остался прежним.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openChrome } from "./chrome";
import { COLOR_TAGS, DRAFT_VIDEO, ffmpeg, sceneSound, VIDEO_COLOR, videoSeconds } from "./encode";
import { APP_HEIGHT, FPS, HEIGHT, SCENE_DIR, VOICE_DIR, WIDTH, WORK_DIR } from "./settings";
import { SCENES } from "./timeline";

const PAUSE = 0.45;
/** Сколько субтитр ещё висит после фразы, чтобы его успели дочитать. */
const LINGER = 0.7;
const FADE = 0.35;
const VOICE_RATE = 48_000;
/** Громкость звука сцены, пока говорит диктор. */
const UNDER_VOICE = 0.3;
const STRIP_COLOR = "0x0a1730";

const [output, ...skipped] = process.argv.slice(2);
if (!output) throw new Error("Куда сохранить: npx tsx video/build.ts notes/video-draft");
const unknown = skipped.filter((id) => !SCENES.some((scene) => scene.id === id));
if (unknown.length) throw new Error(`Нет таких сцен: ${unknown.join(", ")}`);
const scenes = SCENES.filter(({ id }) => !skipped.includes(id));

const here = fileURLToPath(new URL(".", import.meta.url));
/** Промежуточные файлы у каждого ролика свои, чтобы две сборки сразу не перепутали субтитры. */
const BUILD_DIR = `${WORK_DIR}/build-${basename(output)}`;
const cardFile = (card: string) => `${BUILD_DIR}/${card}.png`;
/** Начало ролика делает render.sh, сцены с приложением снимает record.ts, live снята на телефон, остальные собираются здесь из карточек. */
const sceneFile = (id: string) => (id === "hook" ? `${here}1-hook.mp4` : `${SLIDES[id] ? BUILD_DIR : SCENE_DIR}/${id}.mp4`);

interface Phrase {
  scene: string;
  text: string;
  start: number;
  end: number;
  samples: Int16Array;
}

function readVoice(file: string): Int16Array {
  const bytes = readFileSync(file);
  const rate = bytes.readUInt32LE(24);
  if (rate !== VOICE_RATE || bytes.readUInt16LE(22) !== 1 || bytes.readUInt16LE(34) !== 16) {
    throw new Error(`${file}: нужен wav, моно, 16 бит, ${VOICE_RATE} Гц`);
  }
  const data = bytes.indexOf("data", 12, "latin1");
  const size = bytes.readUInt32LE(data + 4);
  const samples = Uint8Array.from(bytes.subarray(data + 8, data + 8 + size));
  if (samples.length < size) throw new Error(`${file}: запись оборвана`);
  return new Int16Array(samples.buffer);
}

/** Расставляет фразы по времени всего ролика и проверяет, что они не наезжают друг на друга. */
function placePhrases(): Phrase[] {
  let sceneStart = 0;
  return scenes.flatMap(({ id, seconds, lines }) => {
    let previousEnd = -PAUSE;
    const placed = lines.map(({ text, at }, index) => {
      const file = `${VOICE_DIR}/${id}-${index}`;
      if (readFileSync(`${file}.txt`, "utf8") !== text) throw new Error(`Фраза ${id}-${index} озвучена с другим текстом: запишите её заново`);
      const samples = readVoice(`${file}.wav`);
      const start = at ?? previousEnd + PAUSE;
      if (start < previousEnd) throw new Error(`Сцена ${id}: фраза «${text}» начинается раньше, чем кончилась предыдущая`);
      previousEnd = start + samples.length / VOICE_RATE;
      return { scene: id, text, start: sceneStart + start, end: sceneStart + previousEnd, samples };
    });
    if (previousEnd > seconds) throw new Error(`Сцена ${id}: голос не помещается, лишние ${(previousEnd - seconds).toFixed(1)} с`);
    sceneStart += seconds;
    return placed;
  });
}

const total = scenes.reduce((sum, { seconds }) => sum + seconds, 0);
const phrases = placePhrases();
const subtitles = phrases.map(({ text, start, end }, index) => ({
  text,
  start,
  end: Math.min(end + LINGER, phrases[index + 1]?.start ?? total),
}));

/** Когда в сцене начинается фраза с этим номером. */
function phraseTime(scene: string, index: number): number {
  const own = phrases.filter((phrase) => phrase.scene === scene);
  const sceneStart = scenes.slice(0, scenes.findIndex(({ id }) => id === scene)).reduce((sum, { seconds }) => sum + seconds, 0);
  return own[index].start - sceneStart;
}

/** Какая картинка с какой секунды сцены видна. */
const SLIDES: Record<string, () => { picture: string; at: number }[]> = {
  problem: () => [{ picture: cardFile("problem"), at: 0 }],
  how: () => [0, 1, 2, 3, 4, 5, 6].map((step) => ({ picture: cardFile(`how-${step}`), at: step && phraseTime("how", step) })),
  results: () => [1, 2, 3].map((step) => ({ picture: cardFile(`results-${step}`), at: step === 1 ? 0 : phraseTime("results", step - 1) })),
  end: () => [
    { picture: cardFile("stop-screen"), at: 0 },
    { picture: cardFile("end"), at: phraseTime("end", 1) - 0.5 },
  ],
};

/** Готовая сцена должна быть той же длины, что в сценарии: иначе всё после неё разойдётся с голосом. */
function checkFilmedScenes() {
  for (const { id, seconds } of scenes.filter((scene) => !SLIDES[scene.id])) {
    const filmed = videoSeconds(sceneFile(id));
    if (Math.abs(filmed - seconds) > 1 / FPS) throw new Error(`Сцена ${id} снята на ${filmed} с, а в сценарии ${seconds} с: сделайте её заново`);
  }
}

async function renderCards() {
  const cards = ["problem", ...[0, 1, 2, 3, 4, 5, 6].map((n) => `how-${n}`), ...[1, 2, 3].map((n) => `results-${n}`), "end"];
  const page = await openChrome({ width: WIDTH, height: HEIGHT, flags: ["--allow-file-access-from-files"] });
  const open = async (card: string) => {
    // Смена одного только «#…» не перезагружает страницу
    await page.open("about:blank");
    await page.open(`file://${here}cards.html#${card}`);
  };
  try {
    for (const card of cards) {
      await open(card);
      await page.screenshot(cardFile(card));
    }
    await open("over");
    const write = (selector: string, text: string) => page.evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent = ${JSON.stringify(text)}`);
    for (const [index, { text }] of subtitles.entries()) {
      await write(".strip", text);
      const textWidth = await page.evaluate<number>(
        `(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector(".strip")); return range.getBoundingClientRect().width; })()`,
      );
      if (textWidth > WIDTH - 80) throw new Error(`Субтитр не помещается в строку: ${text}`);
      await page.screenshot(cardFile(`subtitle-${index}`), { y: APP_HEIGHT, height: HEIGHT - APP_HEIGHT });
    }
    // Неразрывный пробел: пустая полоса без текста видна всё время, пока нет субтитра
    await write(".strip", "\u00a0");
    await page.screenshot(cardFile("strip"), { y: APP_HEIGHT, height: HEIGHT - APP_HEIGHT });
    await write(".strip", "");
    for (const { id, caption } of scenes) {
      if (!caption) continue;
      await write(".badge", caption);
      await page.screenshot(cardFile(`badge-${id}`), { y: 0, height: 110 });
    }
  } finally {
    await page.close();
  }
  await ffmpeg(["-sseof", "-1", "-i", `${SCENE_DIR}/scam.mp4`, "-frames:v", "1", "-vf", `pad=${WIDTH}:${HEIGHT}:0:0:${STRIP_COLOR}`, cardFile("stop-screen")]);
}

/** Сцена из картинок, которые плавно сменяют друг друга. */
async function buildSlides(scene: string, seconds: number) {
  const slides = SLIDES[scene]();
  const inputs = slides.flatMap(({ picture, at }, index) => {
    const until = slides[index + 1] ? slides[index + 1].at + FADE : seconds;
    return ["-loop", "1", "-framerate", String(FPS), "-t", String(until - at), "-i", picture];
  });
  const chain = slides.map((_, index) => `[${index}:v]${VIDEO_COLOR},format=yuv420p,settb=1/${FPS}[p${index}]`);
  const fades = slides.slice(1).map(({ at }, index) =>
    `[${index === 0 ? "p0" : `f${index}`}][p${index + 1}]xfade=transition=fade:duration=${FADE}:offset=${at.toFixed(3)}[f${index + 1}]`);
  const last = slides.length > 1 ? `f${slides.length - 1}` : "p0";
  await ffmpeg([...inputs, "-filter_complex", [...chain, ...fades, `[${last}]${COLOR_TAGS}[out]`].join(";"), "-map", "[out]", "-t", String(seconds), ...DRAFT_VIDEO, sceneFile(scene)]);
}

function readSceneSound(id: string, seconds: number): Int16Array {
  const samples = sceneSound(sceneFile(id), VOICE_RATE).subarray(0, seconds * VOICE_RATE);
  if (samples.length < (seconds - 1 / FPS) * VOICE_RATE || samples.every((sample) => sample === 0)) {
    throw new Error(`Сцена ${id}: звук пустой или короче картинки`);
  }
  return samples;
}

/** Голос диктора и звук сцен, у которых он нужен. Дробные числа не срезают громкие места, громкость выравнивает loudnorm. */
function mixSound(): Float32Array {
  const track = new Float32Array(Math.round(total * VOICE_RATE));
  let sceneStart = 0;
  for (const { id, seconds, hasSound } of scenes) {
    if (hasSound) track.set(readSceneSound(id, seconds), sceneStart * VOICE_RATE);
    sceneStart += seconds;
  }
  for (const { samples, start } of phrases) {
    const from = Math.round(start * VOICE_RATE);
    samples.forEach((sample, index) => {
      track[from + index] = sample + track[from + index] * UNDER_VOICE;
    });
  }
  return track.map((sample) => sample / 32_768);
}

/** Один звуковой файл на весь ролик, громкость ровная и привычная для YouTube. */
async function buildVoice(file: string) {
  const raw = ["-f", "f32le", "-ar", String(VOICE_RATE), "-ac", "1", "-i", "-"];
  const target = "loudnorm=I=-15:TP=-2:LRA=11";
  const bytes = Buffer.from(mixSound().buffer);
  const report = await ffmpeg([...raw, "-af", `${target}:print_format=json`, "-f", "null", "-"], bytes, "info");
  const measured = JSON.parse(report.slice(report.lastIndexOf("{"), report.lastIndexOf("}") + 1)) as Record<string, string>;
  const known = `measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true`;
  await ffmpeg([...raw, "-af", `${target}:${known},alimiter=limit=0.75:level=disabled`, "-ar", String(VOICE_RATE), file], bytes);
}

function subtitleFile(): string {
  const stamp = (seconds: number) => {
    const ms = Math.round(seconds * 1000);
    const part = (value: number, size = 2) => String(Math.floor(value)).padStart(size, "0");
    return `${part(ms / 3_600_000)}:${part((ms / 60_000) % 60)}:${part((ms / 1000) % 60)},${part(ms % 1000, 3)}`;
  };
  return subtitles.map(({ text, start, end }, index) => `${index + 1}\n${stamp(start)} --> ${stamp(end)}\n${text}\n`).join("\n");
}

/** Склеивает сцены, накладывает подписи и субтитры, добавляет голос. */
async function assemble(voice: string) {
  const sources = scenes.map(({ id }) => sceneFile(id));
  let sceneStart = 0;
  const overlays = [
    { picture: cardFile("strip"), y: APP_HEIGHT, from: 0, to: total },
    ...scenes.flatMap(({ id, seconds, caption }) => {
      const from = sceneStart;
      sceneStart += seconds;
      return caption ? [{ picture: cardFile(`badge-${id}`), y: 0, from, to: from + seconds }] : [];
    }),
    ...subtitles.map(({ start, end }, index) => ({ picture: cardFile(`subtitle-${index}`), y: APP_HEIGHT, from: start, to: end })),
  ];
  const frame = `scale=${WIDTH}:-2,pad=${WIDTH}:${HEIGHT}:0:0:${STRIP_COLOR},setsar=1,fps=${FPS},format=yuv420p`;
  const graph = [
    ...sources.map((_, index) => `[${index}:v]${frame},trim=duration=${scenes[index].seconds},setpts=PTS-STARTPTS[s${index}]`),
    `${sources.map((_, index) => `[s${index}]`).join("")}concat=n=${sources.length}:v=1:a=0[o0]`,
    ...overlays.map((_, index) => `[${sources.length + index}:v]${VIDEO_COLOR},format=yuva420p[c${index}]`),
    ...overlays.map(({ y, from, to }, index) =>
      `[o${index}][c${index}]overlay=0:${y}:enable='gte(t,${from.toFixed(3)})*lt(t,${to.toFixed(3)})'[o${index + 1}]`),
    `[o${overlays.length}]${COLOR_TAGS}[out]`,
  ];
  await ffmpeg([
    ...[...sources, ...overlays.map(({ picture }) => picture), voice].flatMap((file) => ["-i", file]),
    "-filter_complex", graph.join(";"),
    "-map", "[out]", "-map", `${sources.length + overlays.length}:a`,
    // aac_at — кодировщик macOS: встроенный в ffmpeg добавлял к голосу щелчок
    "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-c:a", "aac_at", "-b:a", "192k", "-ac", "2",
    "-t", String(total), "-movflags", "+faststart", `${output}.mp4`,
  ]);
}

mkdirSync(BUILD_DIR, { recursive: true });
mkdirSync(dirname(output), { recursive: true });
const voice = `${BUILD_DIR}/voice.wav`;
checkFilmedScenes();
await Promise.all([buildVoice(voice), renderCards()]);
await Promise.all(scenes.filter(({ id }) => SLIDES[id]).map(({ id, seconds }) => buildSlides(id, seconds)));
await assemble(voice);
writeFileSync(`${output}.srt`, subtitleFile());
console.log(`${output}.mp4: ${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}, фраз ${phrases.length}`);
