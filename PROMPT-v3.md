# Iris v3: know what I am doing, and keep me studying

You are working in `C:\Users\nagpa\Projects\iris`, an existing Electron app. Reply to me in German. Code, comments, docs, UI text and commits stay in English.

## My vision

I get distracted a lot: I do something else, doomscroll, or never start studying at all. Iris should sit beside me like someone looking over my shoulder. It knows where I am looking, what is open there and what I am doing. When I drift, it brings me back with a message, a sound and, if needed, a cover over the distraction.

Every part should answer one question: **What is Piyush doing right now, and does it fit his goal?**

Following my eyes is the core. It has to be the best tested and most reliable part. Once Iris knows what I look at, the rest connects to it: commands act on the window I look at, and gestures and speech make the laptop easier to use. In the end it should feel like one small Jarvis living in my laptop, not like four separate features behind four switches.

## Read first, then show me that you understood

1. Read `README.md`, `DECISIONS.md`, `PROGRESS.md` and `PROMPT-v2.md` completely, then the code for each part you will touch.
2. `PROMPT-v2.md` still applies: its rules, the bugs it lists, its targets and its report format. Where it differs from this file, this file wins, above all on the order of work.
3. Check with `git log` and the code what is already done. Do not build anything twice, and do not trust a claim, here or in the docs, that the code contradicts.
4. Before you change anything, tell me in at most 15 lines: what Iris is for, what works today, what does not, and what you do first. Then continue without waiting, unless something really blocks you.

## State on 24 December 2026, check it again

- Milestone 1 of `PROMPT-v2.md` (live view, recorder, `npm run replay`) is committed. There were no recordings yet.
- `gaze.json` was empty, so there was no gaze point at all.
- Calibration covers one display only and runs on a timer, about 1.4 s per dot. Looking at the second display counts as looking away.
- The camera is asked for 640 x 480, which leaves few pixels for each eye.
- Guard makes no sound. It only works after I press "Start session", so it never notices that I did not start.
- My screen model was `lfm3-vl-2b`. With the same prompt it caught 3 of 16 distractions, `qwen3.5-2b` 13 of 16.
- Spoken commands do not exist. Dictation types text, but did not really work for me.

## What a webcam can do

It can tell which display or device I look at, and often which large window. It cannot find a word or a small button. Design for that and never promise more. If a target cannot be reached, show me the real number and suggest something that works.

Hand detection has its own bugs and does not depend on gaze, except that scrolling and swiping are switched off in sessions with paper or tablet while there is no gaze zone. Do not expect better gaze to repair the hands.

## Order of work

Finish and check one milestone before the next. Commit after each one.

### 1. Eyes: everything that does not need my recordings

- Compare camera resolutions for eye detail, frame rate and load, then settle on one. **Do this before you ask me to record**, because recordings made at another resolution would be less useful. You cannot use my webcam, so build a short check that I can run, and tell me how.
- Calibrate every connected display, plus tablet, paper and other devices, as described in milestone 3 of `PROMPT-v2.md`. I control the pace: Next, Back, Repeat, Done.
- Store calibrations per display arrangement. An uncalibrated display means "unknown", never "looking away".
- If gaze is not calibrated or no longer fits, say so on Home and in the pill, with a button that fixes it.
- After calibrating, show a test in which I see live where Iris thinks I am looking.

**Then stop.** Tell me in a few short steps what to record with "Record examples" and how to calibrate. The second display must be connected.

### 2. Eyes: make them accurate on me

- Run the replay on the unchanged engine first and write the baseline into `PROGRESS.md`. Keep the held-out part for reporting only.
- Compare the current regression with alternatives and keep the one that is best on my data. Allow for normal head movement, glasses if I wear them, and changing light.
- Target on held-out data: the right display or device in at least 95 % of samples, and a mean error of 3 cm or less per display.
- **Do not start milestone 3 until I confirm live that gaze works**, or until we agreed on a different target.

### 3. One judgement from all signals

- Combine gaze and head, the window I look at, browser tab, screen check, keyboard and mouse, hands and phone into one current activity, with a confidence and a reason in plain words. Example: "Looking at display 2 for 40 s, YouTube is open there, goal is Maths".
- Judge the window I **look at**, not only the one with the focus. A video playing on the other display while I work here is a weaker signal than watching it.
- Screen checks cover all displays. Pictures stay in memory and are dropped after the check. All privacy gates stay.
- Conflicting or missing signals mean "unknown". Unknown never punishes me. At most Iris asks once, quietly.
- Make `qwen3.5-2b` the recommended model and show the measured difference. Do not silently change a model that I chose.

### 4. Bring me back

- Add sounds to Guard, with volume, a mute switch and a preview. They fit the existing steps: a soft sound with the message, a clearer one when the screen dims, one more when the distraction is covered. Never play a sound when Iris is unsure.
- Every message names the goal and the true reason, and offers "Back to <last study window>" and "That was wrong".
- With a phone in my hand, repeat the sound at a sensible interval until I put it down.
- **Study times:** I set days, time, goal and length. Iris reminds me at that time, and again if I do not start. I can start, snooze or skip today. It never starts a session or the camera by itself.
- The report after a session shows when and why I drifted, with one concrete tip that comes from the data.

### 5. Phone and doomscrolling

Milestone 4 of `PROMPT-v2.md`, with the same targets.

### 6. Hands

Milestone 2 of `PROMPT-v2.md`. Get click, scroll and freeze reliable first. Any other gesture that misses its target stays off by default.

### 7. Jarvis: make the laptop easier

- **Spoken commands.** Hold a separate shortcut (default `Ctrl+Alt+S`), say "Öffne OneNote" or "next tab", let go. German and English. Reuse Whisper and the existing command list, and also open any installed Start menu app.
- Match with a plain, tested function, not with a language model. Show the action for about 700 ms so I can cancel. No clear match means nothing happens, and the text is never typed instead.
- Commands act on the window I look at, if gaze is sure. Otherwise on the window in front.
- **Study modes:** "Maths" opens my apps and sets goal, length and rules. Start one by click or voice.
- **Park a thought:** I say an idea during a session, and Iris shows it to me afterwards. Tell me that this text is stored, and let me delete it.
- Fix silent commands and dictation as in milestone 6 of `PROMPT-v2.md`.

### 8. One app instead of four features

- Rebuild Home around studying: next or current session, what Iris thinks I am doing, and today's result. Next to it "Control" (one command list for voice, lips, gestures and keys) and "Write" (dictation).
- Gaze is not a separate feature for the user. It has a setup and a status.
- Setup leads to a calibrated desk and a first session. Everything else is offered later.
- Keep the look, the pill and the pop-ups. I like them.

## Limits

- All rules in `PROMPT-v2.md` stay, above all: everything local, no pictures, video or raw sound saved, looking alone never clicks or closes anything, both emergency shortcuts always work, never push, commits are mine alone.
- Only configured actions and installed apps may run. No free agent that plans its own steps, sends, buys or deletes. Never pass spoken text to a shell.
- No cloud, no account, no points or levels.
- Keep changes small and in the existing style.

## Checks

- `npm run check` and `npm run smoke` stay green. Add a test for each bug, and see it fail before the fix.
- The simulator covers two displays and every new Guard reaction.
- Say for each result how you know it: unit test, simulator, my recordings, or confirmed by me live. Never call a camera feature working because of a simulator.
- Update `README.md`, `DECISIONS.md` and `PROGRESS.md` with each milestone.

At each stop and at the end, give me: what works and how it was checked, what misses its target and why, and a live checklist of at most ten minutes.

Start with reading, then milestone 1.
