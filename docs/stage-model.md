# Scam stage model

Tells which stage a call has reached, whether to show "Stop", and what the caller is likely to do next.

## How it works

1. Each utterance becomes a 384-number meaning vector:
   [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) (MIT), 118 MB, runs locally.
2. Six small logistic regressions score it: contact, intimidation, isolation, demand for a code, for money, for access.
3. "Stop" appears when demand plus pressure reaches a threshold: 1.15 in Russian, 1.2 in Kazakh, 1.1 in English. Demand is the chance of at least one of the three demands,
   `1 − (1 − code)(1 − money)(1 − access)`; pressure is intimidation or isolation. Both are the highest so far in the call,
   so "Stop" may appear before any single stage reaches 0.5.
   A demand alone only gives a warning, because a real courier may also ask for a code.
4. The next move comes from a table of transitions between stages, and the kind of demand from the call so far.

Code: `src/lib/stages/`. Retrain and re-check: `npm run stages:train` (about 30 seconds, plus a one-time model download).

## Results

Five-fold cross-validation on 281 synthetic calls (1084 utterances). Whole scenarios are held out:
translations and close variants of one call always stay together, using the hand-made list in
`data/scenario-families.json`.

| Calls | "Stop" shown in scams | Not later than the first demand | False "Stop" in ordinary calls |
|---|---|---|---|
| Russian | 25 of 35 (71%) | 20 (57%) | 6 of 64 (9%) |
| Kazakh | 44 of 51 (86%) | 30 (59%) | 7 of 69 (10%) |
| English | 25 of 28 (89%) | 15 (54%) | 1 of 34 (3%) |
| All | 94 of 114 (82%) | 65 (57%) | 14 of 167 (8%) |
| Kazakh as heard, moderate noise | 46 of 51 (90%) | 34 (67%) | 5 of 69 (7%) |
| Kazakh as heard, strong noise | 42 of 51 (82%) | 30 (59%) | 6 of 69 (9%) |

These numbers come from Node. The browser computes slightly different vectors (cosine similarity 0.99 or higher). The same
fold models checked on browser vectors: Russian 25 of 35 and 6 of 64 false, Kazakh 42 of 51 and 6 of 69, English 25 of 28
and 1 of 34. A call close to the threshold can therefore end differently, so sample calls are checked in the browser.

One scam call (`ru-scam-017`) never reaches a demand. It stays in the total and is not counted as "not later".

| Utterance stage | Precision | Recall |
|---|---|---|
| contact | 79% | 74% |
| intimidation | 56% | 59% |
| isolation | 54% | 53% |
| demand for a code | 53% | 45% |
| demand for money | 57% | 57% |
| demand for access | 62% | 33% |

| Prediction | Correct | Always guessing the most common answer |
|---|---|---|
| next stage | 68% of 201 | 70% ("demand") |
| kind of the coming demand | 56% of 218 | 58% ("money") |

## Learning from recognition errors

Speech recognition makes mistakes, and the model was trained on clean text only. So the Kazakh utterances are also used
the way recognition heard them (`data/stages-heard.jsonl`). One split is too noisy to choose by, so variants were compared
on eight random regroupings of the same calls (a one-off script). "Stop" in scams / false "Stop", at the thresholds above:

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
Kazakh, averages over the same eight regroupings, heard with moderate noise:

| Threshold | "Stop" in scams | Not later than the first demand | False "Stop" |
|---|---|---|---|
| 1.1 | 92% | 72% | 14% |
| **1.2** | 86% | 66% | 10% |
| 1.3 | 79% | 58% | 8% |

Most scams that lose "Stop" still show "Be careful".

## Limits

- **Next-move prediction does not work yet**: slightly worse than a constant guess.
  It is also given only when the call already looks suspicious: 201 of 359 positions with a known next stage.
- **False alarms are frequent**: about one ordinary call in ten. The most stubborn ones are relatives warning each other
  about scammers, and real banks reporting a blocked payment.
- An earlier split kept only whole calls together. Translated scenarios then leaked between parts and the numbers
  looked better: 73% stopped not later than the first demand, 63% after the fix.
- Regrouping calls moves the results by several points, so small differences mean nothing on a set this size.
- The list of related scenarios was made by hand, so some similar calls may still be in different parts.
- All calls are synthetic. Recognition errors were tested with synthetic voices and artificial noise;
  real speech and interruptions were not tested.
- The approach and the thresholds were chosen on these same calls,
  so the numbers are somewhat optimistic.
- Calls in one language share authors and phrasing. The English set was written in one go by an AI assistant.
- Nine extra short calls, written after training: 3 of 4 scams caught (an English one with a remote access
  program was missed completely), 1 of 5 ordinary calls gave a false "Stop" (an airline about a cancelled flight).
  After the Kazakh threshold and the 40 new calls the airline gives only "Be careful"; the missed scam is still missed.
  The new calls were written after seeing these results, so this set is no longer an independent check.
