import { fileURLToPath } from "node:url";
import { SCENES } from "./timeline";

export const WIDTH = 1920;
export const HEIGHT = 1080;
/** Под приложением остаётся полоса для субтитров: они ничего не закрывают. */
export const APP_HEIGHT = 989;
export const FPS = 30;
export const APP_URL = "http://127.0.0.1:5180/";

const root = fileURLToPath(new URL("..", import.meta.url));
/** Черновые файлы, в git не попадают. */
export const WORK_DIR = `${root}.cache/video`;
export const SCENE_DIR = `${WORK_DIR}/scenes`;
export const VOICE_DIR = `${WORK_DIR}/voice`;

export function secondsOf(id: string): number {
  const scene = SCENES.find((item) => item.id === id);
  if (!scene) throw new Error(`Нет сцены ${id}`);
  return scene.seconds;
}

/** Секунда сцены, на которой диктор начинает фразу. Нужна там, где под фразу подстроена картинка. */
export function lineStart(id: string, index: number): number {
  const at = SCENES.find((item) => item.id === id)?.lines[index]?.at;
  if (at === undefined) throw new Error(`У фразы ${index} сцены ${id} не задано время`);
  return at;
}
