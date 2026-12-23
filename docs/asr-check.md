# Speech recognition check (23 December 2026)

**Decision:** both models run in the browser, and only the one the chosen language needs is downloaded.

- Russian and English: `onnx-community/whisper-large-v3-turbo` (`q4f16`, 563 MB, MIT) on WebGPU.
- Kazakh: [GigaAM Multilingual CTC 220M](https://huggingface.co/istupakov/gigaam-multilingual-ctc-onnx)
  (int8, 225 MB, MIT) on the CPU. On WebGPU the int8 model returns nonsense. See "Kazakh with noise" below.

A check on a real voice over a speakerphone is still to be done.

## Clean read speech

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

## Kazakh with noise

Our 1084 utterances (`data/stages.jsonl` before the last 50 English calls were added) were read by a synthetic voice, then background noise and echo were added.
Both models heard exactly the same audio. Word error rate:

| Language | Noise | Whisper large-v3-turbo | GigaAM |
|---|---|---|---|
| Kazakh, 489 utterances | moderate | 54% | **16%** |
| Kazakh, 489 utterances | strong | 95% | **30%** |
| Russian, 120 utterances | moderate | **4%** | 6% |
| English, 78 utterances | moderate | **3%** | 9% |

In the browser (one CPU thread, Apple M5) GigaAM takes about 0.2 s per second of speech.
It was compared with the reference Python implementation on 16 clips: 15 identical texts, one differs by a letter.

## Limits

- 8 clips per language is a small sample: the numbers pick a model, they do not describe its accuracy in general.
- FLEURS is clean read speech. A phone call over a speakerphone will be worse.
- Different spelling of numbers counts as an error («10 000» and «10 мың»), so Kazakh WER is somewhat overstated.
- The noisy set uses synthetic voices and artificial noise, not real calls.
- Weaker computers were not measured.
