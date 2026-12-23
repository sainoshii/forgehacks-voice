/** Микрофон → куски звука 16 кГц моно. Ничего не записывается и никуда не отправляется. */
import { SAMPLE_RATE } from "./segmenter";

const WORKLET = `registerProcessor("capture", class extends AudioWorkletProcessor {
  process([input]) {
    if (input[0]) this.port.postMessage(input[0].slice());
    return true;
  }
});`;

/**
 * Микрофон отпускается при любой ошибке и сразу по `signal`, даже если ещё не успел открыться.
 * `onLost` — устройство отключили, отозвали доступ или сломался захват: звука больше не будет.
 */
export async function openMicrophone(
  onAudio: (samples: Float32Array) => void,
  signal?: AbortSignal,
  onLost?: () => void,
): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    // Подавление эха и шума вырезает голос из телефона на громкой связи
    audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  });
  let context: AudioContext | null = null;
  let isClosed = false;
  const close = () => {
    if (isClosed) return;
    isClosed = true;
    stream.getTracks().forEach((track) => track.stop());
    void context?.close();
  };
  const lose = () => {
    if (isClosed) return;
    close();
    onLost?.();
  };
  try {
    stream.getTracks().forEach((track) => (track.onended = lose));
    signal?.throwIfAborted();
    signal?.addEventListener("abort", close, { once: true });
    context = new AudioContext({ sampleRate: SAMPLE_RATE });
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    await context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    signal?.throwIfAborted();
    const capture = new AudioWorkletNode(context, "capture", { numberOfOutputs: 0 });
    capture.port.onmessage = ({ data }: MessageEvent<Float32Array>) => onAudio(data);
    capture.onprocessorerror = lose;
    context.createMediaStreamSource(stream).connect(capture);
    return close;
  } catch (error) {
    close();
    throw error;
  }
}
