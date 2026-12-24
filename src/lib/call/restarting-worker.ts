/**
 * Рабочий поток, который переживает сбой модели.
 *
 * Transformers.js ставит запуски модели в одну цепочку промисов: после первой ошибки все следующие отклоняются
 * с той же ошибкой, и новая модель в том же потоке не помогает. Приложение молча перестало бы слышать звонок.
 * Поэтому после любого сбоя модели поток заменяется новым, а реплики без ответа отправляются в него заново.
 * Зависший поток считается упавшим: молчать дольше отведённого времени он не может.
 */
import type { AnsweredRequest, WorkerRequest, WorkerResponse } from "./messages";

export interface CallWorker {
  postMessage(message: WorkerRequest): void;
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
}

export interface WorkerThread extends CallWorker {
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror?: ((event: MessageEvent) => void) | null;
  terminate(): void;
}

/** Подготовка моделей после скачивания идёт молча и на слабом компьютере занимает минуты. */
export const LOAD_SILENCE_MS = 3 * 60_000;
/** Реплика не длиннее 10 секунд, обычно ответ приходит за одну-две. */
export const ANSWER_SILENCE_MS = 60_000;

interface Sent {
  request: AnsweredRequest;
  /** Экран этого не просил или уже не ждёт: загрузка про запас после сбоя или реплика из стёртого разговора. */
  isSilent: boolean;
  /** Поток на ней уже падал, третьей попытки не будет. */
  isRetry: boolean;
}

const failureOf = (request: AnsweredRequest): WorkerResponse =>
  request.type === "load"
    ? { type: "failed", callId: null, reason: "load" }
    : { type: "failed", callId: request.callId, reason: "recognition" };

export function createRestartingWorker(createThread: () => WorkerThread): CallWorker {
  let thread: WorkerThread | null = null;
  /** Поток уже отвечал, значит, модели в нём загружены. */
  let isWarm = false;
  /** Поток отвечает строго по очереди, поэтому ответ всегда относится к первому из списка. */
  let unanswered: readonly Sent[] = [];
  let watchdog: ReturnType<typeof setTimeout> | undefined;

  const worker: CallWorker = {
    onmessage: null,
    postMessage: (request) => (request.type === "forget" ? forget() : post({ request, isSilent: false, isRetry: false })),
  };
  const forward = (data: WorkerResponse) => worker.onmessage?.({ data } as MessageEvent<WorkerResponse>);

  function start(): WorkerThread {
    const started = createThread();
    const crash = () => {
      if (started === thread) replace(null);
    };
    started.onmessage = ({ data }) => {
      if (started === thread) receive(data);
    };
    started.onerror = crash;
    started.onmessageerror = crash;
    thread = started;
    isWarm = false;
    return started;
  }

  /** Отсчёт молчания начинается заново с каждым сообщением потока. */
  function watch(): void {
    clearTimeout(watchdog);
    if (unanswered.length === 0) return;
    const isLoading = !isWarm || unanswered[0].request.type === "load";
    watchdog = setTimeout(() => replace(null), isLoading ? LOAD_SILENCE_MS : ANSWER_SILENCE_MS);
  }

  function post(sent: Sent): void {
    unanswered = [...unanswered, sent];
    try {
      const target = thread ?? start();
      if (unanswered.length === 1) watch(); // после start: новому потоку ещё загружать модели
      target.postMessage(sent.request);
    } catch {
      refuse(sent); // браузер не дал создать поток или передать ему сообщение
    }
  }

  /** Сообщение не ушло. Уже принятые потоком реплики это не касается: он на них ещё ответит. */
  function refuse(sent: Sent): void {
    unanswered = unanswered.filter((other) => other !== sent);
    // Срок ответа на принятые реплики не продлевается: поток мог зависнуть
    if (unanswered.length === 0) {
      clearTimeout(watchdog);
      thread?.terminate();
      thread = null;
      forward({ type: "lost" });
      if (!sent.isRetry) return post({ ...sent, isRetry: true });
    }
    if (!sent.isSilent) forward(failureOf(sent.request));
  }

  function forget(): void {
    // Звук стёртого разговора в памяти не держим; место в очереди остаётся, поток на эти реплики ещё ответит
    unanswered = unanswered.map((sent) =>
      sent.request.type === "audio" ? { ...sent, isSilent: true, request: { ...sent.request, samples: new Float32Array(0) } }
      : sent.request.type === "text" ? { ...sent, isSilent: true, request: { ...sent.request, text: "" } }
      : sent,
    );
    try {
      thread?.postMessage({ type: "forget" });
    } catch {
      // Поток распознает лишнее, но на экран эти ответы уже не попадут
    }
  }

  function receive(data: WorkerResponse): void {
    // Наличие WebGPU проверяется до моделей: без него поток цел, и загруженное раньше в нём осталось
    if (data.type === "failed" && data.reason !== "no-webgpu") return replace(data);
    if (data.type === "progress") {
      watch();
      // Загрузка про запас экрану не видна
      return unanswered[0]?.isSilent ? undefined : forward(data);
    }
    if (data.type !== "failed") isWarm = true;
    const [answered, ...rest] = unanswered;
    unanswered = rest;
    watch();
    if (!answered) return;
    const { request, isSilent } = answered;
    if (!isSilent) return forward(data);
    if (data.type === "ready" && request.type === "load") forward({ type: "restored", language: request.language });
  }

  /** `failure: null` — поток упал или завис, не ответив. */
  function replace(failure: WorkerResponse | null): void {
    clearTimeout(watchdog);
    thread?.terminate();
    thread = null;
    const [failed, ...rest] = unanswered;
    unanswered = [];
    forward({ type: "lost" });
    if (!failed) return;

    const { request, isSilent, isRetry } = failed;
    const wanted = rest.filter((sent) => !sent.isSilent);
    const isLoad = request.type === "load";
    if (!failure && !isLoad && !isSilent && !isRetry) {
      // Поток мог упасть не из-за этой реплики, а в ней может быть «Стоп»
      return [{ ...failed, isRetry: true }, ...wanted].forEach(post);
    }
    wanted.forEach(post);
    // Модели загружаются заранее, чтобы следующая реплика не ждала; неудачная такая загрузка не повторяется сама.
    // После сбоя в примере модель речи не возвращается: это сотни мегабайт, а примеру она не нужна
    if (!isLoad && wanted.length === 0) {
      const language = request.type === "audio" ? request.language : null;
      post({ request: { type: "load", language }, isSilent: true, isRetry: false });
    }
    if (!isSilent) forward(failure ?? failureOf(request));
  }

  return worker;
}
