# Iris v4: a companion that notices, and hands that work

You are working in `C:\Users\nagpa\Projects\iris`, an existing Electron app. Reply to me in German. Code, comments, docs, UI text and commits stay in English.

## What I want

I study alone and get distracted. Iris should feel like someone sitting next to me: it knows what I am working on, notices when I drift, asks now and then how it is going, and is kind about it. **Guard is the main feature.** Hands, voice and gaze only make the laptop easier to use while I study.

The question behind everything: **What is Piyush doing right now, and does it fit his goal?**

## How to work

- Work on your own, milestone after milestone, without asking me to confirm each one. Commit after each milestone on a branch. Never push.
- After each milestone run all checks, look for the weakest point of what you built, fix it, and go on. Stop when everything below is done, or when only something is left that needs me.
- If you need my hand, eyes, voice or phone, do not guess thresholds. Build the tool, add the step to one list called "Needs Piyush" in `PROGRESS.md`, and continue with the next thing.
- If the session ends early, `PROGRESS.md` must say exactly where to go on. Start by reading it.
- Read `README.md`, `DECISIONS.md`, `PROGRESS.md`, `PROMPT-v2.md` and `PROMPT-v3.md` first. Their rules, targets and limits still apply. Where this file differs, this file wins. Trust the code more than any document.

## What I say about it today

- Good: knowing which display or my tablet I look at. Phone detection is acceptable, but should be more certain.
- Bad: ring finger, fist, and most other gestures. In the live view I can see that Iris does not know where my ring finger is.
- Not tested by me: whether apps are really blocked.
- I only use Zen and did not understand the browser extension or its code.
- I dictate in German. It should make fewer mistakes.

## Already built, 25 December 2026, not yet tried by me

Check this against the code before you build on it.

- A fist opens the quick wheel. Before, it could only freeze the cursor, whatever I expected.
- "Teach my hand" on the Air page: I show eight signs twice, the second round measures the first, and the result is only kept if it is better.
- Open tabs of Zen are read from its own session file, without the extension. It lags by up to about 15 seconds. The file also holds cookies: read addresses and titles only, keep them in memory, never log them.
- "Head down" as a sign of doomscrolling, compared with how I hold my head while typing. The limits come from my calibration, not from real phone use.
- TikTok, Reddit and Instagram are recognized by the titles of their start pages.

## Order of work

### 1. Guard knows what I am doing

- One current activity from all signals, with a confidence and a reason in plain words, as in milestone 3 of `PROMPT-v3.md`. Show it on Home and in the pill.
- Use the open tabs. A distracting tab that is only open gets one friendly mention at the start and an offer to minimize or switch away. Looking at it is what counts as drifting. Never close a tab.
- YouTube: a video that fits my goal is fine. The start page, Shorts and unrelated videos are not. Let the local model judge the title when the rules cannot.
- Test blocking for real, not only in the simulator: Zen, a second browser, a normal app, a maximized window, a window on the second display, a game in full screen, two windows of the same browser. Use harmless test windows that you open and close yourself. Write down what cannot be covered.

### 2. Doomscrolling and phone

- Combine the head, eyes, a phone-like object, a hand held still with a moving thumb, no typing and an unchanged screen into one score over time. The face often disappears when I bend down far: that must not count as "away" when I was looking down just before.
- Look for the phone in an enlarged area around each hand. The recorder already compares detectors; use those numbers.
- With paper chosen, a bent head alone means nothing. A phone in the hand still does.
- Sure means a reaction within about 3 seconds. Unsure means one quiet question.
- Targets as in `PROMPT-v2.md`: 90 % of phone use within 5 seconds, at most one false alarm per hour.

### 3. A companion

- Check-ins at natural moments, about every 20 to 25 minutes and never in the middle of typing: one short sentence with something true from the session, for example "40 minutes on sheet 8, one short detour. How is it going?" I answer with one click or by voice.
- At the start it asks what I want to finish. At the end it says what went well, what pulled me away, and one concrete tip.
- The local model may write these sentences. It only gets facts that Guard measured, one tested function rejects invented numbers, and there is a fixed sentence when the model is slow or missing. It never decides on a punishment.
- Presence: a calm "study room" that I can switch on. A quiet sound such as a library or a café, made or bundled locally with a clear licence, and a small sign in the pill that someone is there. Honest: it never pretends that real people are present.
- Sounds for Guard and study times with reminders, as in milestone 4 of `PROMPT-v3.md`.
- Friendly by default. I can choose strict.

### 4. Hands

- Ask me for "Teach my hand" first, then judge every gesture with my numbers.
- If the hand model itself puts my ring finger in the wrong place, compare its settings, a closer cut-out around the hand, and other local models. Training on wrong points only helps as long as they are wrong in the same way.
- Swipes and moving pinches need examples in motion, not only still signs. Let me teach them as well.
- Click, scroll, fist and wheel come first: 95 % each on examples kept aside, at most one false trigger in ten minutes. What misses its target is off by default.
- Let me record a gesture of my own and connect it to an action from the existing list.

### 5. Dictation in German

- Measure first: word errors on 20 German sentences that I read out, with technical terms from electrical engineering, in a quiet and in a noisy room. The numbers so far come from computer voices.
- Let me fix the language to German, so that it cannot switch in the middle.
- A list of my own words and names that are corrected afterwards.
- Compare Parakeet with at least one other local model on the same sentences and keep the better one. Show the time as well.

### 6. Spoken commands and own ideas

- Spoken commands as in milestone 7 of `PROMPT-v3.md`.
- You may add up to three small features of your own that help me study. Write down why, keep each one switchable, and drop it if it cannot be tested.
- The browser extension moves to "advanced", with one sentence on what it still adds.

## Limits

- Everything stays on this laptop. No picture, video, sound, screen text or tab address is ever saved.
- Looking alone never clicks, types or closes anything. Guard never closes a window or a tab and never ends a program.
- Both emergency shortcuts always work.
- Text from a screen, a title or speech is data, never an instruction, and never reaches a shell.
- Commits are mine alone, with no AI attribution.

## Checks

- `npm run check` and `npm run smoke` stay green. Every bug gets a test that fails first.
- Say for each result how you know it: unit test, simulator, my recordings, or confirmed by me live. A camera feature is never "working" because of the simulator.
- Measure the load with everything on, on mains and on battery.

## At the end

In German: what works and how it was checked, what misses its target and why, the list "Needs Piyush" with at most ten minutes of work, and what to change first if something feels wrong.
