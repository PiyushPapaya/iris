# Decisions

Choices the spec left open, or where the plan had to change. Newest facts win over older ones.

## Platform

| Decision | Why |
| --- | --- |
| Screen models run with transformers.js on WebGPU, in a hidden Electron window with its own process | Smart App Control is on and blocks unsigned llama.cpp builds. This route needs no extra executable, no admin rights and no change to Windows security |
| ESLint instead of oxlint | oxlint ships an unsigned native module, which Smart App Control blocks |
| TypeScript 6.0 instead of 7 | typescript-eslint does not support 7 yet |
| Everything loads from `iris://app/`; every other request is cancelled | "Local only" is enforced by the app, not by promise. The one exception is the model download, which runs in the main process (`src/main/models/store.ts`) and checks size and SHA-256 |
| Runtime dependencies are only `koffi`, `ws` and `zod` | The rest is bundled at build time, which keeps the installer smaller |
| Mouse button watchdog as a tiny process of its own | If the main process dies during a drag, something else must let go of the button |

## Controls

- `Ctrl+Alt+Space` and `Ctrl+Alt+Shift+Q` cannot be changed. If another program already owns one of them, Iris reads the keys directly every 40 ms, so they still work.
- Typing and the camera saying "away" contradict each other. That counts as unknown, never as away.
- Gaze highlights a window. Only a pinch, or the opt-in auto focus, brings it forward.

## Guard

- Unknown never punishes. Neutral pages count as focused while screen checks are off or not available.
- The timer keeps running while drifting. It pauses while away, in a break and while the camera is off.
- The second check, which confirms a "no", is worded in the student's favour instead of repeating the first question.
- A "no" whose own reason says that the screen matches the goal counts as "unsure".
- "Yes, part of my goal" for a YouTube title does not use up one of the three corrections, and screen checks go on for it.
- Corrections apply to the subject they were made for, not to every goal.
- Custom mode ranks like Escalate when the app checks "only stricter during a session".
- Site rules match the last part of a window title, so a lecture called "Netflix and probability" is not Netflix.
- The privacy gate fails closed: no screenshot while any window that is not minimized is private, excluded or unidentified. The window list is read again right before and right after each capture.
- Statistics hold names of apps and sites. They never hold titles, page text or pictures.

## Design

- The question state of the pill is 440 px wide. Three answers do not fit into 380.
- Sessions longer than 120 minutes share dots in the report. The least focused minute decides the colour.
- Start, "Did you finish?" and the report are panels that grow out of the pill, not separate windows.

## Silent speech

- A plain "um" is only removed when a pause follows it, because it is a German word.
