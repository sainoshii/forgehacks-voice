/** Разбор WAV: 16 кГц, моно, float32 (формат записей FLEURS). Всё остальное — понятная ошибка. */

export const SAMPLE_RATE = 16_000;

const RIFF_HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 8;
const FMT_MIN_BYTES = 16;
const FORMAT_FLOAT = 3;
const BYTES_PER_SAMPLE = 4;

function checkFormat(buffer: Buffer, start: number, size: number): void {
  if (size < FMT_MIN_BYTES) throw new Error("блок fmt обрезан");
  const format = buffer.readUInt16LE(start);
  const channels = buffer.readUInt16LE(start + 2);
  const rate = buffer.readUInt32LE(start + 4);
  const bits = buffer.readUInt16LE(start + 14);
  if (format !== FORMAT_FLOAT || channels !== 1 || rate !== SAMPLE_RATE || bits !== BYTES_PER_SAMPLE * 8) {
    throw new Error("ожидался WAV float32, моно, 16 кГц");
  }
}

function readSamples(buffer: Buffer, start: number, size: number): Float32Array {
  if (size === 0) throw new Error("в блоке data нет звука");
  if (size % BYTES_PER_SAMPLE !== 0) throw new Error("размер блока data не кратен размеру сэмпла");
  const samples = Float32Array.from({ length: size / BYTES_PER_SAMPLE }, (_, i) =>
    buffer.readFloatLE(start + i * BYTES_PER_SAMPLE),
  );
  if (!samples.every(Number.isFinite)) throw new Error("в звуке есть нечисловые сэмплы");
  return samples;
}

export function parseWav(buffer: Buffer): Float32Array {
  // latin1, а не ascii: ascii отбрасывает старший бит, и повреждённый идентификатор сошёл бы за верный
  const isRiff =
    buffer.length >= RIFF_HEADER_BYTES &&
    buffer.toString("latin1", 0, 4) === "RIFF" &&
    buffer.toString("latin1", 8, 12) === "WAVE";
  if (!isRiff) throw new Error("это не WAV (нет заголовка RIFF/WAVE)");

  const end = CHUNK_HEADER_BYTES + buffer.readUInt32LE(4);
  if (end > buffer.length) throw new Error("файл обрезан");

  let formatChecked = false;
  let offset = RIFF_HEADER_BYTES;
  while (offset + CHUNK_HEADER_BYTES <= end) {
    const id = buffer.toString("latin1", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + CHUNK_HEADER_BYTES;
    if (start + size > end) throw new Error(`блок ${id.trim()} выходит за границу файла`);
    if (id === "fmt ") {
      checkFormat(buffer, start, size);
      formatChecked = true;
    }
    if (id === "data") {
      if (!formatChecked) throw new Error("нет блока fmt перед data");
      return readSamples(buffer, start, size);
    }
    offset = start + size + (size % 2); // блоки выровнены по чётному байту
  }
  throw new Error("нет блока data");
}
