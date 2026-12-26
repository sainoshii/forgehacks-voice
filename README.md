# Sixth Digit

**A second pair of ears for phone scams.** Put a call on speaker next to your computer. Sixth Digit listens, shows
which stage of a scam the call has reached, and puts up a full-screen **Stop** when the caller clearly asks for a code,
or uses fear or secrecy to get money or access.

One-time codes usually have six digits. The goal is to stop you before you read out the sixth.

Built for ForgeHacks December 2026, track **AI + Cybersecurity**.

## Try it

1. Open **<https://sainoshii.github.io/forgehacks-voice/>** in a recent Chrome or Edge on a computer and choose **English**.
2. Press **Scam call**. The first time it downloads about 140 MB; the browser keeps it for later. Then the call starts
   by itself: "Be careful" appears after about 16 seconds and "Stop" after about 32.
3. Press **Show the call**. The call ends after about 40 seconds. Then press **New call** and **Ordinary call** to see
   a call that should not raise an alarm.

Sample calls are fed in as text, so they show everything except speech recognition. To test that too, wait for the call
to end, press **New call** and **Prepare**, which downloads about 570 MB more, then **Start listening**. Talk, or play a
call from a phone on speaker. Listening to English or Russian calls needs WebGPU; the sample calls do not.

To run it on your own computer, install Node.js 22.12+, 24 or 26+, run these commands and open <http://localhost:5180>:

```bash
npm install
npm run dev
```

## What you see

- **Transcript** of the call, with numbers hidden, so a code is less likely to be seen on the screen.
- **Scam stage**: contact → fear → isolation → demand.
- **Alarm level**: no warning signs, "Be careful", or "Stop" with three things to do now.
- **The reason**: the utterance that raised the alarm is highlighted and quoted.
- **What often comes next** in scams like this. This is a hint, [not a reliable forecast](#limits).

## How it works

Everything runs in the browser. There is no server.

```mermaid
flowchart TD
    phone["Phone on speaker"] -- "sound" --> cut["Microphone<br/>cut at pauses"]
    cut --> asr["Speech to text<br/>Whisper on GPU<br/>Kazakh: GigaAM on CPU"]
    asr --> embed["Meaning of the utterance<br/>multilingual-e5-small"]
    asr --> hide["Hide all numbers"]
    hide --> transcript["Transcript on screen"]
    embed --> stages["Six small classifiers<br/>contact, fear, isolation,<br/>code, money, access"]
    stages --> rule{{"Demand and pressure<br/>close together,<br/>or a clear request for a code"}}
    rule -- "no signs" --> calm["No warning signs"]
    rule -- "some signs" --> warning["Be careful"]
    rule -- "strong signs" --> stop["STOP: hang up now"]
```

**Why demand *and* pressure.** Honest callers also talk about payments. What gives a scam away is a demand combined with
fear ("someone is in your account") or isolation ("don't tell anyone"). A demand for money or access alone only gives
"Be careful". A clear request for a code, a password or card details is different: many scammers ask politely, and what you said cannot
be taken back, so it gives "Stop" by itself. The price is that a real courier asking for a delivery code can trigger "Stop" too.

**What we trained.** The big models are ready-made and open: Whisper large-v3-turbo for English and Russian speech,
GigaAM for Kazakh speech, multilingual-e5-small for meaning. The stage classifiers are ours: six logistic regressions
trained on 2038 labelled utterances from 405 synthetic calls. They are small enough to retrain and check on a laptop in about a minute and a half.
"Stop" thresholds are set per language.

**Speed.** An utterance ends after a 0.7-second pause. Recognizing it takes about 1.1 seconds in English on an Apple
M5.

## Results

Five-fold cross-validation. Known translations and close variants of a call are kept in the same fold, so that the
model is not checked on a rewording of a call it was trained on. The list is made by hand and may miss some.

| Calls | "Stop" shown in scams | Shown by the first demand | False "Stop" in ordinary calls |
|---|---|---|---|
| **English** | 46 of 48 (96%) | 30 of 48 (63%) | 10 of 64 (16%) |
| Russian | 55 of 65 (85%) | 48 of 65 (74%) | 13 of 94 (14%) |
| Kazakh | 46 of 51 (90%) | 36 of 51 (71%) | 7 of 83 (8%) |

This is one way to split the calls, and another split moves the numbers by several points. On average over eight splits, "Stop"
is shown in 92% of English, 81% of Russian and 81% of Kazakh scams, and wrongly in 9%, 12% and 10% of ordinary calls.

"By the first demand" means the model decided on "Stop" at the sentence with the first demand, or earlier. In the other calls
it came later or not at all. This is measured on text: the time to recognize speech and show the warning is not included.

These calls are synthetic, and the rule and thresholds were chosen on the same set, so expect real calls to be harder.

**On calls we did not write**, as text and kept out of training: "Stop" in 7 of 10 conversations with phone scammers
from YouTube, but only in 11 of 49 recorded robocalls. Retraining after reading other calls from the same two sets did not
improve these numbers.

Details:
[stage model](docs/stage-model.md), [speech recognition](docs/asr-check.md).

## Beyond English

Phone scams follow similar scripts in many languages, but speech models do not work equally well in all of them.
Kazakh was our test of that. With moderate noise Whisper got 54% of Kazakh words wrong, so for Kazakh the app switches
to another open model, GigaAM, with 16%. The stage model is shared by all three languages and was also trained on
Kazakh text with the mistakes that recognition makes. Adding a language takes a speech model that handles it, labelled
calls and a "Stop" threshold.

## Privacy

- Sound and text are processed in the browser tab and never sent anywhere. The call is kept only in memory.
- The network is used to download the page, the models (Hugging Face) and the runtime that executes them (jsDelivr).
- All digits and clear number words are hidden on screen, in all three languages.
  Known gaps: Kazakh numbers in Latin script, ordinals ("third"), and lone ambiguous words such as "one".

## Limits

- **Hardly tested on real calls.** Only transcripts, see above. Recognition was checked on clean recordings of people reading and on synthetic
  voices with added noise. With a live phone on speaker we have only tried one short demo call, played by a computer voice.
- **It misses scams and raises false alarms.** See the table above. The screen says that the app can be wrong.
- **The next move is not really predicted.** Our forecast is no better than always giving the most common answer.
  An attempt to improve it looked successful until a review found that training examples shared pretexts with the test calls.
  Without them the gain disappeared, so we dropped it and labelled the block "What often comes next".
- **Tested on one computer**: Apple M5, Chromium. Weaker machines and other browsers were not measured.

## What existed before the hackathon

Sixth Digit reuses parts of Qalqan, our entry to ITU Hackathon 2026 (November 2026). Qalqan analysed finished text
messages. It had no audio, no speech recognition and no call stages.

| Copied from Qalqan | Used for |
|---|---|
| 149 synthetic call transcripts in Russian and Kazakh (`data/calls.jsonl`) | training the stage model |
| Text normalisation, scam signal rules, number masking, shared types, with their tests (`src/lib/detector/`, `src/lib/privacy.ts`, `src/lib/domain.ts`) | kept and tested, but not used by the live call screen |

Everything else was made during the hackathon (from 20 December 2026): live audio, speech recognition in the browser,
the stage model and its labels, 256 more calls including all the English ones, number hiding for speech, and the call
screen. Qalqan's trained weights and its held-out test sets are not included.

## Development

```bash
npm run check          # lint, types and tests
npm run build          # static site in dist/
npm run stages:train   # retrain and re-check the stage model, downloads 135 MB once
```

GitHub runs the check and the build on every push and publishes `main` as the site.

| Path | Contents |
|---|---|
| `src/lib/call/` | microphone, utterance splitting, model worker, call state, texts in three languages |
| `src/lib/stages/` | stage classifiers, "Stop" decision, trained weights |
| `src/lib/transcript/` | hiding numbers |
| `src/ui/` | call screen (React) |
| `data/` | synthetic calls and labels, described in [data/README.md](data/README.md) |

## Credits

- [Whisper](https://github.com/openai/whisper) by OpenAI, ONNX build by
  [onnx-community](https://huggingface.co/onnx-community/whisper-large-v3-turbo)
- [GigaAM Multilingual](https://huggingface.co/ai-sage/GigaAM-Multilingual) by ai-sage, MIT, ONNX build by
  [istupakov](https://huggingface.co/istupakov/gigaam-multilingual-ctc-onnx)
- [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) by Microsoft, MIT, ONNX build by
  [Xenova](https://huggingface.co/Xenova/multilingual-e5-small)
- [Transformers.js](https://github.com/huggingface/transformers.js) by Hugging Face, Apache 2.0, and
  [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) by Microsoft, MIT
- [FLEURS](https://huggingface.co/datasets/google/fleurs) by Google, CC BY 4.0: test clips, not redistributed here
- [youtube-scam-conversations](https://huggingface.co/datasets/BothBosu/youtube-scam-conversations) by BothBosu,
  Apache 2.0, and the [Robocall audio dataset](https://github.com/wspr-ncsu/robocall-audio-dataset) by NC State University,
  CC BY-ND 4.0: transcripts for testing, not redistributed here
- Russian and Kazakh calls from Qalqan: written by the Qalqan team with AI assistance;
  Anuar contributed the `train-3` and `train-4` sets and agreed to their use here
- AI coding assistants: Claude Code (code, extra calls and stage labels), Codex (call screen design and code review)
