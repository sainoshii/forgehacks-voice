/** Логистическая регрессия на векторах смысла реплик. Обучение детерминировано: полный градиент, без случайности. */

export interface LinearModel {
  weights: number[];
  bias: number;
}

const ITERATIONS = 300;
const LEARNING_RATE = 0.05;
const MOMENTUM = 0.9;
const L2 = 0.05;
const MIN_DEVIATION = 1e-9;

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function predict(model: LinearModel, vector: ArrayLike<number>): number {
  if (vector.length !== model.weights.length) {
    throw new Error(`Длина вектора ${vector.length}, модель ждёт ${model.weights.length}`);
  }
  const z = model.weights.reduce((sum, weight, i) => sum + weight * vector[i], model.bias);
  // NaN дальше прошёл бы молча и снял уже показанный «Стоп»
  if (!Number.isFinite(z)) throw new Error("В векторе реплики есть не число или бесконечность");
  return sigmoid(z);
}

function columnStats(vectors: readonly ArrayLike<number>[]): { mean: number[]; deviation: number[] } {
  const columns = Array.from({ length: vectors[0].length }, (_, j) => vectors.map((v) => v[j]));
  const mean = columns.map((column) => column.reduce((a, b) => a + b, 0) / column.length);
  const deviation = columns.map((column, j) => {
    const variance = column.reduce((sum, v) => sum + (v - mean[j]) ** 2, 0) / column.length;
    return Math.sqrt(variance) + MIN_DEVIATION;
  });
  return { mean, deviation };
}

/** Редкий класс весит больше: корень из отношения размеров классов. */
export function train(vectors: readonly ArrayLike<number>[], isPositive: readonly boolean[]): LinearModel {
  if (vectors.length !== isPositive.length) {
    throw new Error(`Векторов ${vectors.length}, меток ${isPositive.length}`);
  }
  if (vectors.some((v) => v.length !== vectors[0].length || !Array.from(v).every(Number.isFinite))) {
    throw new Error("Векторы должны быть одной длины и состоять из конечных чисел");
  }
  const positives = isPositive.filter(Boolean).length;
  if (positives === 0 || positives === vectors.length) throw new Error("Для обучения нужны примеры обоих классов");
  const positiveWeight = Math.sqrt((vectors.length - positives) / positives);
  const { mean, deviation } = columnStats(vectors);
  const inputs = vectors.map((v) => Float64Array.from(v, (value, j) => (value - mean[j]) / deviation[j]));

  let weights = mean.map(() => 0);
  let velocity = mean.map(() => 0);
  let bias = 0;
  let biasVelocity = 0;
  for (let step = 0; step < ITERATIONS; step++) {
    const errors = inputs.map((x, i) => {
      const p = sigmoid(weights.reduce((sum, w, j) => sum + w * x[j], bias));
      return ((p - Number(isPositive[i])) * (isPositive[i] ? positiveWeight : 1)) / inputs.length;
    });
    velocity = velocity.map(
      (v, j) => MOMENTUM * v + inputs.reduce((sum, x, i) => sum + errors[i] * x[j], 0) + L2 * weights[j],
    );
    biasVelocity = MOMENTUM * biasVelocity + errors.reduce((a, b) => a + b, 0);
    weights = weights.map((w, j) => w - LEARNING_RATE * velocity[j]);
    bias -= LEARNING_RATE * biasVelocity;
  }
  // Стандартизация вносится в веса: при распознавании она отдельно не нужна
  const plain = weights.map((w, j) => w / deviation[j]);
  return { weights: plain, bias: bias - plain.reduce((sum, w, j) => sum + w * mean[j], 0) };
}
