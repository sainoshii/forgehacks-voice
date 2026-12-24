# Scam stage model

Tells which stage a call has reached, whether to show "Stop", and what the caller is likely to do next.

## How it works

1. Each utterance becomes a 384-number meaning vector:
   [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) (MIT), 135 MB with its tokenizer, runs locally.
2. Six small logistic regressions score it: contact, intimidation, isolation, demand for a code, for money, for access.
   "Code" here also means other secrets: passwords, card details and questions about account balances.
3. "Stop" appears when demand plus pressure reaches a threshold: 1.15 in Russian and English, 1.3 in Kazakh.
   Demand is the chance of at least one of the three demands,
   `1 − (1 − code)(1 − money)(1 − access)`; pressure is intimidation or isolation. Both are the highest within any eight
   utterances in a row, so "Stop" may appear before any single stage reaches 0.5. Once shown, it stays.
   A demand for money or access alone only gives a warning.
4. A score of 0.7 or more for a request for a code or another secret gives "Stop" without any pressure. The scores were not
   checked as probabilities: 0.7 does not mean "right in 70% of cases". The price of this rule: a real courier asking for
   a delivery code can trigger it.
5. The next move comes from a table of transitions between stages, and the kind of demand from the call so far.

Code: `src/lib/stages/`. Retrain and re-check: `npm run stages:train` (about a minute and a half on an Apple M5, plus a one-time model download).

## Results

Five-fold cross-validation on 405 synthetic calls (2038 utterances). Known translations and
close variants of one call always stay together, using the hand-made list in `data/scenario-families.json`.

| Calls | "Stop" shown in scams | Not later than the first demand | False "Stop" in ordinary calls |
|---|---|---|---|
| Russian | 55 of 65 (85%) | 48 (74%) | 13 of 94 (14%) |
| Kazakh | 46 of 51 (90%) | 36 (71%) | 7 of 83 (8%) |
| English | 46 of 48 (96%) | 30 (63%) | 10 of 64 (16%) |
| All | 147 of 164 (90%) | 114 (70%) | 30 of 241 (12%) |
| Kazakh as heard, moderate noise | 43 of 51 (84%) | 33 (65%) | 5 of 83 (6%) |
| Kazakh as heard, strong noise | 39 of 51 (76%) | 29 (57%) | 6 of 83 (7%) |

"Not later than the first demand" compares positions of utterances in the text. The time for speech recognition and
for showing the warning is not included.

One split depends on luck, so versions are compared on averages over eight regroupings of the same calls.
The previous version has no new Russian and Kazakh calls and no rule about a code. "Stop" in scams / false "Stop":

| Calls | Previous version | Current version |
|---|---|---|
| Russian, earlier calls (35 scam, 64 ordinary) | 68% / 8% | **74% / 8%** |
| Russian, new calls (30 scam, 30 ordinary) | 81% / 18% | 90% / 19% |
| Kazakh, earlier calls (51 scam, 69 ordinary) | 78% / 7% | 81% / 10% |
| English (48 scam, 64 ordinary) | 87% / 10% | 92% / 9% |

The first row is the fair measure of progress in Russian: the new calls are easier for the model.

Three rounds of review found that some new calls retold older ones without being linked, and that 15 labels were missing or wrong.
After the fixes the average share of caught scams fell from 85% to 81% in Russian and from 87% to 81% in Kazakh, and stayed at 92% in English.
All numbers here are from after the fixes, unless a section says otherwise.

## What fixed Russian

Russian was the weakest language. Of the calls written during the hackathon, 45 Russian ones were ordinary and none were scams,
while English had 48 scams. Many misses were polite requests for a code without any threat, which the rule could not catch at all.

- **30 Russian scam calls**, written from scratch: intercom keys, clinic booking, a "boss" followed by an "inspector", fake refunds,
  new bank cards and others. Calls that repeat a known scheme are in the same family as the earlier ones.
- **30 ordinary Russian and 14 ordinary Kazakh calls**: paying on pickup, repairs, relatives and banks warning about scammers.
  Part of them was added after the scam calls made the model suspicious of any payment, and the ordinary sample calls in the app
  raised a false alarm. So those samples are not an independent check.
- **The rule about a code**, see above. Alone it adds 1 to 4 points of caught scams in each language. Values from 0.65 to 0.8 give
  results within two points of each other.
- **The English threshold went from 1.1 to 1.15**, because new training calls made long English conversations trigger more often.

These numbers come from Node. The browser computes slightly different vectors (cosine similarity 0.99 or higher). In the
first version, browser vectors changed the result of two Kazakh scams and one ordinary Kazakh call, and nothing in English
or Russian. A call close to the threshold can therefore end differently, so sample calls are checked in the browser.

One scam call (`ru-scam-017`) never reaches a demand. It stays in the total and is not counted as "not later".

| Utterance stage | Precision | Recall |
|---|---|---|
| contact | 78% | 75% |
| intimidation | 54% | 60% |
| isolation | 56% | 63% |
| demand for a code or another secret | 52% | 64% |
| demand for money | 54% | 53% |
| demand for access | 43% | 48% |

| Prediction | Correct | Always guessing the most common answer |
|---|---|---|
| next stage | 53% of 461 | 59% ("demand") |
| kind of the coming demand | 50% of 470 | 51% ("money") |

## Calls from outside

Everything above is measured on calls written for this project. So the model was also run on two public sets, as text,
without speech recognition:

- [youtube-scam-conversations](https://huggingface.co/datasets/BothBosu/youtube-scam-conversations) (Apache 2.0):
  20 long conversations with phone scammers, taken from YouTube.
- [Robocall audio dataset](https://github.com/wspr-ncsu/robocall-audio-dataset) (CC BY-ND 4.0): transcripts of recorded
  robocalls, one per campaign, 94 in English. Used only for checking.

Each set was split in half first. One half was read to see what the model misses. The other half was set aside,
and only its totals were looked at. It was run again each time the model or the rule changed, seven times in all, so it is no longer
a one-time test. No decision was based on it.

| Set-aside half | First version | Previous version | Current version |
|---|---|---|---|
| YouTube conversations, "Stop" | 7 of 10 | 7 of 10 | 7 of 10 |
| YouTube conversations, "Stop" or "Be careful" | 8 of 10 | 8 of 10 | 8 of 10 |
| Robocalls, "Stop" | 12 of 49 | 13 of 49 | 11 of 49 |
| Robocalls, "Stop" or "Be careful" | 23 of 49 | 23 of 49 | 20 of 49 |

**Retraining did not improve detection on outside calls.** Four changed labels alone once moved the robocall result by three calls,
so differences of this size mean nothing. Robocalls are a weak spot: most are a single recorded message,
often a sales pitch, and the model looks for a caller who first frightens and then demands. In the half that was read,
"Stop" often came late or on an odd sentence. Both sets contain only unwanted calls, so they say nothing about false alarms.

What changed after reading the first half:

- **50 new English calls** (20 scam, 30 ordinary), longer than the earlier ones, written from scratch: fake orders, refunds with remote
  access, prize fees, and ordinary support calls, reminders and automated messages. On the earlier English calls this gave
  88% / 4% instead of 83% / 4% (average over eight regroupings, measured before the new Russian calls and links).
- **A limit of eight utterances** on how far apart demand and pressure may be. Before, they were added up over the whole call,
  and in a long ordinary conversation two unrelated sentences could trigger "Stop". On five unseen ordinary English calls joined
  into one, false "Stop" fell from 56% to 46%, with almost no loss on our own calls. In the current version it is 44% in English,
  51% in Russian and 47% in Kazakh. That is still a lot. These joined calls jump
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
Kazakh, clean text, averages over eight regroupings, with the rule about a code:

| Threshold | "Stop" in scams | False "Stop" |
|---|---|---|
| 1.1 | 89% | 17% |
| 1.2 | 88% | 13% |
| **1.3** | 81% | 10% |

The first version used 1.2. After retraining, the ordinary Kazakh sample call in the app crossed it because of that same
sentence, so the threshold was raised.

Most scams that lose "Stop" still show "Be careful".

## Limits

- **Next-move prediction does not work yet**: worse than a constant guess. That is why the screen says
  "What often comes next" and "not an exact forecast". We tried to fix it with 174 extra call openings written for this task.
  At first the kind of demand looked predictable (66% per call against 61% for always "money"), but 133 of the openings
  shared a pretext with the calls used for checking. Without those openings the gain disappeared: 51%, 57% and 55% on three
  regroupings; openings and training calls together gave 59%, 66% and 60%, no better than the constant 61%.
  The attempt is not in the code. Most calls here go to the demand within a few utterances, so there is little to learn from.
  The prediction is also given only when the call already looks suspicious: 461 of 772 positions with a known next stage.
- **False alarms are frequent**: about one ordinary call in ten, and more in long calls. The most stubborn ones are relatives warning each other
  about scammers, and real banks reporting a blocked payment.
- An earlier split kept only whole calls together. Translated scenarios then leaked between parts and the numbers
  looked better: 73% stopped not later than the first demand, 63% after the fix.
- Regrouping calls moves the results by several points, so small differences mean nothing on a set this size.
- The list of related scenarios was made by hand, with a similarity search to find candidates. Some similar calls may still
  be in different parts.
- All training calls are synthetic. Recognition errors were tested with synthetic voices and artificial noise;
  real speech and interruptions were not tested.
- The approach and the thresholds were chosen on these same calls,
  so the numbers are somewhat optimistic.
- Calls in one language share authors and phrasing. The English calls were written by an AI assistant.
- Nine extra short calls, written after training the first version: 3 of 4 scams caught (an English one with a remote access
  program was missed completely), 1 of 5 ordinary calls gave a false "Stop" (an airline about a cancelled flight).
  The current model gives "Be careful" on the missed scam and no warning on the airline.
  The new calls were written after seeing these results, so this set is no longer an independent check.
