# Scam stage model

Tells which stage a call has reached, whether to show "Stop", and what the caller is likely to do next.

## How it works

1. Each utterance becomes a 384-number meaning vector:
   [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) (MIT), 118 MB, runs locally.
2. Six small logistic regressions score it: contact, intimidation, isolation, demand for a code, for money, for access.
3. "Stop" appears when demand plus pressure reaches a threshold: 1.15 in Russian, 1.3 in Kazakh, 1.1 in English. Demand is the chance of at least one of the three demands,
   `1 − (1 − code)(1 − money)(1 − access)`; pressure is intimidation or isolation. Both are the highest within any eight
   utterances in a row, so "Stop" may appear before any single stage reaches 0.5. Once shown, it stays.
   A demand alone only gives a warning, because a real courier may also ask for a code.
4. The next move comes from a table of transitions between stages, and the kind of demand from the call so far.

Code: `src/lib/stages/`. Retrain and re-check: `npm run stages:train` (about 30 seconds, plus a one-time model download).

## Results

Five-fold cross-validation on 331 synthetic calls (1545 utterances). Whole scenarios are held out:
translations and close variants of one call always stay together, using the hand-made list in
`data/scenario-families.json`.

| Calls | "Stop" shown in scams | Not later than the first demand | False "Stop" in ordinary calls |
|---|---|---|---|
| Russian | 22 of 35 (63%) | 18 (51%) | 5 of 64 (8%) |
| Kazakh | 42 of 51 (82%) | 31 (61%) | 5 of 69 (7%) |
| English | 40 of 48 (83%) | 29 (60%) | 5 of 64 (8%) |
| All | 104 of 134 (78%) | 78 (58%) | 15 of 197 (8%) |
| Kazakh as heard, moderate noise | 42 of 51 (82%) | 31 (61%) | 6 of 69 (9%) |
| Kazakh as heard, strong noise | 40 of 51 (78%) | 28 (55%) | 6 of 69 (9%) |

"Not later than the first demand" compares positions of utterances in the text. The time for speech recognition and
for showing the warning is not included.

The first version had 50 fewer English calls and gave 25 of 28 and 1 of 34 in English. The 50 new calls are longer and harder,
so the two sets of numbers are not comparable. On average over eight regroupings, the current model gives 88% / 4% on
the earlier English calls and 92% / 15% on the new ones, 74% / 9% in Russian and 84% / 7% in Kazakh.

These numbers come from Node. The browser computes slightly different vectors (cosine similarity 0.99 or higher). In the
first version, browser vectors changed the result of two Kazakh scams and one ordinary Kazakh call, and nothing in English
or Russian. A call close to the threshold can therefore end differently, so sample calls are checked in the browser.

One scam call (`ru-scam-017`) never reaches a demand. It stays in the total and is not counted as "not later".

| Utterance stage | Precision | Recall |
|---|---|---|
| contact | 77% | 76% |
| intimidation | 56% | 63% |
| isolation | 56% | 61% |
| demand for a code | 55% | 42% |
| demand for money | 59% | 62% |
| demand for access | 61% | 46% |

| Prediction | Correct | Always guessing the most common answer |
|---|---|---|
| next stage | 63% of 328 | 65% ("demand") |
| kind of the coming demand | 50% of 327 | 52% ("money") |

## Calls from outside

Everything above is measured on calls written for this project. So the model was also run on two public sets, as text,
without speech recognition:

- [youtube-scam-conversations](https://huggingface.co/datasets/BothBosu/youtube-scam-conversations) (Apache 2.0):
  20 long conversations with phone scammers, taken from YouTube.
- [Robocall audio dataset](https://github.com/wspr-ncsu/robocall-audio-dataset) (CC BY-ND 4.0): transcripts of recorded
  robocalls, one per campaign, 94 in English. Used only for checking.

Each set was split in half first. One half was read to see what the model misses. The other half was set aside,
and only its totals were looked at. It was used twice: after the model and the rule were final, and again after a review found four
wrong labels in the new calls and the model was retrained.

| Set-aside half | First version | Before the label fix | Current version |
|---|---|---|---|
| YouTube conversations, "Stop" | 7 of 10 | 7 of 10 | 7 of 10 |
| YouTube conversations, "Stop" or "Be careful" | 8 of 10 | 8 of 10 | 8 of 10 |
| Robocalls, "Stop" | 12 of 49 | 10 of 49 | 13 of 49 |
| Robocalls, "Stop" or "Be careful" | 23 of 49 | 21 of 49 | 23 of 49 |

**Retraining did not clearly improve detection on outside calls.** Four changed labels alone moved the robocall result by three calls,
so a difference of one means nothing. Robocalls are a weak spot: most are a single recorded message,
often a sales pitch, and the model looks for a caller who first frightens and then demands. In the half that was read,
"Stop" often came late or on an odd sentence. Both sets contain only unwanted calls, so they say nothing about false alarms.

What changed after reading the first half:

- **50 new English calls** (20 scam, 30 ordinary), longer than the earlier ones, written from scratch: fake orders, refunds with remote
  access, prize fees, and ordinary support calls, reminders and automated messages. On the earlier English calls this gave
  88% / 4% instead of 83% / 4% (average over eight regroupings).
- **A limit of eight utterances** on how far apart demand and pressure may be. Before, they were added up over the whole call,
  and in a long ordinary conversation two unrelated sentences could trigger "Stop". On five unseen ordinary English calls joined
  into one, false "Stop" fell from 56% to 46%, with almost no loss on our own calls. That is still a lot. These joined calls jump
  between topics, so a real long call may behave differently.
- **Tried and dropped:** labelling the ten conversations that were read and training on them. On conversations the model had not seen,
  "Stop" fell from 65% to 51%.

## Learning from recognition errors

Speech recognition makes mistakes, and the model was trained on clean text only. So the Kazakh utterances are also used
the way recognition heard them (`data/stages-heard.jsonl`). One split is too noisy to choose by, so variants were compared
on eight random regroupings of the same calls (a one-off script). This was done on the first version, with a Kazakh threshold
of 1.2. "Stop" in scams / false "Stop":

| Text | Russian | Kazakh, clean training only | **Kazakh, with heard text** | English |
|---|---|---|---|---|
| clean | 74% / 9% | 87% / 11% | **87% / 11%** | 85% / 5% |
| heard, moderate noise | 70% / 11% | 70% / 7% | **86% / 10%** | 81% / 6% |
| heard, strong noise | 68% / 11% | 67% / 8% | **79% / 9%** | 76% / 6% |

Adding heard Russian text as well gave Russian almost nothing and made English worse (77% / 8% with moderate noise),
so it is not used. Fine-tuning the embedding model was tried too and was not better on most sets.

## Why the thresholds differ

With one threshold for all languages, ordinary Kazakh calls get a false "Stop" more often: "three thousand tenge, pay when
you pick it up" is almost enough. The thresholds keep false alarms at about one ordinary call in ten.
Kazakh, clean text, averages over eight regroupings:

| Threshold | "Stop" in scams | False "Stop" |
|---|---|---|
| 1.1 | 93% | 14% |
| 1.2 | 88% | 10% |
| **1.3** | 84% | 7% |

The first version used 1.2. After retraining, the ordinary Kazakh sample call in the app crossed it because of that same
sentence, so the threshold was raised.

Most scams that lose "Stop" still show "Be careful".

## Limits

- **Next-move prediction does not work yet**: slightly worse than a constant guess. That is why the screen says
  "What often comes next" and "not an exact forecast". We tried to fix it with 174 extra call openings written for this task.
  At first the kind of demand looked predictable (66% per call against 61% for always "money"), but 133 of the openings
  shared a pretext with the calls used for checking. Without those openings the gain disappeared: 51%, 57% and 55% on three
  regroupings; openings and training calls together gave 59%, 66% and 60%, no better than the constant 61%.
  The attempt is not in the code. Most calls here go to the demand within a few utterances, so there is little to learn from.
  The prediction is also given only when the call already looks suspicious: 328 of 543 positions with a known next stage.
- **False alarms are frequent**: about one ordinary call in ten, and more in long calls. The most stubborn ones are relatives warning each other
  about scammers, and real banks reporting a blocked payment.
- An earlier split kept only whole calls together. Translated scenarios then leaked between parts and the numbers
  looked better: 73% stopped not later than the first demand, 63% after the fix.
- Regrouping calls moves the results by several points, so small differences mean nothing on a set this size.
- The list of related scenarios was made by hand, so some similar calls may still be in different parts.
- All training calls are synthetic. Recognition errors were tested with synthetic voices and artificial noise;
  real speech and interruptions were not tested.
- The approach and the thresholds were chosen on these same calls,
  so the numbers are somewhat optimistic.
- Calls in one language share authors and phrasing. The English calls were written by an AI assistant.
- Nine extra short calls, written after training the first version: 3 of 4 scams caught (an English one with a remote access
  program was missed completely), 1 of 5 ordinary calls gave a false "Stop" (an airline about a cancelled flight).
  After the Kazakh threshold and the 40 new calls the airline gives only "Be careful"; the missed scam is still missed.
  The new calls were written after seeing these results, so this set is no longer an independent check.
