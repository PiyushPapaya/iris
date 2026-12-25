# Iris v5: learns from me, and is harder to fool

You are working in `C:\Users\nagpa\Projects\iris`, an existing Electron app. Reply to me in German. Code, comments, docs, UI text and commits stay in English.

`PROMPT-v4.md` and the files it names still apply: how to work, the limits, the rules on privacy and safety. Where this file differs, this file wins. Trust the code more than any document, and start with `PROGRESS.md`.

## What I say after trying v4 myself, 25 December 2026

- Teaching the hand: nearly everything above 90 %, I like that. Thumb and ring finger is still bad. **Use the little finger instead.** Thumb and index finger is not good enough either.
- Dictation in a quiet room: 49 % and 47 % of the words were wrong. German is bad, English is all right.
- I was on my phone for much more than 30 seconds, looking down, with the phone outside the picture. Iris did not even get suspicious. **It has to be stricter.**
- TikTok is blocked by my DNS anyway, so I could not test that.
- Train more on me, my face above all. Build real training phases.

## What was found behind it

- The session had the tablet as a place. The tablet lies where the lap is, and the calibration of the tablet is off by 12 cm. So the lap was taken for the tablet, and the tablet is work.
- Two different speech models were equally bad, so the models were not the reason. The noise reduction and the automatic volume of the microphone make it worse: on ten real German speakers 11.7 % wrong words with them, 7.2 % without. Speaking before the microphone is open or letting go too early costs up to six points more. That does not explain 48 %. The test did not keep what was written, so the rest is unknown.
- The hand examples were thrown away when they did not help, together with their numbers.

## Order of work

### 1. Guard is not fooled by the lap

- A tablet that is not part of the session is no work.
- A long look down at the tablet without touching the laptop: ask "Tablet or phone?" with a soft sound. After 25 seconds in Adaptive and Hardcore, after a minute in the others.
- No answer in 15 seconds counts as the phone. "Tablet" is believed for ten minutes, but a phone that is seen still counts.

Done when tests with a fake clock and the simulator show each of these.

### 2. Training phases for my head and face

- A lesson with six poses: display, keyboard, tablet, thinking, phone in the lap, phone beside the laptop. One round teaches, a second one measures. Kept only if the lap is found in 70 % and no kind of work is taken for the phone in more than 15 %.
- My answers to "Tablet or phone?" teach too.
- One page, Training, with everything I can teach, the last result and the weakest point. Results are stored even when nothing was kept. Numbers only.

### 3. Little finger instead of ring finger

- Everywhere: network, simulator, lessons, settings, old settings moved over.
- Train thumb and index again with twice the examples and with badly placed fingertips.

### 4. Dictation

- No noise reduction, no automatic volume. Keep listening 0.3 s after the key goes up. Say "Speak now" only when the microphone is really open.
- After measuring, offer the words that went wrong, one click to learn each.
- Keep what was written instead of the 20 fixed sentences, so the next step can start from facts.

### 5. Know what is in my hand

Said on the same day: recognize things in general, not only the phone. A bottle or food in the hand is something else than a phone.

- One detector for phone, bottle, cup, food, book, remote control and laptop. The live view names what it sees.
- A cup, food or a book in the hand explains a bent head and a moving thumb. A phone that is really seen, or the pose I taught as the phone, still counts.
- Measured on public pictures: how many phones are found, and how often another thing is taken for one.

### 6. Mouthing words, back where I can find it

- The button was locked until the camera happened to be on. It has to open the camera itself.
- All commands one after the other from the Training page. More takes are added, never start from zero.

### 7. After I trained

- Read `trainings.json` and `speech-tests.json`. Change what is weakest, nothing else.
- Dictation above 15 %: compare the wrong texts, the volume and the microphone before touching a model.
- Lap below 70 %: look at which pose it is confused with before touching a limit.

## Not wanted

Pictures, videos or sound on the disk. The camera as a proof when it is only a guess: Iris asks. Anything that closes a window or a program.
