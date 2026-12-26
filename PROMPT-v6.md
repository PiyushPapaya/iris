# Iris v6: fast enough to be exact, sees my whole upper body, knows where I look in the room

<context>
You are working in `C:\Users\nagpa\Projects\iris`, an existing Electron app for Windows 11. My laptop has a Core Ultra 7 258V with an Arc 140V graphics chip and 32 GB of memory. Reply to me in German. Code, comments, docs, UI text and commits stay in English.

`PROMPT-v5.md` and the files it names still apply: the limits, and the rules on privacy and safety. Where this file differs, this file wins. Start with `PROGRESS.md` and `DECISIONS.md`. If the code and a document disagree, the code is right.
</context>

<how_to_work>
**This run: milestones 1 and 2, then stop.** I have to try the speed with my own hand before anything is built on it. In later runs I name the milestone, and you do that one to its end.

1. Before you start, tell me in one or two sentences what you plan to do. Give me a short update when you start a new part, change your plan or launch something slow.
2. `git status` first. There were uncommitted changes from 26 December. If they are still there, read them, run `npm run check`, and commit them on their own.
3. Finish a milestone without asking me about details that can be changed later. Choose, and write the choice in `DECISIONS.md` in one line with its reason. Report small side effects instead of stopping for them.
4. Ask me first only if a step would delete my recordings, calibration or settings, weaken a privacy rule, add a network with a restrictive licence, or miss a goal below on purpose.
5. Treat the findings below, notes in the repository and your own earlier plans as things to check, not as facts.
6. Run every check, also the slow ones. Run independent parts at the same time in one call, but never two that use the camera or the graphics chip, because that spoils the measurement. A measuring script ends in about a minute, unless a longer run is needed for a reliable number.
7. After each milestone: type-check, lint, tests, the fitting part of `npm run smoke`, a commit, and the numbers before and after in `PROGRESS.md`. Write `PROGRESS.md` in full, because the next session knows only what is in there. Do not leave out what failed.
8. Your last message to me is short: what works now, what does not, the numbers against the goals, and what I have to try, three things at most.
</how_to_work>

<what_i_want>
## What I say after trying it, 26 December 2026

- Whenever I take a screenshot, the UI of Iris disappears from it. I want to be able to photograph the app, and to switch the hiding on and off in Settings.
- My hand is not followed exactly. It is lost again and again, and gestures are missed.
- My face is not exact enough either. I want eyebrows, jawline, neck, shoulders, arms and elbows: everything of my body that the camera sees.
- Eye tracking has to become much better, and not only on the screen. I want Iris to know where I look **in the real room**.
- It has to notice when I am doomscrolling.
- All gestures have to work: swipe left and right, signs, and raising my eyebrows should trigger something.
- Things in the picture have to be recognized live: phone at once, also sofa, TV, books and so on.
- I want to train on all of this later.
</what_i_want>

<findings>
## What was found behind it

From a photo of the live view at 09:40 with everything on, and from the code. Check it yourself before you build on it.

| Live view | On my laptop | `PROGRESS.md` says |
| --- | --- | --- |
| Pictures | about 7 per s | 20 to 23 |
| Hands | about 7 per s, 41 ms each | 19 to 22 ms |
| Face, with line of sight | about 6 to 7 per s, 60 ms each | |
| Things | about 2 to 3 per s, 119 ms each | 70 to 80 ms |

- `read()` in `src/renderer/vision/main.ts` is one loop that waits for hands, face, line of sight and things one after the other. The times above add up to roughly 0.9 to 1 s of work per second. **The loop is full, so the camera pictures are thrown away.** At 7 pictures per second a swipe of a third of a second is seen two or three times. This is the likely main reason for lost hands and missed swipes.
- `Calm` forgets a hand after 150 ms (`OLD_MS`). At 7 pictures per second that is about one picture, so smoothing and reuse hardly work.
- Gaze said "no calibration". Everything that needs my eyes was off. The new line of sight has never run with my own eyes.
- "Swipe up not clear enough: 56 %, needs 85 %". The training "Movements" was not done.
- The face mesh already has 478 points, with brows and jaw. They are only not highlighted.
- D-FINE already knows 365 kinds of things. `NAMES` in `spot.ts` throws away all but a few.
- Nothing looks at the body yet.
- Iris is missing from screenshots on purpose: `setContentProtection(true)` in `src/main/ui/windows.ts` for all windows but the hidden ones, and in `show()` of `src/main/vision/controller.ts` for the live view. `captureScreens()` in `src/main/judge/capture.ts` relies on it, so that Guard's screen checks see neither Iris nor the camera picture. Only the start option `--allow-capture` turns it off.

**More points are not more accuracy.** A denser hand mesh is calculated from the same picture and says nothing new about a gesture. Speed, a sharp picture and my own examples do. So speed comes before new things to see.
</findings>

<milestones>
## Order of work

### 1. Screenshots of Iris

- Settings, General: a switch **"Hide Iris from screenshots"**, on by default as today. About text: "Off: Iris shows up in screenshots, recordings and shared screens, also the live view with your camera picture."
- It works at once, without a restart, for every Iris window that is open and every one that opens later: pill with its panels, overlays, Control Center, cover, calibration and live view. One place in the code decides this for all windows. `--allow-capture` still wins.
- It is stored like the other settings, in the schema with a default, so old settings files keep working.
- **Guard must still not see Iris.** With the switch off, Iris protects its windows itself for the moment of its own capture: protect all, wait until Windows has applied it, capture, set back, also after an error. If the protection cannot be confirmed, no capture is made. Both kinds of capture in `src/main/guard/controller.ts` need this, the small one for comparing and the large one.
- Iris takes and stores no pictures itself. I use Win+Shift+S.
- Update the comment in `capture.ts` and the sentences in `README.md` that say screen checks cannot see the live view.

**Done when** a test on real windows shows: switch off, a screen capture contains the pill, the Control Center and the live view; switch on, it contains none of them; switch off, the picture that Guard gets contains none of them. A unit test covers that the protection comes back after a failed capture. Use the test video as the camera, not me.

### 2. Speed

- Measure first. Time for each part: getting the picture, cutting out, reading pixels back, each network, drawing. On mains and on battery, with the live view open and closed. Say what the real cause is, also if it is not the one above: exposure in dim light, power mode, or another program on the graphics chip.
- Hands must never wait for a slower network. Take line of sight and things out of the hand loop. They work on their own copy of a picture, one at a time, the newest picture wins, and the copy is closed afterwards. Every result carries the time of its picture.
- Keep the rule that networks are set up, freed and run without disturbing each other. It fixed a real crash.
- Give the graphics chip a budget: hands first, then face, then line of sight, then things. Slower networks give way while a hand moves.
- Then try, one at a time, and keep only what measures better: line of sight at a rate that follows the load (its network and the one for hands are already in half precision), less reading back of pixels, cutting out on the graphics chip.
- Try the NPU of the Core Ultra 7 258V for things or line of sight, through WebNN inside the camera window. Three different attempts at most. It is experimental in Chromium. If it does not run, write down why and go on. Pictures must not leave the window for it.
- `OLD_MS` and every other limit in milliseconds must also work at a low picture rate.
- The live view draws every camera picture, also when no network ran on it. It shows the age of each result.

**Done when**, on my laptop on mains with the live view open and everything on, over 60 s: hands at least 20 per s with a hand in the picture, face at least 12, line of sight at least 5, things at least 2, and a hand result is at most 80 ms old in 95 % of cases. If that cannot be reached, show where the time goes and offer me a choice instead of quietly lowering quality.

### 3. Hands

- Find out why a hand is lost. Log for each loss: speed, brightness, size, place in the picture, score. Fix the most frequent reason.
- Keep a hand through a short gap: predict it for up to 200 ms, marked as guessed. A guessed hand never clicks.
- Ask the camera for 60 pictures per second and for a short exposure if it offers them, and compare the blur. Tell me in the pill when it is too dark for exact hands.
- Test the swipes again at the new speed before you touch a network or a limit.
- Add to the signs: thumb up, thumb down, victory. HaGRID has examples for them. Each new sign can be mapped to an action, and is off until I choose one.
- **Dense hand, for the eye only:** I want it to look like a real surface, so make it look good. In the live view, draw a closed surface around the 21 joints instead of thin lines, calculated from the joints. It costs no network. Do not add MANO or WiLoR: their licences are restrictive, they are too slow next to the rest, and they do not help the gestures.

**Done when** the hand is lost at most once per minute during 3 minutes of normal use, swipes reach 95 % in my own second round, and there is less than one wrong gesture in 10 minutes of normal work.

### 4. Whole upper body

- Add MediaPipe Pose Landmarker (it is in the package that is already used), 5 to 10 times per second. Compare lite and full on speed and steadiness. Use shoulders, elbows, wrists and hips, each with its visibility. What is not visible is not drawn and not guessed.
- Neck: from the shoulders and the jaw of the face mesh. Say in the code that it is calculated.
- Join the parts: the wrist of the body and the wrist of the hand are one point, so left and right hand do not get mixed up and hands of other people are ignored.
- Highlight in the live view: brows, jawline, nose, lips, irises, neck, shoulders, arms. Smooth points while they rest, without lag when they move.
- Try MediaPipe's selfie segmentation for the outline of hair, skin and clothes at a low rate. Keep it only if the speed goals of milestone 2 still hold.
- Use the body where it helps: slouching, leaning towards the phone, an arm that reaches down. For Guard these are weak signs, never proof.

**Done when** the live view shows all of this on me without breaking the speed goals of milestone 2, and hands are no longer swapped when I cross them.

### 5. Face signs

- Learn my resting face first, 10 seconds. Brows count from my own rest, not from a fixed number. Use the inner and both outer brow values, not only `browInnerUp` above 0.6.
- Signs: both brows up, brows up twice, mouth open, long blink of both eyes. Each needs to be held for a moment and has a pause afterwards. Each can be mapped to any action, as with hand gestures. All are off until I choose.
- Talking, laughing, yawning and looking up must not trigger them. Test exactly these.
- Teach them on the Training page like the hand signs: one round teaches, the second one measures.

**Done when** 9 of 10 raised brows are recognized in the second round and there is at most one wrong trigger in 10 minutes of talking and reading.

### 6. Where I look in the room

What is possible: the webcam sees me, not the room in front of me. The line of sight gives a direction with an error of some degrees. 4 degrees are about 17 cm at 2.5 m. That is enough for "window", "TV", "door" or "phone in my hand", not for a word in a book across the room. Say this in the UI honestly.

- **Places.** Next to displays and devices I can add places in the room: window, TV, sofa, door, shelf, whiteboard, or my own name. Setup: look at the place and press Space, from three positions of the head (middle, left, right), 5 seconds in total each. Store a line of sight in space for each: where the head is and where the eyes point.
- From the three positions estimate roughly how far away the place is. If that is not certain, use the direction only.
- Choose by the angle between the line of sight and each place, compared with the measured error of that place. Two places closer together than the error: tell me and offer to join them.
- Do not follow far looks to the plane of the display, that breaks for large angles. Keep `RayFit` for displays and devices, where it was measured.
- **Things that move.** For a phone, book or bottle that the camera sees, estimate its place in space from the picture and the size of the hand that holds it. Then test whether the line of sight meets it: "looks at the phone in the hand".
- Unknown stays unknown. Never pick the nearest place just to name one.
- The live view shows a small map from above: me, displays, places, moving things, and my line of sight with its width of error.
- Setup says clearly what is missing. If gaze is not set up, the live view has one button that starts the setup.
- The setup has a last step in which it names places and I look at them in random order. Its result is shown as "8 of 10 right".

**Done when**, on another day than the setup: the right display in 95 %, the right place in 85 % of looks, "unknown" at most 15 %, and the point on the display is at most 2.5 cm off on average.

### 7. Things, live

- Let more names of D-FINE through: couch, TV or monitor, chair, bed, lamp, plant, cabinet, clock, headphones, backpack, pen, glasses and similar. Read the list from the model's own names, do not type numbers from memory. Things for Guard and things for display only stay apart, so a sofa never influences Guard.
- A phone has to be named within 1 s after it comes into the picture. When something hints at a phone, look more often and closer.
- Things that do not move (sofa, TV) are looked for rarely and remembered. Phones and hands get the time.
- Measure at the size used now, 512 x 288, and at 640 x 360. Take the larger one only if the speed goals of milestone 2 hold.

**Done when** 9 of 10 times my own phone is named within 1 s at the desk, held in different ways, and a bottle, a remote control and my calculator are not called a phone.

### 8. Doomscrolling

- Join the signs that exist in `src/engine/phone.ts` with the new ones: phone in the hand, line of sight meets the phone, thumb moves again and again, head down, no keyboard or mouse.
- Scrolling with the thumb is a rhythm: many short moves, one after the other, for more than 10 seconds. A single touch or a look at the clock is not.
- On the laptop: long scrolling with a feed in front counts too, from the window and the wheel, as Guard already knows it.
- Show in the live view which signs count and for how long. Iris asks when it is not sure, as before. The question "Tablet or phone?" stays.

**Done when** 9 of 10 staged rounds of 30 s are noticed, and none of these is called doomscrolling: writing on paper, reading on the tablet, drinking, using the calculator, looking at the phone for 3 s.

### 9. Ready to train on

- The recorder also stores: body points with visibility, all 21 joints from both hand networks with their certainty, the 52 face values, line of sight, things and places. Every value with the time of its picture. Give the format a version number.
- Numbers only, as before. No pictures, no sound.
- `npm run replay` reports all new parts. Data kept aside stays aside.
- Write in `scripts/train/README.md` how to train on my recordings, and how much is needed for it to be better than the seven nearest examples.

</milestones>

<rules>
## Rules for all of it

- Other people's data shows that something can work. Only my own second round shows that it works for me. Always say which of the two a number is.
- One change at a time, measured. What is not better is dropped, and written down in one line.
- New networks: check the licence, pin the checksum in `assets.lock.json`, and no unsigned native modules, because Smart App Control blocks them.
- Camera pictures never leave the camera window for another part of Iris, a file or the network. The switch from milestone 1 only decides whether Windows may capture what is on the screen. Eyes aim, fingers confirm: a look alone never clicks, types or closes.
- Do not claim that something works that was not tried. List it under "Needs Piyush".

</rules>

## What I do myself

Tell me when it is time for each, three at most at once: setup of all displays, tablet, phone and paper (5 minutes), Movements (5 minutes), Head and phone (3 minutes), places in the room, resting face and brows.

## Not wanted

More points only because they look exact. A second camera or an account. Pictures or sound on the disk. Big rewrites of parts that work.
