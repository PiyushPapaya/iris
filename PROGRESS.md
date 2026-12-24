# Progress

State: 24 December 2026. All eight milestones are built. What only a person in front of the webcam can check is listed below.

## Finished

| Milestone | Checked by |
| --- | --- |
| 1 Shell: pill, overlays, tray, shortcuts, Control Center | `smoke keys fallback`, `shots` |
| 2 Engine: camera, MediaPipe, signals, simulator | unit tests, `camera` with a video file |
| 3 Guard with app detection | unit tests with a fake clock, `smoke guard` |
| 4 Screenshot checks | `bench:judge`, unit tests, `real` |
| 5 Gaze | unit tests, `smoke gaze` |
| 6 Air Control | unit tests, `smoke air` |
| 7 Silent Speech | unit tests, `smoke lips`, `bench/whisper.ts` with spoken English and German |
| 8 Setup, extension, recovery, installer, docs | `extension`, `camera`, `npm run build` |

## Screen models

Sample screens in `bench/pages.ts`, 1024 px wide, Intel Arc 140V, with another program using the GPU at the same time.

@@TABLE@@

## Known problems

- Real hands, eyes, lips, whispering and light have not been tried by anyone yet. All thresholds are starting values.
- Smart App Control blocks the installed program on this laptop, because it is not signed. `npm run dev` works. See README.
- The screen model lets some distractions through and is sometimes wrong about real work. That is why a "no" needs a second "no", and why every warning has "That was wrong".
- If the camera window is killed in the first seconds after the camera was taken back, Chromium's capture process can hang. Seen only with a video file as the camera. Iris restarts both, but in some runs the camera stayed "missing" until Iris was restarted.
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
