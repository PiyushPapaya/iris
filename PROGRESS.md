# Progress

State: 26 December 2026. Version 1 failed with a real person in front of the camera. Version 2 follows `PROMPT-v2.md`.

## Learning

Every one or two days, `PROMPT-learn.md`: `npm run learn` reads the journal, the weakest points are changed and measured again.

| Date | What | Before | After | Measured on |
| --- | --- | --- | --- | --- |
| 25 December | Right display, second display | 27 of 40 | 18 of 20 | The user's clicks, first 20 learned, last 20 tested |
| 25 December | Right display, both | 80 % | 95 % | Newer half of the clicks, older half learned |
| 25 December | Hand signs | 76 % | 82 % | The user's two rounds, one taught, the other measured, both ways |
| 26 December | Eyes, head turned after a straight calibration | 11.1° off | 3.6° off | Columbia Gaze, 28 people, 2,940 pictures |
| 26 December | Eyes, right third of a laptop screen, set up on another day | 65 % | 85 % | MPIIFaceGaze with Iris' own code. The network was probably trained with these people, so this is too good |
| 26 December | Eyes, distance inside the right third | 4.2 cm | 2.1 cm | Same |
| 26 December | Hand joints, mean error in hand sizes | 0.168 | 0.116 | FreiHAND, 715 hands |
| 26 December | Hands that were found completely wrong | 9.2 % | 2.4 % | Same |
| 26 December | Fist recognized | 88 % | 96 % | HaGRID, 2,522 hands of people not trained with |
| 26 December | Phones found in the whole picture, score above 0.5 | 18 % | 71 % | COCO, 114 phones that are not tiny, 516 pictures |
| 26 December | Bottles and cups / books / laptops, above 0.4 | 22 / 10 / 40 % | 79 / 30 / 74 % | Same |
| 26 December | A tablet called a tablet | never | 50 of 118 | Open Images, tablets with people. 22 were called a phone, 6 of 435 phones a tablet |
| 26 December | Clicks as teachers: error on another day | 2.0 cm | 1.7 cm | MPIIFaceGaze, 2,228 clicks, each judged before it was learned |
| 25 December | Relaxed hand taken for a pinch, single pictures | 7 of 120 | 10 of 120 | Same. A pinch now needs two pictures unless it is very clear |

Only clicks that fitted the display were stored, and the way of reading signs was picked on the same two rounds, so both are a little too good.

### What the first two long sessions showed (25 December)

- 63 and 76 % of the time was "Not sure". Reasons were not stored, so the share of each is not known. The journal stores them from now on.
- Iris named the window with the keyboard, not the one looked at. Now it says "Looking at".
- Calibration was one way of sitting. Every surface now ends with 8 seconds of moving while looking at one place, and clicks also teach which display it is. **Displays and devices have to be set up once more for the moving step.**
- Lowered lids over a tablet were thrown away as a blink, also during its setup. In 95 of 109 stored answers the face had left the picture. Now lowered lids count, and a face that bent out of the picture stays on the tablet for up to 3 minutes. The question "Tablet or phone?" still comes.
- Every second look of the detector only sees the area of a hand, and the rest flickered. `src/engine/things.ts` keeps things over several looks. **Not tried with real things yet.**
- Swipes did nothing because the training "Movements" was never done. Iris now says so once. Scrolling was also off whenever the eyes were not clear in a session with a tablet.

### Better networks (26 December)

- **Eyes:** a second network (UniGaze) looks at the whole face and gives the line of sight. It is followed to the plane of the display, so moving and turning the head hardly changes it. 5 looks per second, 10 with the tracker, as many as possible during the setup.
- **Hands:** MediaPipe finds the hand, a second network (RTMPose-hand) places the 21 joints and says how sure it is. Every second picture reuses the last correction, and fast hands go without it. 20 to 23 pictures per second, 19 to 22 ms.
- **Things:** a third network (D-FINE) finds phones, tablets, paper and what lies on the desk. In 3 % of the pictures it saw a phone that is not in the labels. Of the 18 boxes, nearly all were real phones or remote controls of a game console. It looks once per second, three times when something hints at a phone, 70 to 80 ms each. A tablet in the hands counts as work if the session has a tablet; "Tablet or phone?" stays for everything that is not clear.
- **Crash found and fixed:** setting up one network while another one worked broke all of them. They now wait for each other. Seven minutes with 100 changes of the active networks: no crash, no growing memory.
- The whole gesture rule on 11,083 hands of other people: index pinch 97 %, open hand 99.8 %, fist 96.5 %, two fingers 94 %. Other signs read as a click: 0 to 0.6 %. Most of these people were also in the training.
- Tried and left out: a cut-down eye network (17 to 28 % faster, 10 % less exact), sizes of hand and face to tell tablet from phone (no gain), weighing the latest clicks more (2 to 4 %).
- The live view shows the whole net of the face and the line of sight.
- If the graphics chip is too slow, Iris goes back to the old way by itself.
- **Learning only from good data:** a click counts only if at least two looks in the half second before it agree within 4 cm. Every 50 clicks and at every start the older half must not make the newer half worse, or it is dropped. A setup dot is repeated if the eyes left it. A hand that is seen badly is no example when teaching.
- Dropping examples of hand signs that contradict their neighbours was tried and left out: 81.8 to 82.1 %, within chance.
- Old calibrations still work, but only the old way. The Gaze page says so.
- **Not tried with the user's own eyes and hands.** Load on mains: the graphics chip is at 40 to 50 % while gaze is on, 34 of that for the line of sight, the processor at 5 to 11 %. The camera window and the graphics process need about 2.7 GB with everything on. On battery the eyes are read 3 instead of 5 times per second.

### Needs Piyush

1. Restart Iris.
2. Gaze: set up **all** displays, tablet, phone and paper again. About 5 minutes. One that is left out keeps all of them on the old way.
3. Training: Movements, 5 minutes. Then Head and phone, 3 minutes.
4. Work as usual for a day or two, then send `PROMPT-learn.md`.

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

## Version 5

Follows `PROMPT-v5.md`, after the user tried version 4. Milestones 1 to 6 are built. **Milestone 7 needs the user's trainings first.**

| Part | State | How it is known |
| --- | --- | --- |
| Tablet or phone, no answer counts | Done | Unit tests, `smoke displays` |
| Tablet that is not in the session | Done | Unit test |
| Head and phone training, answers teach | Done, **never tried with a real phone in a lap** | Unit tests, `smoke lap` |
| Training page, results always stored | Done | `smoke lap`, photo of the page |
| Little finger, thumb and index trained again | Done | Pictures of other people, below |
| Microphone without processing, longer end, "Speak now" | Done | Ten real speakers, one recording through the whole program |
| Words to learn after the test | Done | Unit test of the word matching |
| Things in the hand | Done, **not tried at the user's desk** | 400 COCO pictures, unit tests, `smoke lap`, still pictures through the real camera window |
| Mouthed words from the Training page | Done | `smoke lips`, the user's own 40 takes |

The user's own calibration (20 looks at the tablet, 144 at two displays): the head comparison put 19 of 20 and 144 of 144 right, one had no answer. Same sitting, so it is an upper limit, and it says nothing about the lap yet.

### Hand shapes on people it was not trained on

| | Before the second training | Now |
| --- | --- | --- |
| Thumb and index | 97.5 % | 98.2 % |
| Thumb and index, tips badly placed | 94.6 % | 96.5 % |
| Thumb and little finger | 98.8 % | 99.0 % |
| Same, tips badly placed | 96.6 % | 98.0 % |
| Resting hand taken for a pinch, single pictures | 0.01 % | 0.05 % |

Pinches are partly made-up hands, see `scripts/train/README.md`.

### Things in the picture (400 COCO pictures of people, 92 with a phone)

| | Small model, before | Large model, now |
| --- | --- | --- |
| Phones found, above 0.25 / 0.5 | 74 / 51 % | 70 / 51 % |
| Another thing taken for a phone | 15 / 3 % | 1 / 0 % |
| Bottle or cup found, above 0.4 | 60 % | 59 % |
| Food | 68 % | 68 % |
| Book | 26 % | 29 % |

Books are mostly missed. A wide camera picture is squeezed for the detector, which costs some more in the whole picture; the closer look at a hand is not affected.

Load on mains, Guard with camera and a phone in the picture: 4.8 % of the processor with the large model (6.6 % measured in version 4).

### Mouthed words, the user's own 40 takes of 5 commands, each judged without itself

31 done right, 9 rejected, none wrong. The nearest command was right 36 times. With 4 takes per command 72 % were done, with 7 takes 81 %, so more takes help. A looser limit was tried and dropped: it would let twice as many untaught words through (16 instead of 8 of 40).

### Microphone, wrong words, ten real German speakers, Canary

File itself 4.4 %, no processing 7.2 %, noise reduction 9.4 %, noise reduction and automatic volume (version 4) 11.7 %. Starting 0.6 s late 8.3 %, ending 0.3 s early 9.4 %. The user had 47.6 and 49.5 %. **Why it was that much is not known.** The next test stores what was written and how loud it was.

### After the first training by the user (25 December, 08:36 to 08:42)

**Hand signs.** The training broke the open hand: right in every picture before, in none after. The relaxed hand had been shown nearly open and won. Such examples are now left out when Iris starts, so the stored examples need no new training. One round taught, the other measured, both ways:

| | Stored examples as version 5 used them | Now |
| --- | --- | --- |
| Open hand | 12 % | 92 % |
| Fist | 75 % | 84 % |
| Two fingers | 93 % | 93 % |
| Pointing | 54 % | 57 % |
| Thumb and index | 77 % | 78 % |
| Thumb and middle | 70 % | 78 % |
| Thumb and little finger | 73 % | 79 % |

Price: a resting hand of somebody else is taken for a pinch in 0.3 % instead of 0.1 % of single pictures. The two rounds differ a lot (thumb and index 95 and 58 %), so pointing and thumb with index need more varied examples.

**Head and phone.** Both phone poses 100 %, but nothing was kept, because reading (39 %), thinking (30 %) and tablet (61 %) failed. The measure was wrong: "like nothing I was shown" counted as a mistake for work, although Guard does nothing then. Fixed. The examples of that run were not stored, so **it has to be done once more**. From now on both rounds are stored as numbers in `habit-rounds.json`.

**Mouthed words.** 116 takes of 14 commands: 84 done right, 1 wrong, 31 rejected. Fourteen other ways to compare were tried, none was clearly better. Weakest: Play or pause and Minimize (half), Next tab. More takes, or other words for those.

**Voice.** Not done yet with the new microphone settings.

### Needs Piyush

1. Restart Iris. It still runs the old code.
2. Training, Head and phone once more, 3 minutes.
3. Training, Voice, 4 minutes.
4. A Hardcore session with the tablet: phone in the lap for a minute, then drink from a bottle.

### Next

Read `habit-rounds.json`, `trainings.json` and `speech-tests.json` in `%APPDATA%\Iris`, then change the weakest point. For the hands: a training with more tilts for pointing and thumb with index, and a look at why the two rounds differ.

## Version 4

Follows `PROMPT-v4.md`. All six milestones are built. **Nothing here was tried with the user's own hand, eyes, voice or phone yet.** Numbers from other people's pictures and voices are named as such.

| Milestone | State | How it is known |
| --- | --- | --- |
| 1 One current activity, blocking | Done | Unit tests; `scripts/block.mjs` on real windows: normal, maximized, borderless full screen, second display, Chrome, Zen, two side by side |
| 2 Phone and doomscrolling | Done, weights set by hand | Unit tests, simulator, detector measured on COCO pictures, one still picture of a man with a phone through the real program |
| 3 Company, study room, study times, review | Done | Unit tests, simulator, sentences of the real local model |
| 4 Teach signs, movements and own gestures | Done, no real hand taught yet | Unit tests, simulator, IPN Hand videos |
| 5 Fixed language, own words, reading test | Done | 40 real German speakers (FLEURS), computer voices |
| 6 Spoken commands, study modes, parked thoughts | Done | Unit tests, simulator, computer voices through the real model |

### Phone detector (COCO val2017, score above 0.5)

The whole picture finds 22 % of the phones. With a hand in the picture 21 %, and 46 % when the area around the hand is looked at closely, 2 % wrong. The other signs (bent head, thumb, eyes) have to do the rest, and Iris asks when unsure.

### Local model (Qwen3.5 2B)

Titles it was tuned on 34 of 38, titles kept aside 23 of 24, no distraction called work there, 3.3 to 4.1 s. Check-in sentences: 8 of 8 usable, 1.8 to 3.3 s.

### Swipes

On other people's videos: left 48, right 49, up 52, down 44 of 52, 0.7 wrong per minute. Below the target, so all four are **off until the user has taught them** (Air, Teach my movements) and they reach 95 %. "Use anyway" turns one on without that. Other hand models were not compared: that only makes sense if the ring finger is still wrong after teaching.

### Dictation, words written wrong

| | Parakeet v3 | Canary 1B v2 |
| --- | --- | --- |
| Real speakers, quiet | 5.8 % | 5.0 % |
| Real speakers, three people talking behind | 19.0 % | 8.9 % |
| Computer voices, 20 electrical engineering sentences | 6.1 % | 6.6 % |
| Same, with people talking behind | 6.4 % | 7.3 % |
| Time for one second of speech | 30 ms | 99 ms |

In noise Parakeet switches to English in the middle. Canary cannot, so it is used for a fixed language. 25 own words changed nothing by mistake in 3064 words of other text.

### Spoken commands

17 commands by two computer voices, with the 149 real entries of the Start menu: 29 of 34 understood, 5 times nothing happened, never a wrong one. 8 of 8 sentences that are no command did nothing. "Leiser" was missed by both voices; "Lautstärke runter" is the way around.

### Load on mains, 8 threads, share of the whole processor

Idle 0.3 %, Guard with camera and a phone in the picture 6.6 %, everything on 8.9 %. Without a screen check running. **Not measured on battery.** Memory of the speech model: about 1.9 GB for Canary, 1.4 GB for Parakeet.

### Known limits

- A game in exclusive full screen cannot be covered. It is minimized instead (unit test only).
- `smoke posture` failed once in five full runs ("forgiven when the head comes up") and never in 18 runs of that part alone or under load. The cause is not known. The check now prints the state when it fails.
- The computer voices say some words wrongly themselves, so the errors on the 20 sentences are a rough number.

### Needed Piyush (replaced by the list of version 5)

1. Air, Teach my hand: 2 minutes. Then Teach my movements for the swipes you want.
2. Lips, Measure, Quiet room: 4 minutes. Add the words it got wrong under Your words and names.
3. Say "Öffne OneNote", "nächster Tab" and "merke dir Widerstände bestellen" with `Ctrl+Alt+S`.
4. A session without Paper: type for a minute, then hold the phone in the lap for 30 seconds. Then open TikTok in Zen.
5. When there is time: Measure in a noisy room, gaze on the tablet again (its error was 12.4 cm), and on battery `npm run real -- file.mjpeg --all`.

### Next at that time

Nothing is half built. Go on with the numbers from the list above: weights in `src/engine/phone.ts`, swipes in the Air page, own words in the Lips page.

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
