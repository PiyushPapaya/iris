# Progress

State: 26 December 2026. Version 6 follows `PROMPT-v6.md`, all nine milestones are built. What only Piyush can check is under "Needs Piyush" there.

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

## Version 6

Follows `PROMPT-v6.md`. The user asked for milestones 3 to 9 in one go, so nothing waits for a trial in between. **No number here comes from the user.** The camera is a composed test video (a still portrait, a phone, a cut-out hand that moves and swipes), or the data of other people is named.

### Milestone 1, screenshots

A switch under Settings decides whether screenshots show Iris (`src/main/ui/shield.ts`). `node scripts/shield.mjs` with real windows: hidden, 0 pixels of the pill, the control center and the live view in a screenshot from outside; shown, all of them. Guard's own capture code saw none of them in 20 of 20 captures, 333 ms each, with the switch either way. **Not shown:** the same inside a whole Guard session, because a private browser window was open and Guard then takes no capture, as intended.

### Milestone 2, speed

`node scripts/speed.mjs load.mjpeg 60`, laptop on mains, live view open, everything on. "Age" is the time from the arrival of the picture in the camera window to the result. What the camera itself needs before that is not in it, nor the way to the hand engine.

| | Goal | Before (25 s) | Now (60 s) | Now, live view closed (20 s) |
| --- | --- | --- | --- | --- |
| Hands per second | 20 | 9.6 | 27.1 | 30.0 |
| Age of a hand result, 95 % | 80 ms | 124 ms | 25 ms | 28 ms |
| Face per second | 12 | 5.7 | 15.8 | 16.0 |
| Line of sight per second | 5 | 2.6 | 8.0 | 4.2, asks for less |
| Things per second | 2 | 2.6 | 2.4 | 2.0, asks for less |
| Pictures drawn per second | | 10.0 | 27.7 | |
| Graphics chip | | 65 % | 60 % | 28 % |
| Neural processor | | 0 % | 21 % | 18 % |

Runs differ. Straight after a build the graphics chip was up to twice as slow; the worst run of the final version had 21.7 hands per second and 34 ms.

**The cause.** Everything ran one after the other for each picture. Time for one run, before: MediaPipe hands 24 ms, finer hand network 32, face 15, line of sight 53, things 81. Drawing (0.7 ms) and reading pixels back (0.1 to 0.5 ms) were not the problem, so nothing was changed there. A second program on the graphics chip matters: an Iris that was still running took about 35 % of it.

**What was done, in this order:**

| Step | Hands per s, age 95 % | Face | Sight | Things |
| --- | --- | --- | --- | --- |
| Line of sight and things on a thread of their own, results sent apart | 20.0, 93 ms, but the finer hand network dropped out | 7.8 | 4.0 | 1.7 |
| Line of sight on the neural processor | 17.2, 153 ms | 8.3 | 6.8 | 2.5 |
| Finer hand network on the neural processor, follows the hand between two looks of MediaPipe | 14.0, 128 ms | 9.7 | 6.4 | 1.9 |
| MediaPipe on threads of its own, the face on the processor, quick hands followed too | 18.3, 49 ms | 15.3 | 7.8 | 2.8 |
| Second look after a quick move, no second try at an unclear hand | 21.7, 26 ms | 15.8 | 7.9 | 2.5 |
| A check by MediaPipe no longer costs a picture | 26.3, 29 ms | 15.7 | 8.0 | 2.5 |

**The neural processor** works through WebNN inside the camera window, first try. One run alone, graphics chip and neural processor: line of sight 64 and 11 ms, hand 26 and 5 ms, things 67 and 102 ms. Things stay on the graphics chip: slower on the other one, and with different answers. Same pictures, other chip: line of sight at most 0.24° apart (5 pictures), hand joints 0.5 of 256 pixels apart on 4 of 5 pictures; on the fifth one joint jumped 74 pixels.

**Checks on quality:**

- A followed hand does not drift: 1.3 % of the hand size away from a fresh look at the same picture, 1.6 % in 95 % of 133 pictures. MediaPipe's own points are 5.5 % away.
- A hand that is covered suddenly is reported for at most 66 ms longer (one hand, some ten times).
- The face now runs on the processor. Its numbers differ a little from those of the graphics chip: on 5 pictures of two scenes the point of sight moved by 0.1 to 0.3 cm in one and 0.4 to 1.3 cm in the other. **The user's calibration was made with the old numbers**, so it may be slightly off. With the face on the graphics chip only 8.3 faces and 19.5 hands per second were left.
- 100 random changes of what is on, faster and slower than networks load: nothing broke, all networks ran afterwards.
- Hands now come without the face in the same message. That switched off the rule that ignores hands of other people; found by reading, fixed and tested (`user` in `signals.ts`).
- Limits in milliseconds that mean "in the next picture" grow with the pace of the pictures (`src/engine/pace.ts`). Click, swipe and wheel work in the tests at 7 and 10 pictures per second. Letting go of a held button takes 200 ms at a good rate and at most 440 ms at a very low one.
- `npm run check` parts, 380 tests; `npm run smoke` air fist teach own teachPause posture lap gaze displays lips record guard company without a failure; `scripts/live.mjs`: recordings hold 25 to 30 hands per second, no picture on disk.

**What does not work or is not known:**

- **Without the neural processor** (`--gpu`) the goals are missed: hands 7.2 per second and 246 ms, face 16.1, line of sight 3.8, things 1.9. That is fewer hands than before. This laptop does not need it.
- A hand that the finer network does not see clearly, for example one around a phone, is only followed by MediaPipe, 6 to 10 times per second.
- **On battery:** not measured.
- **Dim light:** whether the user's camera slows down is not known; the journal holds the light but not the pictures per second. The live view shows them.
- The first start of the neural processor took up to 12 s for the line of sight. Until then the old way stands in.
- WebNN is experimental in Chromium. An update of Electron can break it; `chip.ts` then falls back to the graphics chip.

### Milestone 3, hands

| Goal | State |
| --- | --- |
| At most 1 loss per minute in 3 minutes of normal use | **Not known.** Every loss is now logged with its reason, `npm run learn` counts them |
| Swipes 95 % in the user's second round | **Not known**, needs the Movements training. Other people: see below |
| Less than 1 wrong gesture in 10 minutes | **Not known** for the user |

- **Why a hand is lost.** Logged: speed, brightness, size, place, score, reason. The user's journal so far has no losses in it, because older versions did not write them. On the test video the reasons were a fast hand (gaps of 220 ms, just above what is bridged) and a tiny one at the edge of what counts.
- **A gap up to 200 ms is bridged.** The hand goes on where it was heading, marked as guessed and drawn faintly. The cursor glides on, everything else waits. A held button is still let go after 200 ms.
- **Tried and dropped:** looking for a quick hand where it should be by now. In place of the last position: 9 and 5 gaps above 200 ms instead of 2 and 3 in 12 s. As a second try after the last position: 0 and 4 instead of 3 and 1. No gain to be seen.
- **60 pictures per second:** asked for, but this camera offers only 30 in every format. So there was nothing to compare. **Short exposure** is a switch, off at first: whether this camera allows it shows only when it is open, and the blur was not compared.
- **Too dark:** the test video made darker step by step. Finer joints were surely seen in 39 % of the pictures at brightness 0.2, 20 % at 0.1, none at 0.06, and at 0.01 no hand was found at all. The pill says so below 0.12, after 3 s, at most every 10 minutes. The user's own light today was 0.49 to 0.72, so darkness is not the usual problem.
- **Swipes at the new speed**, 208 swipes of other people (IPN Hand), no network or limit changed:

| Pictures per second | Left | Right | Up | Down | Wrong per minute |
| --- | --- | --- | --- | --- | --- |
| 10, about the speed before milestone 2 | 46 of 52 | 44 | 42 | 43 | 0.5 |
| 15 | 48 | 46 | 44 | 43 | 0.7 |
| 30, now | 46 | 48 | 46 | 42 | 0.7 |

  The version before this milestone reads exactly the same swipes. The table of version 3 further down says a little more for up and right; the hand engine has changed since then.

- **Signs** on people of HaGRID that were not trained on: thumb up 94 %, thumb down 97 %, victory 94 %, other signs taken for one of them 2 in 10,000 single pictures. Held signs that fired in 76 minutes of other people pointing and swiping: one thumb up. Off until an action is chosen.
- **Surface of the hand** in the live view: calculated from the joints, no network.
- Speed with the user's own Iris running beside it, before and after this milestone: hands 19.4 and 18.7 per second, face 13.0 and 12.1, sight 8.0 and 7.4, things 2.0 and 2.1. A second Iris takes a third of the graphics chip, so these cannot be compared with the table of milestone 2.

### Milestone 4, upper body

| Goal | State |
| --- | --- |
| Live view shows brows, jawline, nose, lips, irises, neck, shoulders, arms | Done on the still portrait of the test video, **not tried on the user** |
| Goals of milestone 2 still hold | The body costs no hands: 19.5 and 17.4 per second with it, 19.4 without, all beside the user's own Iris |
| Hands are not swapped when they cross | Tests with made-up hands and arms, **not tried on the user** |

- **Lite or full** (MediaPipe Pose Landmarker, Apache 2.0), 109 people in COCO pictures and 50 noisy copies of one portrait. Middle error in shoulder widths, and trembling of the crossed wrists at 1280 x 720:

| | Shoulder | Elbow | Wrist | Trembling wrist | One run, processor / graphics chip |
| --- | --- | --- | --- | --- | --- |
| Lite | 0.10 to 0.13 | 0.13 to 0.14 | 0.11 to 0.13 | 36 to 42 px | 35 / 24 ms |
| Full | 0.09 to 0.10 | 0.10 | 0.09 | 4 to 6 px | 46 / 27 ms |

  Full it is, on the processor, so the graphics chip stays free. In the program 6.5 to 7 times per second, 82 ms old. Both left out about one visible joint in six. Hips are seldom in the picture at a desk.
- **Tried and dropped: the outline of hair, skin and clothes** (selfie segmentation, twice per second). It looked good, but on the graphics chip it took hands from 19.5 to 13.5 per second and on the processor to 9.9.
- **Slouching, leaning, an arm that reaches down** are shown in the live view and add at most 0.2 to the signs of a phone, never enough to be sure. Tests only.

### Milestone 5: signs of the face

Both brows up, twice up, mouth open, long blink. All off until an action is chosen (Air page). The Training page teaches them: ten seconds of resting face, one round that says how far your brows, mouth and lids go, one that only measures.

| Check | Result | Whose data |
|---|---|---|
| Wrong signs while talking, all four on | 0 in 13.4 minutes, 5 speakers | Public videos of speeches and an astronaut, the real face network |
| The same without the rules against talking, laughing and looking around | 13 in 13.4 minutes, all "mouth open" | The same videos |
| Talking, laughing, yawning, looking up, 10 minutes each | at most 1 each | Made up in `tests/face.test.ts` |
| Each sign at 12, 20 and 30 pictures per second | read once each | Made up |

Not known: how many of 10 brow raises are read for Piyush. No video of somebody who raises the brows on purpose was found. The second round of the training answers it. A sixth video was left out, the face in it was too small.

### Milestone 6: places in the room

The Gaze page has a part "In the room": add a window, a TV or any name, look at it from three head positions, done. Iris then says which place you look at, says nothing when it is not clear, and offers to join two places that lie too close. A test names ten places. The live view has a map from above and one button that starts the setup of the eyes.

| Check | Right | Wrong | Unknown | Whose data |
|---|---|---|---|---|
| Five places, 15 to 18 degrees apart, head turned as in the setup | 97 % | 0 % | 3 % | 28 people of Columbia Gaze, one picture per look |
| The same, head turned twice as far as in the setup | 85 % | 0.4 % | 15 % | The same people |
| Four places, 10 degrees apart | 85 % | 0.9 % | 14 % | The same people |
| Four places, 10 degrees apart, head turned twice as far | 66 % | 8.9 % | 25 % | The same people |

These people turned the head but did not lean, and everything was done on one day. The goals "on another day" need Piyush.

Found on the way: MediaPipe takes a laptop camera for a wider one than it is and puts everybody too close. On 2,975 pictures of 15 people the factor was 1.5. Iris uses that and corrects it with your own setup of the displays.

### Milestone 7: things

19 more names (sofa, TV or monitor, chair, bed, desk, lamp, plant, cabinet, clock, whiteboard, picture, speaker, headphones, glasses, watch, pen, calculator, backpack, camera). They are only shown. They travel in a field of their own that Guard does not read. Things that stand still are remembered for about half a minute. With a hint, or when a hand comes up, three of four looks go closely at the hand.

264 COCO pictures of people, input as wide as a camera picture, found above 0.4:

| | 512 x 288, kept | 640 x 352 |
|---|---|---|
| Phones | 33 of 75 | 37 of 75 |
| Bottles and cups | 82 of 111 | 90 of 111 |
| TV, sofa, chair, bed | 6/6, 12/17, 32/59, 5/10 | 6/6, 11/17, 33/59, 6/10 |
| Remote controls called a phone | 1 of 30 | 3 of 30 |
| In the program: hands per second | 17.8 | 14.7 |
| In the program: looks for things per second | 2.0 | 1.8 |

The larger size takes too much from the hands and calls more remote controls a phone, so it was dropped. Both speeds were measured beside Piyush's running Iris, which takes a part of the graphics chip.

How fast a phone is named, 12 phone pictures that appear one after the other in the real program: 8 were named, most within 0.5 seconds, the slowest after 1.3. The other 4 stayed at 0.33 to 0.39 for the network, which is a hint but no name. COCO has no calculators, so a calculator next to a phone is only tested with made-up answers.

### Milestone 8: doomscrolling

New signs: the thumb goes back and forth for more than 10 seconds with pauses under 4 seconds on a hand that rests, and the line of sight meets the phone. They join phone in hand, head down and untouched keyboard. Without anything like a phone in the picture Iris only asks. On the laptop, 30 seconds of scrolling in a feed count. The live view lists every sign with its seconds.

| Made-up rounds of 30 s, not a person | Noticed |
|---|---|
| Thumb scrolling, phone recognized in 15 to 87 % of looks | at least 9 of 10 |
| Writing on paper, reading on the tablet, drinking, calculator, calculator not recognized, 3 s look at the phone | 0 of 10 each |

The rounds go through the real signs and the real Guard, but hand and face are computed. The goal with a real person is open. Whether the touchpad of this laptop reports its scrolling the same way as a mouse wheel is not tested.

### Milestone 9: ready to train on

Recordings have format 2: body points with visibility, the joints of both hand networks with their certainty, the 52 face values, line of sight and what it met, things and places. Every entry carries the time of its picture. MediaPipe says only how sure it is of a whole hand, the finer network says it for every joint. Old recordings are still read.

One recording with the test video as camera (10 s): 26 looks of MediaPipe, 101 hands of the finer network, 24 bodies, 24 faces with 52 values, 16 lines of sight, 2 looks for things. All passed, and `npm run replay` reported each part. There are no recordings of Piyush yet, so nothing was trained.

Dropped: two older phone detectors that ran along in recordings only to be compared. Nothing read them, and they held up everything else (age of a hand 22 to 33 ms with them and once 430, 14 to 17 ms without).

Beside a second Iris everything ran at about half the rate that was asked for while recording. Alone it holds: hands 24.4, face 4.6 of 5, things 1.4 of 1.5, body 4.6 of 5 per second.

How many examples a small network needs to beat the seven nearest, on hands of other people (HaGRID, 8 signs, 800 test hands, 5 draws):

| Examples of each sign, each from another person | Seven nearest | Small network |
|---|---|---|
| 5 | 73 % | 94 % |
| 20 | 94 % | 97 % |
| 80 | 97 % | 98 % |
| 320 | 98 % | 98 % |

### After the first try by the user (26 December, 13:43 to 14:04)

- **The line of sight was never used.** The phone and the paper had been set up before it existed, and one such device switched it off for both displays. So a turned head did not work, and 3 clicks on the second display were read as "phone". Devices from before now wait until they are set up again. A display from before still switches it off. On the user's 21 stored clicks with a line of sight the display is right in 18, as before: two of the three that were "phone" are "tablet" now.
- **Turned head.** With the user's own calibration and the head angle changed by up to 70 degrees on paper: right display 99 % (before the change to the fit 44 to 92 %), 1.4 to 1.9 cm off instead of up to 6.8. Same samples as in the fit, so this shows that the angle does no harm, not how exact it is live.
- **Faces from the side**, other people (Pointing'04): the face is found in 91 of 96 pictures at 60 degrees, 83 of 96 at 75, 58 of 96 at 90 (before 90, 82, 50). Beyond that there is no face, so no line of sight. The face now counts by its distance, not by how narrow it looks.
- **Hand that stood still**: when nobody looked for hands any more, the last ones were still sent and drawn. Test video, hands switched off: 2 hands before, 0 now. A network that does not answer for 30 seconds is started again.
- **Swipes** were off until they were taught, and nobody had taught them. The journal has one that was seen and did nothing. They are on now. With other people's landmarks (IPN Hand, every fourth video, 15 pictures per second) 45 of 52, 0.5 wrong per minute. Not measured with the user. A test video with a victory sign that rushes past gives none, that is no swipe hand.
- Tried and dropped: asking MediaPipe at once for unsure hands, a third close look, filling the gap of a lost hand with a straight line, and calling a jump of a lost hand a swipe (2.0 instead of 0.5 wrong ones per minute, none more found).
- **Silent speech and dictation** ran into each other: an open mouth while dictating started the lips, and a hand resting with thumb and finger together called the command off. Each has its own button now, and the three likeliest commands show while the mouth moves. The user's own 116 takes, each judged without itself: the first guess is right in 99.
- **Frame around the looked-at window**: only windows not in use had one, and that of a maximized window lay outside its display. Now every window has it, on every display.
- **Learning by itself**: a click far from the look was thrown away, 22 of 27 today. Four in a row that are off by the same way are learned now. The journal also keeps where on the display a click was.

### Speed at the end

Live view open, test video, line of sight, hands, body, face and things together, 25 seconds:

| Per second | Milestone 2, alone | At the end, alone | At the end, beside a second Iris | Goal |
|---|---|---|---|---|
| Hands | 27.1 | 21.7 | 17.1 | 20 |
| Face | 15.8 | 13.8 | 11.2 | 12 |
| Line of sight | 8.0 | 7.9 | 7.4 | 5 |
| Things | 2.4 | 2.3 | 2.0 | 2 |
| Body | none | 7.2 | 6.8 | none |
| Age of a hand | 25 ms | 9 ms | 13 ms | 80 ms |

All goals hold. Following the body costs about a fifth of the hands per second. Not measured: on battery, and with a real camera.

### Needs Piyush

1. Start Iris again. It was ended by a test on 26 December, and the new version is built.
2. Live view, "Set up your eyes", then Gaze, places in the room, with the test at the end. The test once more on another day.
3. Hold the phone and scroll for 30 seconds in a session, then write, drink and use the calculator.

### Next

Resting face and brows (Training, 1 minute). Record examples, then `scripts/train/own.py`. The hand engine still counts from the moment a result arrives, not from the time of its picture.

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
