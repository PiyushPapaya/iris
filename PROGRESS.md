# Progress

State: 25 December 2026. Version 1 failed with a real person in front of the camera. Version 2 follows `PROMPT-v2.md`.

## Version 2

| Part | State |
| --- | --- |
| Live view, recorder, replay tool | Built, full screen |
| Hands | Rebuilt with networks trained on public recordings of real people |
| Gaze for several displays, tablet, paper, phone; live eye tracker | Rebuilt |
| Dictation | Rebuilt with Parakeet |
| Phone detection, lips | Not changed yet |

**Nothing here was tried with the user's own hand, eyes or voice yet.** The user made no recordings, so public recordings of other people took their place.

### Hands, whole engine on 52 webcam videos of people it was not trained on (IPN Hand, 118 min)

| | Version 1 | Now |
| --- | --- | --- |
| Swipe left | 33 of 52 | 48 of 52 |
| Swipe right | 26 of 52 | 49 of 52 |
| Swipe up | none | 52 of 52 |
| Swipe down | none | 44 of 52 |
| Wrong swipes per minute | 2.9 | 0.7 |

These videos are mostly gestures. No wrong pinch in 36 minutes of rest, about 12 during other gestures. Pictures of unseen people (HaGRIDv2): open hand 99.9 %, fist 97.9 %, two fingers 98.8 %, pointing 92.7 %, real thumb and index pinch 99 %. Middle finger 98.3 % and ring finger 98.3 % were only measured on partly made-up hands.

### Gaze, 15 people with laptop webcams (MPIIFaceGaze, only used to measure)

Mean error 5.8 cm before, 3.9 cm now, 2.4 cm in the best and 6.8 cm in the worst session. With learning from clicks 3.2 cm. The goal of 3 cm is not reached for everybody. How often the right display is picked was not measured with real eyes, there is no public data for it.

### Dictation, whole program, computer voices

| Speech | Text after letting go |
| --- | --- |
| 9 s German, let go in mid-sentence | 0.3 s |
| 31 s German with a list | 0.15 s |

About 0.35 s pass between the key press and the open microphone (test device).

### Camera

Sample video at 720p with the live view open: 23 hand, 11 face and 1.5 phone results per second, 32, 16 and 35 ms each.

## Version 4, started

Follows `PROMPT-v4.md`. **Checked by unit tests and the simulator only. Not tried on the user yet.**

| Part | State |
| --- | --- |
| Fist opens the quick wheel | Built. `smoke fist` |
| Teach my hand | Built. `smoke teach`. No real hand was taught yet |
| Head down as a sign of doomscrolling | Built. `smoke posture`. The limits come from the calibration of the user's displays and tablet, not from phone use |
| Open tabs without an extension | Built. The reader found 146 tabs in the real Zen profile in 56 ms. Not tried in a real session yet |
| Start pages of TikTok, Reddit and Instagram | Unit tests. Before, TikTok and Reddit counted as neutral |

### Needs Piyush

1. Air, Teach my hand: about two minutes. Note the numbers before and after for ring finger and fist.
2. A session without Paper: type for a minute, then hold the phone in the lap for 30 seconds.
3. The same session with a TikTok tab open in Zen: is it named, and is it covered when it is in front?
4. Gaze, set up the tablet again. Its error was 12.4 cm.

### Next

Milestone 1 of `PROMPT-v4.md`: one current activity from all signals, and blocking tried on real windows.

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
| 7 Silent Speech | unit tests, `smoke lips` |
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

- The user's own hands, eyes, lips and whispering have not been tried with version 2.
- Smart App Control blocks the installed program on this laptop, because it is not signed. `npm run dev` works. See README.
- The screen model lets some distractions through and is sometimes wrong about real work. That is why a "no" needs a second "no", and why every warning has "That was wrong".
- If the camera window dies within about a second of the camera starting, Chromium's capture process can hang. Iris keeps retrying, but in about half of those test runs the camera stayed off until Iris was restarted. After two failed starts Iris says so. Crashes later on healed within 2 to 4 s in every run (test pictures and a video file as the camera).
- On this laptop another program already uses `Ctrl+Alt+Space`. Iris still reads it, but the other program reacts too.
- Gaze from a webcam is off by some centimetres. That is enough for displays and large windows, not for buttons. An infrared eye tracker would be.
- Zen drops unsigned extensions at every restart. See README.
- `npm audit` lists moderate findings in electron-builder's own dependencies. They only run while building.

## Next

1. Try it with the real camera, in the order given in the final report.
2. Adjust thresholds with what you find.
3. Decide about code signing.

## Commands

`npm run dev`, `npm run dev:sim`, `npm run check`, `npm run smoke`, `npm run shots`, `npm run build`
