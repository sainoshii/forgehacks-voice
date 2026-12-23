import { memo, useLayoutEffect, useRef, type Ref } from "react";
import type { Copy } from "@/lib/call/copy";
import type { CallView } from "@/lib/call/session";
import { Icon } from "./Icon";

interface LineProps {
  text: string;
  /** Что сработало на этой реплике. */
  alert: "warning" | "stop" | null;
  labels: Copy["triggers"];
  stopRef: Ref<HTMLElement>;
}

const Line = memo(function Line({ text, alert, labels, stopRef }: LineProps) {
  if (!alert) return <li>{text}</li>;
  return (
    <li>
      <small>{labels[alert]}</small>
      {alert === "stop" ? <mark ref={stopRef}>{text}</mark> : <mark className="warned">{text}</mark>}
    </li>
  );
});

// Маскировка чисел может изменить и предыдущие строки. Сравниваем текст каждой.
type LinesProps = Pick<CallView, "lines" | "warnedAt" | "stoppedAt"> & Pick<LineProps, "labels" | "stopRef">;

const Lines = memo(function Lines({ lines, warnedAt, stoppedAt, labels, stopRef }: LinesProps) {
  return (
    <ol role="list">
      {lines.map((text, index) => (
        <Line key={index} text={text} labels={labels} stopRef={stopRef}
          alert={index === stoppedAt ? "stop" : index === warnedAt ? "warning" : null} />
      ))}
    </ol>
  );
});

interface TranscriptProps {
  view: CallView;
  copy: Copy;
  pending: boolean;
  /** Реплика, на которой сработал «Стоп». */
  stopRef: Ref<HTMLElement>;
}

export function Transcript({ view, copy, pending, stopRef }: TranscriptProps) {
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true);

  useLayoutEffect(() => {
    const element = box.current!;
    if (follow.current) element.scrollTop = element.scrollHeight;
  }, [view.lines]);

  return (
    <section className="transcript">
      <div className="transcript-header">
        <h2>{copy.transcript}</h2>
        <span role="status">
          {pending && <><span className="spinner" aria-hidden="true" />{copy.recognizing}</>}
        </span>
      </div>
      <div className="scroll" ref={box} tabIndex={0} role="region" aria-label={copy.transcript}
        onScroll={({ currentTarget }) => {
          const { scrollHeight, scrollTop, clientHeight } = currentTarget;
          follow.current = scrollHeight - scrollTop - clientHeight <= 2;
        }}>
        {view.lines.length
          ? <Lines lines={view.lines} warnedAt={view.warnedAt} stoppedAt={view.stoppedAt}
              labels={copy.triggers} stopRef={stopRef} />
          : <p className="empty">{copy.transcriptEmpty}</p>}
      </div>
      <p className="hidden-numbers"><Icon name="lock" />{copy.numbersHidden}</p>
    </section>
  );
}
