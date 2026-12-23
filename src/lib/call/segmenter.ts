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

/** Начать реплику может только отчётливый звук, а продолжить — и более тихий: голос к концу фразы слабеет. */
const START_TO_NOISE = 3;
const CONTINUE_TO_NOISE = 2;
/** Звук чуть громче того, что был перед репликой, — прежний фон, а не её продолжение. */
const CONTINUE_TO_BACKGROUND = 1.5;
const MIN_LEVEL = 0.005;
const INITIAL_NOISE = 0.003;
/**
 * Доля сдвига оценки шума за кадр. Во время речи она почти не растёт, иначе монолог сошёл бы за фон:
 * речь совсем без пауз слышна больше минуты, а включённый вентилятор становится фоном минуты за две.
 */
const NOISE_FALL = 0.2;
const NOISE_RISE = 0.02;
const NOISE_RISE_IN_SPEECH = 0.0001;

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
  /** Прошлая реплика разрезана на полуслове: даже короткий остаток — речь, а не щелчок. */
  let isContinued = false;
  let noise = INITIAL_NOISE;
  /** Громкость прямо перед началом реплики. */
  let background = 0;

  /** С какой громкости звук считается речью. Продолжить реплику никогда не труднее, чем начать. */
  function speechLevel(): number {
    const start = noise * START_TO_NOISE;
    const goOn = Math.min(start, Math.max(noise * CONTINUE_TO_NOISE, background * CONTINUE_TO_BACKGROUND));
    return Math.max(MIN_LEVEL, isSpeaking || isContinued ? goOn : start);
  }

  function finish(isCut = false): Float32Array[] {
    const segment = speechFrames >= (isContinued ? 1 : MIN_SPEECH) ? [concat(frames)] : [];
    frames = [];
    speechFrames = 0;
    silentFrames = 0;
    isSpeaking = false;
    isContinued = isCut;
    return segment;
  }

  function pushFrame(frame: Float32Array): Float32Array[] {
    const level = loudness(frame);
    const isLoud = level > speechLevel();
    if (isLoud && !isSpeaking && !isContinued) background = frames.length > 0 ? loudness(concat(frames)) : 0;
    const rise = isLoud ? NOISE_RISE_IN_SPEECH : NOISE_RISE;
    noise += (level - noise) * (level < noise ? NOISE_FALL : rise);
    frames.push(frame);

    if (!isSpeaking && !isLoud) {
      frames = frames.slice(-PRE_ROLL);
      silentFrames += 1;
      if (silentFrames >= END_PAUSE) isContinued = false;
      return [];
    }
    isSpeaking = true;
    speechFrames += Number(isLoud);
    silentFrames = isLoud ? 0 : silentFrames + 1;
    if (silentFrames >= END_PAUSE) return finish();
    return frames.length >= MAX_SEGMENT ? finish(true) : [];
  }

  return {
    push(samples) {
      const audio = concat([rest, samples]);
      const whole = Math.floor(audio.length / FRAME);
      rest = audio.slice(whole * FRAME);
      return Array.from({ length: whole }, (_, i) => audio.slice(i * FRAME, (i + 1) * FRAME)).flatMap(pushFrame);
    },
    flush() {
      const tail = rest.length > 0 ? pushFrame(rest) : [];
      rest = new Float32Array(0);
      return [...tail, ...finish()];
    },
  };
}
