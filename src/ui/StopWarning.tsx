import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Copy } from "@/lib/call/copy";
import type { AlertLevel } from "@/lib/stages/assess";

export function LevelSign({ level }: { level: AlertLevel }) {
  return (
    <svg className="sign" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
      {level === "calm" && (
        <>
          <circle cx="50" cy="50" r="48" />
          <path d="m26 51 16 16 32-35" fill="none" stroke="white" strokeWidth="10"
            strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {level === "warning" && (
        <>
          <path d="M42 10Q50-3 58 10L98 80Q104 94 89 94H11Q-4 94 2 80Z" />
          <path d="M50 35V58M50 75V76" stroke="white" strokeWidth="10" strokeLinecap="round" />
        </>
      )}
      {level === "stop" && (
        <>
          <path d="M30 2H70L98 30V70L70 98H30L2 70V30Z" />
          <path fill="var(--hand, white)" d="M30 53V30a5 5 0 0 1 10 0v16h2V21a5 5 0 0 1 10 0v25h2V25a5 5 0 0 1 10 0v23h2V35a5 5 0 0 1 10 0v25q0 23-22 23-12 0-20-10L18 53q-3-9 6-7Z" />
        </>
      )}
    </svg>
  );
}

// Компонент остаётся смонтированным до сброса звонка, в том числе после finished.
/**
 * Сколько видно реплику, прежде чем её закроет полный экран. Красная плашка «Стоп» появляется сразу,
 * а без этой задержки непонятно, на что приложение сработало.
 */
const NOTICE_MS = 2000;

interface StopWarningProps {
  copy: Copy["stop"];
  line?: string;
  /** Показать в разговоре реплику, на которой сработало предупреждение. */
  onShowCall: () => void;
}

export function StopWarning({ copy, line, onShowCall }: StopWarningProps) {
  const [screen, setScreen] = useState<"soon" | "open" | "closed">("soon");
  const dialog = useRef<HTMLDialogElement>(null);
  const reopen = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (screen !== "soon") return;
    const timer = setTimeout(() => setScreen("open"), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [screen]);

  useLayoutEffect(() => {
    if (screen !== "open") return;
    const element = dialog.current!;
    const previous = document.activeElement;
    const fallback = reopen.current;
    element.showModal();
    element.querySelector("h2")?.focus({ preventScroll: true });
    element.scrollTop = 0;
    return () => {
      element.close();
      if (!previous?.isConnected || previous === document.body) fallback?.focus({ preventScroll: true });
    };
  }, [screen]);

  const showCall = () => {
    onShowCall();
    setScreen("closed");
  };

  return (
    <>
      <button className="reopen" ref={reopen} style={{ visibility: screen === "soon" ? "hidden" : undefined }}
         onClick={() => setScreen("open")}>{copy.reopen}</button>
      <dialog ref={dialog} role="alertdialog" aria-labelledby="stop-title" aria-describedby="stop-steps"
        onCancel={(event) => {
          event.preventDefault();
          showCall();
        }}>
        <div className="warning">
          <div className="warning-title">
            <LevelSign level="stop" />
            <div>
              <h2 id="stop-title" tabIndex={-1}>{copy.title}</h2>
              <p>{copy.lead}</p>
            </div>
          </div>
          <ol id="stop-steps">
            {copy.steps.map((step) => <li key={step}>{step}</li>)}
          </ol>
          {line && (
            <figure>
              <figcaption>{copy.heard}</figcaption>
              <blockquote>{line}</blockquote>
            </figure>
          )}
          <button onClick={showCall}>{copy.showCall}</button>
        </div>
      </dialog>
    </>
  );
}
