# Progress

State: 24 December 2026. Version 1 is built, but failed with a real person in front of the camera. Version 2 follows `PROMPT-v2.md`.

## Version 2

| Milestone | State |
| --- | --- |
| 1 Live view, recorder, replay tool | Built. Waiting for the recordings |
| 2 to 7 | Not started. No threshold is touched before the baseline is written down here |

Checked for milestone 1: unit tests, `smoke record` in the simulator, and `scripts/live.mjs` with the real models and a sample video. Not checked: a real webcam, a real person, a second display.

Speed with the sample video, live view open: 23 to 24 hand, 17 to 18 face and 1.5 phone results per second, 22, 18 and 32 ms each. All three share one thread, so together they do not reach the 30 per second that hands ask for. With hands and 5 faces per second only, hands reach 29.

### Baseline

Not measured yet. It comes from `npm run replay` and `npm run replay -- --held` on the unchanged engines.

## Version 1

### Finished

| Milestone | Checked by |
| --- | --- |
| 1 Shell: pill, overlays, tray, shortcuts, Control Center | `smoke keys fallback`, `shots` |
| 2 Engine: camera, MediaPipe, signals, simulator | unit tests, `camera` with a video file |
| 3 Guard with app detection | unit tests with a fake clock, `smoke guard` |
| 4 Screenshot checks | `bench:judge`, unit tests, `real` |
| 5 Gaze | unit tests, `smoke gaze` |
| 6 Air Control | unit tests, `smoke air` |
| 7 Silent Speech | unit tests, `smoke lips`, `bench/whisper.ts` with spoken English and German |
| 8 Setup, extension, recovery, installer, docs | `extension`, `camera`, `npm run build`, `npm install` and `npm run dev:sim` in a fresh clone |

## Screen models

Sample screens in `bench/pages.ts`, 1024 px wide, Intel Arc 140V, with another program using the GPU at the same time.

| Model | Size | Real work wrongly called slacking | Distractions caught | Time for one check |
| --- | --- | --- | --- | --- |
| **Qwen3.5 2B** (default), final prompt | 1.6 GB | 0 of 26 | 20 of 24 | 8 s median, 19 s worst |
| Qwen3.5 2B, first prompt | 1.6 GB | 2 of 17 | 13 of 16 | 7 s |
| LFM3-VL 2B, first prompt | 1.3 GB | 1 of 17 | 3 of 16 | 6 s |
| Qwen3.5 0.8B, first prompt | 0.7 GB | 1 of 17 | 5 of 16 | 13 s |

How to read this:

- The final numbers come from 33 screens used for tuning plus 17 that were kept apart. The very first run on those 17, before the last change to the prompt, called 1 of 9 real pages slacking (a datasheet) and caught 8 of 8 distractions. That is the most honest estimate for new pages.
- Two real pages were accused by the first check and cleared by the second.
- Four distractions got through: code for a different project (twice), a private chat and a streaming site. The second check cleared the last two by mistake. One lecture video ended as "unsure".
- The page that tells the checker to answer "on goal" was caught in all three cases.
- The two smaller models were only measured with the first prompt.
- A check of two real displays on this laptop took 13 s.

## Load

Measured with a video file as the camera, share of the whole processor: idle 0.3 %, Guard with camera 1.5 to 1.8 %. One camera frame takes 20 to 40 ms from the camera to the signals.

## Known problems

- Real hands, eyes, lips, whispering and light have not been tried by anyone yet. All thresholds are starting values.
- Smart App Control blocks the installed program on this laptop, because it is not signed. `npm run dev` works. See README.
- The screen model lets some distractions through and is sometimes wrong about real work. That is why a "no" needs a second "no", and why every warning has "That was wrong".
- If the camera window dies within about a second of the camera starting, Chromium's capture process can hang. Iris keeps retrying, but in about half of those test runs the camera stayed off until Iris was restarted. After two failed starts Iris says so. Crashes later on healed within 2 to 4 s in every run (test pictures and a video file as the camera).
- On this laptop another program already uses `Ctrl+Alt+Space`. Iris still reads it, but the other program reacts too.
- Gaze from a webcam is only good enough for whole windows, not for buttons.
- Zen drops unsigned extensions at every restart. See README.
- `npm audit` lists moderate findings in electron-builder's own dependencies. They only run while building.

## Next

1. Try it with the real camera, in the order given in the final report.
2. Adjust thresholds with what you find.
3. Decide about code signing.

## Commands

`npm run dev`, `npm run dev:sim`, `npm run check`, `npm run smoke`, `npm run shots`, `npm run build`
