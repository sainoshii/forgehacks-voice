import { useLayoutEffect, useRef } from "react";
import type { Copy } from "@/lib/call/copy";
import type { CallEngine, CallState } from "@/lib/call/engine";
import { STAGES } from "@/lib/stages/types";
import { CallError, Icon } from "./Icon";
import { LevelSign, StopWarning } from "./StopWarning";
import { Transcript } from "./Transcript";

interface ConversationProps {
  state: CallState;
  engine: CallEngine;
  copy: Copy;
}

export function Conversation({ state, engine, copy }: ConversationProps) {
  const { status, isOpening, pending, view, error } = state;
  const { level, reached, nextMoves } = view.assessment;
  const finished = status === "finished";
  const heading = useRef<HTMLHeadingElement>(null);
  const stopLine = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    // После запуска примера его кнопка исчезает, а на узком экране заголовок может быть выше окна.
    if (document.activeElement === document.body) heading.current?.focus();
  }, []);

  return (
    <div className="conversation" data-level={isOpening ? "opening" : level}>
      <section className="signal">
        {/* Пока микрофон молчит, оценивать нечего: зелёная галочка обманула бы */}
        {isOpening ? <span className="sign"><Icon name="mic" /></span> : <LevelSign level={level} />}
        <div>
          {!isOpening && (
            <p className="call-status">
              <Icon name={finished ? "hangup" : "wave"} />{copy.status[status]}
            </p>
          )}
          <div aria-live="assertive" aria-atomic="true">
            <h1 ref={heading} tabIndex={-1}>{isOpening ? copy.openingMicrophone : copy.levels[level]}</h1>
            <p>{isOpening ? copy.howTo : copy.levelHints[level]}</p>
          </div>
        </div>
        <div className="actions">
          {level === "stop" && (
            <StopWarning copy={copy.stop} line={view.stoppedAt === null ? undefined : view.lines[view.stoppedAt]}
              onShowCall={() => stopLine.current?.scrollIntoView({ block: "center" })} />
          )}
          {/* Пока распознаются последние слова, в них ещё может быть «Стоп»: стирать разговор рано */}
          <button className={finished ? "primary" : "end"} disabled={finished && pending > 0}
            onClick={() => finished ? engine.reset() : engine.stop()}>
            <Icon name={finished ? "plus" : "hangup"} />
            {finished ? copy.newCall : copy.stopListening}
          </button>
        </div>
      </section>
      {error && <CallError message={finished && error === "recognition" ? copy.recognitionFinished : copy.errors[error]} />}
      <div className="details">
        <div className="analysis">
          <h2>{copy.stagesTitle}</h2>
          <ol className="stages" role="list">
            {STAGES.map((stage) => {
              const seen = reached.includes(stage);
              return (
                <li key={stage}>
                  <span role="checkbox" aria-readonly="true" aria-checked={seen}>
                    <span aria-hidden="true">{seen && <Icon name="check" />}</span>
                    {copy.stages[stage]}
                  </span>
                </li>
              );
            })}
          </ol>
          {!finished && nextMoves.length > 0 && (
            <section className="next">
              <h2>{copy.nextTitle}</h2>
              <ul>
                {nextMoves.slice(0, 2).map((move) => {
                  const key = move.step === "demand" ? move.demand : move.step;
                  return <li key={key}>{copy.next[key]}</li>;
                })}
              </ul>
              <p>{copy.nextNote}</p>
            </section>
          )}
        </div>
        <Transcript view={view} copy={copy} pending={pending > 0} stopRef={stopLine} />
      </div>
    </div>
  );
}
