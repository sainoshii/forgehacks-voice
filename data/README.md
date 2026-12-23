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
| `text` | transcript; in multi-turn calls each turn starts with `— ` on its own line |

Only records marked for development in Qalqan are here. Its held-out sets (`challenge-*`) and the
records marked `holdout` are left out, so nothing trained in this project has seen them.

`train-3` and `train-4` were contributed by Anuar, a member of the Qalqan team, who agreed to their
use in this project, including fine-tuning on an external service. Texts were drafted with AI assistance.
