/** Вектор смысла реплики: многоязычная модель e5-small, одна и та же при обучении и в браузере. */
import { pipeline, type DeviceType, type ProgressInfo } from "@huggingface/transformers";

export const EMBEDDING_MODEL = "Xenova/multilingual-e5-small";

export type Embed = (text: string) => Promise<number[]>;

export async function loadEmbedder(device: DeviceType, onProgress?: (info: ProgressInfo) => void): Promise<Embed> {
  const extract = await pipeline("feature-extraction", EMBEDDING_MODEL, {
    dtype: "q8",
    device,
    progress_callback: onProgress,
  });
  return async (text) => {
    // «query: » — обязательная приставка e5
    const output = await extract(`query: ${text}`, { pooling: "mean", normalize: true });
    return Array.from(output.data as Float32Array);
  };
}
