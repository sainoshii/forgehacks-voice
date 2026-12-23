# ForgeHacks Voice (working title)

Listens to a phone call on speaker, works out **which stage of a scam** it has reached, and warns
the person **before** they read out a code or send money.

Built for ForgeHacks December 2026, track **AI + Cybersecurity**. Work in progress.

## Status

- [x] Core carried over from our earlier project, with tests
- [x] Speech recognition checked in Russian, English and Kazakh: [results](docs/asr-check.md)
- [x] Numbers hidden in the on-screen transcript: all digits, and number words in three languages.
  Not covered: Kazakh numbers in Latin script, ordinals ("third"), collective forms ("двое"),
  a number word stuck to an ordinary word, ambiguous digits ("one") separated by other words
- [x] Scam stage detection and "Stop" decision: [results and limits](docs/stage-model.md)
- [ ] Next-move prediction: a first version exists, but it is no better than a constant guess
- [ ] Live call screen
- [ ] Demo and video

## Provenance: what existed before the hackathon

This is a new project that reuses a small text-analysis core from
[Qalqan](https://github.com/sainoshii/qalqan), our entry to ITU Hackathon 2026 (November 2026).
Qalqan analysed finished text messages. It had no audio, no speech recognition and no notion of call stages.

| Copied from Qalqan | Files |
|---|---|
| Text normalisation (Cyrillic, Latin, mixed scripts) | `src/lib/detector/normalize.ts`, `kk.ts` |
| Scam signal rules (Russian, Kazakh) | `src/lib/detector/rules.ts` |
| Masking of cards, codes, phones and ID numbers | `src/lib/privacy.ts` |
| Shared types (trimmed) | `src/lib/domain.ts` |
| 149 synthetic call transcripts (Russian, Kazakh), see [data/README.md](data/README.md) | `data/calls.jsonl` |
| Tests for the above | `tests/kk.test.ts`, `tests/privacy*.test.ts`, `tests/iin-amount-*.test.ts` |

Everything else in this repository was written during the hackathon (from 20 December 2026).
Qalqan's trained model weights and its held-out evaluation sets are **not** included.

## Run

Node.js 22.12+, 24 or 26+.

```bash
npm install
npm run check
```

Retrain and check the stage model (downloads 118 MB once):

```bash
npm run stages:train
```

Speech recognition check, on clips placed in `.cache/fleurs`:

```bash
npm run asr:check -- --model onnx-community/whisper-small --dtype q4 --clips 8
```

## Credits

- [Whisper](https://github.com/openai/whisper) by OpenAI, ONNX builds by
  [onnx-community](https://huggingface.co/onnx-community)
- [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) by Microsoft, MIT, ONNX build by
  [Xenova](https://huggingface.co/Xenova/multilingual-e5-small)
- [Transformers.js](https://github.com/huggingface/transformers.js) by Hugging Face, Apache 2.0
- [FLEURS](https://huggingface.co/datasets/google/fleurs) by Google, CC BY 4.0: test clips, not redistributed here
- Kazakh and Russian call transcripts from Qalqan: written by the Qalqan team with AI assistance;
  Anuar contributed the `train-3` and `train-4` sets and agreed to their use here
- AI coding assistants: Claude Code (code, extra calls and stage labels), Codex (code review)
