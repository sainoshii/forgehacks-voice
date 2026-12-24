# Data

## `calls.jsonl`

149 phone call transcripts carried over from Qalqan. **All of them are synthetic**: they were written
for a hackathon and are not recordings of real calls. Names, numbers and codes are made up.

| | Scam | Ordinary |
|---|---|---|
| Kazakh | 51 | 44 |
| Russian | 35 | 19 |

| Field | Meaning |
|---|---|
| `id` | record id from Qalqan |
| `source` | Qalqan file it came from: `messages`, `train-2`, `train-3`, `train-4`, `train-5` |
| `lang` | `ru` or `kk` |
| `label` | `scam` or `legit` |
| `scamType` | scam scheme, `null` for ordinary calls |
| `text` | transcript; in multi-turn calls each turn starts with `— `, on its own line or, in four older records, within one line |

Only records marked for development in Qalqan are here. Its held-out sets (`challenge-*`) and the
records marked `holdout` are left out, so nothing trained in this project has seen them.

`train-3` and `train-4` were contributed by Anuar, a member of the Qalqan team, who agreed to their
use in this project, including fine-tuning on an external service. Texts were drafted with AI assistance.

## `calls-forgehacks.jsonl`

256 more synthetic calls written **during the hackathon** by an AI assistant (Claude Code), same fields,
`source` is `forgehacks`. Names, numbers and codes are made up.

| | Scam | Ordinary |
|---|---|---|
| Russian | 30 | 75 |
| Kazakh | 0 | 39 |
| English | 48 | 64 |

Ordinary calls include hard cases: a courier asking for a delivery code, a real bank, relatives asking for
money, someone retelling a scam call.

## `stages.jsonl`

Every call from both files split into 2038 utterances with a stage label. Labelled during the hackathon by the
AI assistant; 16 debatable labels are marked `disputed` and listed in [docs/disputed-labels.md](../docs/disputed-labels.md).

| Field | Meaning |
|---|---|
| `callId`, `index` | call and position of the utterance in it |
| `text` | utterance without the leading `— ` |
| `stages` | any of `contact`, `intimidation`, `isolation`, `demand_code`, `demand_money`, `demand_access`; empty for ordinary talk and the victim's replies. `demand_code` also covers passwords, card details and questions about account balances |
| `disputed` | `true` if the label is debatable |

## `stages-heard.jsonl`

The 547 Kazakh utterances as speech recognition (GigaAM) heard them, 1094 lines: each was read by a synthetic voice and
recognised twice, with `moderate` and `strong` artificial noise. Used only to train and check the stage model.
Fields: `callId` and `index` as in `stages.jsonl`, `noise`, `text`.

`scenario-families.json` lists calls known to be translations or close variants of each other. They are never split
between training and checking.

In ordinary calls only `contact` is used, even where someone asks for a code or money: the labels mark
what a scammer does, not single words.
