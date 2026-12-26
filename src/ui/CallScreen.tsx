import { COPY } from "@/lib/call/copy";
import { isLoadingSample, statusFor, type CallEngine, type CallState } from "@/lib/call/engine";
import { CALL_LANGUAGES, type CallLanguage } from "@/lib/call/messages";
import { Conversation } from "./Conversation";
import { Icon } from "./Icon";
import { Setup } from "./Setup";

const appName = "Sixth Digit";

export interface ScreenProps {
  state: CallState;
  engine: CallEngine;
  language: CallLanguage;
  onLanguageChange?: (language: CallLanguage) => void;
}

export function CallScreen({ state, engine, language, onLanguageChange }: ScreenProps) {
  const copy = COPY[language];
  const inCall = state.status === "listening" || state.status === "finished";
  const loadingSample = isLoadingSample(state);
  const status = state.isOpening ? copy.openingMicrophone : copy.status[statusFor(state, language)];

  return (
    <div className="screen" lang={language}>
      <title>{appName}</title>
      <header>
        <div className="brand">
          <img src="./voice.svg" width="42" height="46" alt="" />
          {appName}
        </div>
        <div className="language">
          <Icon name="globe" />
          <select
            aria-label={copy.languageLabel}
            value={language}
            disabled={state.status === "listening" || loadingSample || !onLanguageChange}
            onChange={(event) => onLanguageChange?.(event.target.value as CallLanguage)}
          >
            {CALL_LANGUAGES.map((code) => (
              <option key={code} value={code} lang={code}>{COPY[code].languageName}</option>
            ))}
          </select>
          <Icon name="down" />
        </div>
      </header>
      <div className="sr-only" role="status" aria-atomic="true">
        {loadingSample ? copy.loadingSample.title : status}
      </div>
      <main>
        {inCall ? (
          <Conversation state={state} engine={engine} copy={copy} />
        ) : (
          <Setup state={state} engine={engine} language={language} />
        )}
      </main>
      <footer>
        <Icon name={inCall ? "info" : "lock"} />
        <p>{inCall ? copy.mistakes : copy.privacy}</p>
      </footer>
    </div>
  );
}
