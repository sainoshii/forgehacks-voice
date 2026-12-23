# Scam stage model

Tells which stage a call has reached, whether to show "Stop", and what the caller is likely to do next.

## How it works

1. Each utterance becomes a 384-number meaning vector:
   [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) (MIT), 118 MB, runs locally.
2. Six small logistic regressions score it: contact, intimidation, isolation, demand for a code, for money, for access.
3. "Stop" appears when demand plus pressure reaches 1.1. Demand is the chance of at least one of the three demands,
   `1 − (1 − code)(1 − money)(1 − access)`; pressure is intimidation or isolation. Both are the highest so far in the call,
   so "Stop" may appear before any single stage reaches 0.5.
   A demand alone only gives a warning, because a real courier may also ask for a code.
4. The next move comes from a table of transitions between stages, and the kind of demand from the call so far.

Code: `src/lib/stages/`. Retrain and re-check: `npm run stages:train` (about 30 seconds, plus a one-time model download).

## Results

Five-fold cross-validation on 241 synthetic calls (957 utterances). Whole scenarios are held out:
translations and close variants of one call always stay together, using the hand-made list in
`data/scenario-families.json`.

| Calls | "Stop" shown in scams | Not later than the first demand | False "Stop" in ordinary calls |
|---|---|---|---|
| Russian | 25 of 35 (71%) | 20 (57%) | 5 of 55 (9%) |
| Kazakh | 47 of 51 (92%) | 34 (67%) | 7 of 44 (16%) |
| English | 26 of 28 (93%) | 18 (64%) | 1 of 28 (4%) |
| All | 98 of 114 (86%) | 72 (63%) | 13 of 127 (10%) |

One scam call (`ru-scam-017`) never reaches a demand. It stays in the total and is not counted as "not later".

| Utterance stage | Precision | Recall |
|---|---|---|
| contact | 77% | 71% |
| intimidation | 61% | 61% |
| isolation | 64% | 60% |
| demand for a code | 59% | 45% |
| demand for money | 56% | 51% |
| demand for access | 58% | 29% |

| Prediction | Correct | Always guessing the most common answer |
|---|---|---|
| next stage | 72% of 197 | 73% ("demand") |
| kind of the coming demand | 56% of 218 | 58% ("money") |

## Limits

- **Next-move prediction does not work yet**: slightly worse than a constant guess.
  It is also given only when the call already looks suspicious: 197 of 359 positions with a known next stage.
- **False alarms are frequent**, most of all in Kazakh.
- An earlier split kept only whole calls together. Translated scenarios then leaked between parts and the numbers
  looked better: 73% stopped not later than the first demand, now 63%.
- Regrouping calls moves the results by several points, so small differences mean nothing on a set this size.
- The list of related scenarios was made by hand, so some similar calls may still be in different parts.
- All calls are synthetic. Real speech, recognition errors and interruptions were not tested.
- The approach and the 1.1 threshold were chosen on these same calls, before related scenarios were grouped,
  so the numbers are somewhat optimistic.
- Calls in one language share authors and phrasing. The English set was written in one go by an AI assistant.
- Nine extra short calls, written after training: 3 of 4 scams caught (an English one with a remote access
  program was missed completely), 1 of 5 ordinary calls gave a false "Stop" (an airline about a cancelled flight).
