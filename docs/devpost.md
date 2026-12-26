# Devpost submission

Texts for each field of the ForgeHacks December 2026 form, ready to paste.

## Project name

```text
Sixth Digit
```

## Elevator pitch

```text
Put a suspicious call on speaker. Sixth Digit listens in your browser, shows the scam stage, and can warn you to hang up when it detects a code request or pressure to give money or access.
```

## About the project

```markdown
## Inspiration

One-time codes usually have six digits. A phone scammer can do everything else alone, but needs you to read those digits out. The whole call is built to get you there: a calm introduction, then fear, then "don't tell anyone", then the demand.

The FBI received more than 5,100 complaints about account takeover fraud between January and November 2025, with losses above $262 million. Criminals pose as bank or support staff and talk people into giving away passwords and one-time codes ([FBI alert](https://www.ic3.gov/PSA/2025/PSA251125)).

In November I worked with a team on Qalqan, which checks suspicious text messages after they arrive. A call is harder: there is nothing to paste into a checker, and the person under pressure has no time to think. I wanted something that listens along and says "stop" while there is still time.

## What it does

You put the call on speaker next to your computer. Sixth Digit:

- writes a live transcript with the numbers hidden, so a code is less likely to be seen on the screen;
- shows the stage of the scam: contact, fear, isolation, demand;
- says "Be careful" when it sees signs of pressure or a demand;
- fills the screen with **"Stop. Hang up now."** when a demand for money or access comes together with pressure, or when the caller clearly asks for a code, a password or card details, and quotes the sentence that triggered it.

It is made for people who get these calls and for families who worry about them. Some phones already have built-in scam detection for calls. Sixth Digit is a web page that sits next to the phone, so it does not depend on the phone model, and it shows why it raised the alarm.

Sound and text never leave the browser. There is no server and no account.

## How I built it

1. The browser cuts microphone sound into utterances at pauses.
2. A speech model turns each utterance into text: Whisper large-v3-turbo on the GPU for English and Russian, GigaAM on the CPU for Kazakh.
3. multilingual-e5-small turns the text into a vector of its meaning.
4. Six small classifiers that I trained for this project score it: contact, fear, isolation, and a demand for a code, money or access.
5. A rule looks at sentences that are close together. A demand for money or access alone gives only "Be careful", because honest callers talk about payments too. Together with fear or isolation it gives "Stop". A clear request for a code, a password or card details gives "Stop" by itself, because what you said cannot be taken back.

The classifiers are logistic regressions trained on 2,038 labelled utterances from 405 synthetic calls. The app is written in TypeScript and React and runs the models with Transformers.js and ONNX Runtime Web.

## Results

In five-fold cross-validation on synthetic English calls, "Stop" appeared in 46 of 48 scams and, wrongly, in 10 of 64 ordinary calls. On average over eight ways to split the calls, that is 92% and 9%. In 30 of the 48 the model decided on "Stop" no later than the first demand. This is measured on text, without the time for speech recognition. Russian and Kazakh results are in the README.

I also tested it on transcripts I did not write and kept out of training. "Stop" appeared in 7 of 10 conversations with phone scammers from YouTube, but only in 11 of 49 recorded robocalls. Retraining after reading other calls from the same sets did not improve this.

## Challenges

**Results that were too good.** Twice my numbers looked better than they were. First, translations of the same scam ended up in both training and test calls. Once I kept related calls together, the share of scams stopped by the first demand fell from 73% to 63%. Later I tried to predict the caller's next move, and it seemed to beat a constant guess. A review showed that my new training examples shared their stories with the test calls. Without them the gain was gone, so I dropped it. The screen now shows only "What often comes next".

**Hiding codes.** I first tried to hide only the numbers that looked like codes. Every review found new phrases that slipped through. Now the app hides every digit and every number word it recognizes. Some spoken forms still get through; the README lists the known gaps.

**Speech models are not equal across languages.** With moderate noise Whisper got 54% of Kazakh words wrong. GigaAM got 16%, but Transformers.js does not support it, so the app has its own sound processing and decoding for it.

## What I learned

How you split the data can matter more than the model. I also learned to give a warning its reason: "Stop" is easier to trust when you can see the sentence that caused it.

## Limits

All training calls are synthetic, and all the English ones were written by an AI assistant. Outside calls were tested only as text, not as live sound. In long ordinary calls false alarms are more frequent. It can miss a scam and it can raise a false alarm, and the screen says so. Sample calls need a download of about 140 MB. Listening to a real call needs a computer with a recent Chrome or Edge and about 700 MB, or 360 MB for Kazakh. English and Russian also need WebGPU.

## What's next

Measure it on live human speech over a real phone speaker (so far only one short demo call with a computer voice was tried that way), collect calls written by people who have not seen the model, and make the models small enough to run on a phone.
```

## Built with

```text
typescript, react, vite, webgpu, webassembly, web-audio-api, transformers.js, onnx-runtime, whisper, gigaam, multilingual-e5, logistic-regression, speech-recognition, nlp, machine-learning, hugging-face, vitest, claude-code, codex
```

## Try it out links

```text
https://sainoshii.github.io/forgehacks-voice/
https://github.com/sainoshii/forgehacks-voice
```

## Thumbnail and image gallery

`npx tsx video/gallery.ts` makes the images and saves them to `notes/gallery`. The thumbnail is `cover.png`, the rest go to the gallery in this order:

| File | Caption |
|---|---|
| `1-stop.png` | The caller asks for a code and the whole screen says stop. It quotes the sentence that triggered the warning. |
| `2-be-careful.png` | Shortly before that: the stages reached so far, what often comes next, and the sentence where suspicion started. |
| `3-start.png` | The start screen. One click plays a sample call, without a microphone or an account. |
| `4-how-it-decides.png` | Speech becomes text, then meaning. Six classifiers trained for this project look for contact, pressure and a demand. |

## Which track are you submitting to?

AI + Cybersecurity

## How does your project use AI?

```text
Three kinds of models work together, all inside the browser. Speech recognition (Whisper large-v3-turbo, or GigaAM for Kazakh) turns the call into text. A sentence embedding model (multilingual-e5-small) turns each utterance into a vector of its meaning. Six classifiers that I trained during the hackathon on 2,038 labelled utterances decide whether the caller is making contact, frightening, isolating, or demanding a code, money or access. The app combines the scores of nearby utterances to choose between no warning, "Be careful" and "Stop". No cloud AI service is called. I also used AI coding assistants: Claude Code for code, synthetic calls and labels, and Codex for the screen design and code review.
```

## Did you build on an existing project? If so, what did you add during the hackathon?

```text
Yes, partly. Sixth Digit reuses parts of Qalqan (https://github.com/sainoshii/qalqan), a team entry to ITU Hackathon 2026 in November. Qalqan analysed finished text messages and had no audio, no speech recognition and no call stages.

Taken from Qalqan: 149 synthetic Russian and Kazakh call transcripts, used for training (a teammate who wrote part of them agreed to this), and a small text-analysis library with its tests, which the live call screen does not use.

Added during the hackathon: live microphone audio, speech recognition in the browser, the scam stage model with its labels and evaluation, 256 more synthetic calls including all the English ones, hiding of spoken numbers, the "Stop" logic and the whole call screen.
```
