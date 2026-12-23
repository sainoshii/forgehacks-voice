import { COPY } from "@/lib/call/copy";
import { errorFor, isLoadingFor, statusFor } from "@/lib/call/engine";
import { SAMPLE_CALLS } from "@/lib/call/samples";
import type { ScreenProps } from "./CallScreen";
import { CallError, Icon } from "./Icon";

export function Setup({ state, engine, language }: ScreenProps) {
  const copy = COPY[language];
  const samples = SAMPLE_CALLS[language];
  const { progress } = state;
  const error = errorFor(state, language);
  const status = statusFor(state, language);

  return (
    <div className="setup">
      <div>
        <h1>{status === "idle" ? copy.tagline : copy.status[status]}</h1>
        <p className="instruction">{copy.howTo}</p>
        {error && <CallError message={copy.errors[error]} />}
        {status === "ready" ? (
          <>
            <button className="primary" onClick={() => void engine.startMicrophone(language)}>
              <Icon name="mic" />{copy.listen}
            </button>
            <div className="samples">
              <h2>{copy.trySample}</h2>
              <div>
                <button onClick={() => engine.startSample(language, samples.scam)}>
                  <Icon name="play" />{copy.sampleScam}
                </button>
                <button onClick={() => engine.startSample(language, samples.ordinary)}>
                  <Icon name="play" />{copy.sampleOrdinary}
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            {status === "loading" ? (
              <div className="loading" aria-busy="true">
                <progress max={1} value={progress} aria-label={copy.status.loading} />
                <span className="spinner" aria-hidden="true" />
              </div>
            ) : (
              <button className="primary" onClick={() => engine.load(language)} aria-describedby="download">
                <Icon name="download" />{copy.loadModels}
              </button>
            )}
            {(status !== "loading" || isLoadingFor(state, language)) && <p id="download">{copy.downloadNote}</p>}
          </>
        )}
      </div>
      <img className="devices" src="./speakerphone.svg" width="640" height="540" alt="" />
    </div>
  );
}
