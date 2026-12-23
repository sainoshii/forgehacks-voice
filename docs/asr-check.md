# Speech recognition check (23 December 2026)

**Decision:** the live demo uses `onnx-community/whisper-large-v3-turbo` (`q4f16`, 563 MB) in the browser on WebGPU.
Kazakh stays in the plan, pending a check on a real voice over a speakerphone.

Clips: FLEURS test split, first 8 suitable clips per language by file name, up to 28 s.
Machine: Apple M5, 16 GB. Measured with `npm run asr:check` (Node, WebGPU).

| Model | Language | WER | CER | Time per clip |
|---|---|---|---|---|
| whisper-small q4 (299 MB) | Russian | 4.4% | 1.0% | 1.0 s |
| | English | 9.6% | 2.9% | 0.7 s |
| | Kazakh | 70.2% | 41.4% | 2.2 s |
| whisper-large-v3-turbo q4f16 (563 MB) | Russian | 2.5% | 0.3% | 1.1 s |
| | English | 5.1% | 2.0% | 1.0 s |
| | Kazakh | 18.5% | 4.0% | 1.4 s |

In the browser (Chromium 156, WebGPU), large-v3-turbo, 4 clips per language:
1.2 s per clip for Russian, 1.1 s for English, 1.6 s for Kazakh.

## Limits

- 8 clips per language is a small sample: the numbers pick a model, they do not describe its accuracy in general.
- FLEURS is clean read speech. A phone call over a speakerphone will be worse.
- Different spelling of numbers counts as an error («10 000» and «10 мың»), so Kazakh WER is somewhat overstated.
- Weaker computers were not measured.
