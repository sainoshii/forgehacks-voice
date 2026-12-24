import { COPY } from "@/lib/call/copy";
import { errorFor, isLoadingFor, isLoadingSample, statusFor } from "@/lib/call/engine";
import { SAMPLE_CALLS } from "@/lib/call/samples";
import type { ScreenProps } from "./CallScreen";
import { CallError, Icon } from "./Icon";

const devices = <img className="devices" src="./speakerphone.svg" width="640" height="540" alt="" />;

function Loading({ state, language }: ScreenProps) {
  const copy = COPY[language];
  const sample = isLoadingSample(state);
  const title = sample ? copy.loadingSample.title : copy.status.loading;
  const showSize = sample || isLoadingFor(state, language);

  return (
    <div className={sample ? "setup preparing-sample" : "setup"}>
      <div>
        <h1>{title}</h1>
        <p className="instruction">{sample ? copy.loadingSample.hint : copy.howTo}</p>
        <div className="loading" aria-busy="true">
          <progress max={1} value={state.progress} aria-label={title} />
          <span className="spinner" aria-hidden="true" />
        </div>
        {showSize && <p className="download-note">{sample ? copy.sampleNote : copy.downloadNote}</p>}
      </div>
      {!sample && devices}
    </div>
  );
}

export function Setup(props: ScreenProps) {
  const { state, engine, language } = props;
  const copy = COPY[language];
  const error = errorFor(state, language);
  const status = statusFor(state, language);
  if (status === "loading") return <Loading {...props} />;

  const sampleError = error === "load" && state.loadedFor === null;
  const alert = error && <CallError message={copy.errors[error]} />;
  const calls = SAMPLE_CALLS[language];
  const noteId = state.isSampleReady ? undefined : "sample-download";
  const samples = (
    <section className="samples" aria-labelledby="sample-title">
      <h2 id="sample-title">{copy.trySample}</h2>
      {sampleError && alert}
      <div>
        <button className={status === "idle" ? "primary" : undefined} aria-describedby={noteId}
          onClick={() => engine.startSample(language, calls.scam)}>
          <Icon name="play" />{copy.sampleScam}
        </button>
        <button aria-describedby={noteId} onClick={() => engine.startSample(language, calls.ordinary)}>
          <Icon name="play" />{copy.sampleOrdinary}
        </button>
      </div>
      {noteId && <p className="download-note" id={noteId}>{copy.sampleNote}</p>}
    </section>
  );

  if (status === "ready") {
    return (
      <div className="setup">
        <div>
          <h1>{copy.status.ready}</h1>
          <p className="instruction">{copy.howTo}</p>
          {alert}
          <button className="primary listen" onClick={() => void engine.startMicrophone(language)}>
            <Icon name="mic" />{copy.listen}
          </button>
          {samples}
        </div>
        {devices}
      </div>
    );
  }

  return (
    <div className="setup idle">
      <div>
        <h1>{copy.tagline}</h1>
        {samples}
        <section className="live" aria-labelledby="live-title">
          <h2 id="live-title">{copy.listenLive}</h2>
          <p className="instruction">{copy.howTo}</p>
          {!sampleError && alert}
          <div>
            <button onClick={() => engine.load(language)} aria-describedby="download">
              <Icon name="download" />{copy.loadModels}
            </button>
            <p className="download-note" id="download">{copy.downloadNote}</p>
          </div>
        </section>
      </div>
      {devices}
    </div>
  );
}
