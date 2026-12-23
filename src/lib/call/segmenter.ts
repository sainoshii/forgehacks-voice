/**
 * Нарезка звука с микрофона на реплики по паузам. Порог громкости подстраивается под фоновый шум:
 * телефон на громкой связи рядом с компьютером звучит тихо.
 */

export const SAMPLE_RATE = 16_000;

const FRAME = 480; // 30 мс
const seconds = (value: number) => Math.round((value * SAMPLE_RATE) / FRAME);

const END_PAUSE = seconds(0.7);
const PRE_ROLL = seconds(0.3);
/** Короче — щелчок или стук, а не слово. */
const MIN_SPEECH = seconds(0.2);
/** Монолог без пауз режется, чтобы предупреждение не ждало его конца. */
const MAX_SEGMENT = seconds(10);

const SPEECH_TO_NOISE = 3;
const MIN_LEVEL = 0.005;
const INITIAL_NOISE = 0.003;
/** Доля сдвига оценки шума за кадр. Во время речи она почти не растёт, иначе монолог сошёл бы за фон. */
const NOISE_FALL = 0.2;
const NOISE_RISE = 0.02;
const NOISE_RISE_IN_SPEECH = 0.0003;

export interface Segmenter {
  /** Новый кусок звука 16 кГц; возвращает реплики, которые на нём закончились. */
  push(samples: Float32Array): Float32Array[];
  /** Микрофон выключен: отдать недосказанную реплику. */
  flush(): Float32Array[];
}

const loudness = (frame: Float32Array) => Math.sqrt(frame.reduce((sum, x) => sum + x * x, 0) / frame.length);

function concat(frames: readonly Float32Array[]): Float32Array {
  const joined = new Float32Array(frames.reduce((sum, f) => sum + f.length, 0));
  let at = 0;
  for (const frame of frames) {
    joined.set(frame, at);
    at += frame.length;
  }
  return joined;
}

/** Потоковый накопитель: внутреннее состояние меняется на месте, наружу отдаются копии. */
export function createSegmenter(): Segmenter {
  let rest: Float32Array = new Float32Array(0);
  let frames: Float32Array[] = [];
  let speechFrames = 0;
  let silentFrames = 0;
  let isSpeaking = false;
  let noise = INITIAL_NOISE;

  function finish(): Float32Array[] {
    const segment = speechFrames >= MIN_SPEECH ? [concat(frames)] : [];
    frames = [];
    speechFrames = 0;
    silentFrames = 0;
    isSpeaking = false;
    return segment;
  }

  function pushFrame(frame: Float32Array): Float32Array[] {
    const level = loudness(frame);
    const isLoud = level > Math.max(MIN_LEVEL, noise * SPEECH_TO_NOISE);
    const rise = isLoud ? NOISE_RISE_IN_SPEECH : NOISE_RISE;
    noise += (level - noise) * (level < noise ? NOISE_FALL : rise);
    frames.push(frame);

    if (!isSpeaking && !isLoud) {
      frames = frames.slice(-PRE_ROLL);
      return [];
    }
    isSpeaking = true;
    speechFrames += Number(isLoud);
    silentFrames = isLoud ? 0 : silentFrames + 1;
    return silentFrames >= END_PAUSE || frames.length >= MAX_SEGMENT ? finish() : [];
  }

  return {
    push(samples) {
      const audio = concat([rest, samples]);
      const whole = Math.floor(audio.length / FRAME);
      rest = audio.slice(whole * FRAME);
      return Array.from({ length: whole }, (_, i) => audio.slice(i * FRAME, (i + 1) * FRAME)).flatMap(pushFrame);
    },
    flush() {
      rest = new Float32Array(0);
      return finish();
    },
  };
}
