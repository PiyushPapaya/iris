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

- All displays are put into one picture, because the model fails with two pictures. The picture is 1024 px wide, the size that was measured.
- An empty browser tab is never checked. There is nothing to judge.
- While an Iris window has the focus and no app was in front before, the topmost visible window counts as the app in use.
- The browser extension and Iris prove to each other that they know the pairing code. The code itself is never sent, so a program that takes the port first learns nothing.

- Open tabs come from the session file of Zen and Firefox, because Zen drops unsigned extensions at every restart. A worker reads it, only during a session. The address of the page in front is found by its title, and only if no other page has the same one.
- An open distracting tab is mentioned once and never punished. Only tabs used in the last 30 minutes count.
- A bent head counts from the user's own usual position, learned while typing or using the mouse. It is ignored in sessions with paper, because writing looks the same.

- A phone the detector sees under a bent head counts even if no hand was found around it. The hand model often misses a hand that holds something.
- Of the ideas for own features only "Where to go on" was built: one line when a session ends, shown before the next one, because starting is the hard part. It can be turned off.
- Rules of a study mode live only in its session.

- Looking down at the tablet is asked about, not judged: 25 s in Adaptive and Hardcore, 60 s in the other modes. No answer in 15 s counts as the phone, because the question comes with a sound. With sounds off it is only seen in the pill.
- The user's head habits are compared with examples (seven nearest), not with a trained network. 60 to 180 examples are too few for one, and a pose unlike all of them gets no answer. They count as a full sign from 0.7 on and as work below 0.25.
- "Tablet" as an answer quiets the question and "head down" for ten minutes, never a phone that is seen.

- Until 26 December: EfficientDet-Lite2 looks for the phone and for bottle, cup, food, book, remote control and laptop at once. On 400 pictures it took another thing for a doubtful phone in 1 % instead of 15 % with the small model, found about as many phones, and needs twice the time per look (56 instead of 27 ms).
- A cup, food or a book in the hand cancels weak signs only. A remote control does not, because phones are often called one.

- Guard's captures go through `Shield.without` (`src/main/ui/shield.ts`), which hides every Iris window, asks Windows whether it does, waits for two redraws and only then captures. With the switch off, Iris is missing for about a third of a second from a screen recording whenever Guard looks, which was accepted.
- With `--allow-capture` Guard sees Iris too, as before. It is only for photos of the design.
- Menus that Chromium opens as windows of their own (the lists in Settings) are not protected and never were. They are only there while the user holds one open.

## Camera

- Every use of the camera gets a fresh window. The old page stops the camera itself. If it does not within 1.5 s, its process is ended.
- The camera is shown as off only once it really is off.

- The camera is asked for 1280x720. Hands are looked for before the face, and the battery does not slow them down. While a hand is visible the face is looked at 12 times a second at most.

## Hands

- No greeting palm. A raised hand with a clear sign for a tenth of a second, a swipe, or a pinch that is seen closing starts control. The palm can be turned back on.
- Signs, pinches and swipes come from two small networks instead of finger distances. See `scripts/train`.
- A pinch only counts when the fingers were apart shortly before and the hand is calm. Hands that are lifted or lowered close the same way.
- A swipe also counts when the hand gets lost at its end, because fast hands blur.

- A fist opens the quick wheel, because that is what the user tried. It only counts when an open hand closed and stayed closed for a moment.
- The user's own examples correct the network instead of replacing it. Shapes unlike every example are left to the network. The second round of examples measures the first; if it is not better, nothing is kept.

- Little finger instead of ring finger: its tip is at the edge of the hand and seldom covered. The quick wheel and old settings moved over.

## Gaze

- One calibration per arrangement of displays. Displays and devices are surfaces of the same kind, each with its own points and its own measured error.
- The number shown for a display comes from five dots that were not used to fit it. They are added afterwards. For devices every point is left out once and guessed from the others, which makes corners look worse than they are.
- A Gaussian process on eye, eyelid and head numbers replaces the linear fit. Extra neural networks for gaze gained only 0.3 cm on real pictures, so there is none.
- Calibrations of version 1 cannot be converted and are ignored.

## Live view and recorder

- The live view is the camera window itself, made visible. Sending pictures to another window would have broken the rule that they never leave it.
- A look at the live view never controls anything. With Air Control off, the hand engine only runs to explain itself.
- The recorder stores the raw face points for eyes, brows, lips and head, not the whole face mesh, and the 3D hand points. That is enough to try other features later without a new recording.
- While recording, a larger phone detector (EfficientDet-Lite2), both detectors on an enlarged hand, and MediaPipe's gesture recognizer look at the same moments. Without pictures this is the only way to compare them later. They take a few hand frames per second away in the steps where they run, but not in the click, pinch and swipe steps.
- What a recording cannot answer: whether a higher camera resolution helps. That needs a second, short recording.
- Kept aside: tries 3, 6 and 9 of ten, the last 30 % of every continuous step, and two of the four check dots per display. The replay tool shows them only with `--held`.
- In the replay, gestures are judged with hand control already on. Otherwise a missed palm would count against every gesture after it.

## Installer

- MSI for the current user instead of NSIS. electron-builder has to start an unsigned helper to make an NSIS installer, and Smart App Control blocks that here. The MSI linker's lint pass is off because it needs admin rights.
- The program is not signed, so Smart App Control also blocks the installed app. No attempt is made to get around that.

## Design

- The question state of the pill is 440 px wide. Three answers do not fit into 380.
- Sessions longer than 120 minutes share dots in the report. The least focused minute decides the colour.
- Start, "Did you finish?" and the report are panels that grow out of the pill, not separate windows.

## Silent speech

- Dictation uses Parakeet TDT 0.6b v3 (CC BY 4.0) on the processor, in its own process that stays loaded while Silent Speech is on. Whisper ran on the graphics chip next to the screen model, was unloaded after five minutes and only began once the key was let go.
- Canary 1B v2 (CC BY 4.0) is used when the language is fixed, because it is told the language and made half as many mistakes in noise. Parakeet stays for "Automatic" and while Canary is not installed. Only one of them is loaded.
- Own words are put in by a tested function that compares letters and German sounds, not by a language model.
- A spoken command is read once as German and once as English, and compared with a fixed list: open answers, commands, study modes, Start menu. The spoken text itself is never run, opened or typed. An app starts by the id Windows lists, never by a path or address.
- If two things fit equally well, nothing happens. The action is shown for 0.7 s and Escape calls it off.
- Speech is cut at pauses after at least six seconds and written down while the person is still speaking. Shorter pieces cost accuracy.
- The microphone opens only while the key is held. The sound engine is prepared before, so the first word is not lost to it.
- A plain "um" is only removed when a pause follows it, because it is a German word.
- The microphone is opened without noise reduction and automatic volume. On ten real German speakers they raised the wrong words from 7.2 to 11.7 %. It stays open 0.3 s longer than the keys.
- The pill says "listening" only when the first sound has arrived.
- The dictation test stores what was written instead of its own fixed sentences. They are not the user's words.
- Every recording of the microphone has a number, and opening and closing wait for each other. Sound or an end from an older one is dropped.
- Two mouthed commands count as alike only if a take was really mixed up. The old comparison called all ten pairs of the user alike.

## Learning from use

- The journal is one line of numbers per second of a session, and every fifth second outside of one, in `%APPDATA%\Iris\journal`. App names, never titles; the name of an unknown site is part of a title, so the browser is named instead. Private and excluded windows have no name. 45 days, 400 MB at most, off under Settings, Your data.
- Eyes learn by themselves from clicks, the head from answers. Hand signs do not: a gesture followed by the mouse is only a hint that it was wrong, so it is written down and judged by `npm run learn`.
- What is looked at decides what the activity is called. It never counts against the user; only the window in front and visible distractions do.
- A face that vanished over the tablet counts as the tablet only if it was well inside the picture. At the edge it is somebody who leaves.

## The larger networks

- **UniGaze** (ViT-B/16) reads the line of sight. Smaller ones (L2CS, MobileGaze) were only 4 to 9 % better than MediaPipe's numbers and were rejected. Its licence forbids commercial use (ModelGo MG-NC-RAI-2.0): **if Iris is ever sold, it has to go.** Without it Iris works the old way. The weights are not in git; `npm install` downloads them and checks them.
- **RTMPose-hand** (Apache 2.0) places the joints. It is in `assets/models`.
- **D-FINE** medium, trained on Objects365 (Apache 2.0), finds things. It knows tablets and paper, which the 80 names of COCO do not. The small size found fewer phones and books, half precision was not faster. EfficientDet-Lite2 stands in where it does not run.
- All run in the camera window with onnxruntime-web. Only their numbers leave it.
- Every network has a thread and a runtime of its own (`aside.worker.ts`), so none waits for another. Within one, loading, freeing and running go through one queue, because a runtime does one thing at a time.
- Line of sight and hand joints run on the neural processor through WebNN: 6 and 5 times as fast, and out of the way of everything else. Things do not: slower there, and with different answers.
- The neural processor has to prove its speed when a network is loaded, because Chromium may quietly use a slower chip. Otherwise the graphics chip takes over.
- The finer hand network follows a hand from picture to picture. MediaPipe looks every 150 ms which hands there are, and at once when the finer one lost its hand. A hand that MediaPipe does not see is gone, whatever the finer one says.
- The face runs on the processor: as quick as on the graphics chip alone, and the hands need that one.
- Every network sends its own result with the time of its picture, instead of one message per picture.
- The threads get rules of their own for what they may load (`protocol.ts`). They hold pictures and do not take over the page's rules. The runtime needs `unsafe-eval` for WebNN, so only the threads allow it, not the page.
- Not done, because it would not help: reading fewer pixels back and cutting on the graphics chip (0.1 to 0.5 ms), a rate for the line of sight that follows the load (it has a chip of its own now).
- The line of sight is used only if every display and device was set up with it. Scores of the two ways cannot be compared.
- Points of the finer network tremble where a joint is hidden. Such a joint follows slower, the less surely it was seen.

## Signs, gaps and light

- Thumb up, thumb down and victory have a small network of their own beside the one for the other signs. Training that one again would change limits that were measured. It is asked only for signs that have an action.
- A sign has to be held for 0.4 s with a calm hand and counts once. Meanwhile nothing else starts, because two fingers also scroll.
- A guessed hand moves the cursor and does nothing else. All of Iris sees it as "no hand", so nothing can click with it by accident.
- Short exposure is off at first: it makes the picture darker, and cameras remember it. Iris puts the camera back to automatic whenever it opens it without this switch.
- The surface of the hand is drawn from the 21 joints with fixed thicknesses. It is for the eye only and nothing decides by it.

## Upper body

- MediaPipe Pose Landmarker full (Apache 2.0) on the processor. Lite is quicker, but crossed wrists tremble ten times as much.
- A hand belongs to the arm whose wrist is nearest at the time of the body's picture. One look that says otherwise changes nothing, three in a row do. Handedness from MediaPipe is not used, it flips when arms cross.
- The hand that steers keeps steering. The other one takes over only when the first was gone for half a second.
- A hand at neither arm belongs to somebody else, but only if both wrists of the user are seen.
- The neck is calculated from the jaw and the shoulders, and `body.ts` says so. No network finds it.
- Slouching and the like are learned while the user types, like the usual tilt of the head. They never make Guard sure of a phone.
- No outline of hair and clothes: it cost a third of the hands per second.

## Signs of the face

- Brows are measured from the own resting face and need both outer brows. The inner value alone also rises when somebody looks worried or up.
- Nothing counts for 0.7 seconds after the jaw moved up and down, a smile, a turn of the head or a look up. These rules took wrong signs in 13 minutes of talking from 13 to 0.
- A mouth only counts when it opens within a third of a second. A yawn opens slowly.
- A long blink counts when the eyes open again, up to 2.5 seconds. Longer is resting.
- "Twice" fires on the second raise, so "once" needs to be held for half a second. Otherwise each "twice" would begin with a "once".
- A hand at the user's arm may be further away from the face than other hands, but not anywhere, and the arm has to confirm it every two seconds.

## Places in the room

- Only directions are compared, never points on the plane of the display. That plane breaks down at large angles.
- A distance is only used when the three looks leave little choice, in practice below about 1.5 m. Beyond that a lean of 20 cm changes the direction less than the network is off.
- A place counts up to twice its own error, and the next one has to be clearly worse. Otherwise Iris says nothing.
- A display wins over a place behind it. A phone in the hand wins over a display only when the line of sight goes right through it.
- Places are kept away from Guard. Looking out of the window is thinking, not slacking.
- Where a thing in the hand is follows from the size of the hand, 9.5 cm from the wrist to the middle knuckle.

## Things

- The numbers of the names come from the list its makers published (`assets/models/things_fine.json`). It is in the repository because the camera window may not load anything over the network.
- A calculator and a phone share a place in the picture, the surer name wins. All other things that are only shown never hide a thing that Guard uses.
- 640 x 352 found a few more phones but cost three pictures of the hand per second. Dropped.
- Things that are only shown are written into the live view without a box. A box around a sofa would cover half the picture.
- When nobody touched keyboard and mouse for a second, Iris looks for a phone three times per second instead of once.

## Doomscrolling

- The phone counts after 5 seconds instead of 2, because a look of 3 seconds must be let go. A limit that stood at the old default of 2 is moved to 5, any other value stays.
- The calculator went from the things that are only shown to the things Guard knows. It speaks against the phone, like a cup.
- Head down and a moving thumb without anything like a phone no longer make Iris sure, it asks. That could be a calculator.
- Laptop feeds: a list of names in `rules.ts`. A page that was said to belong to the goal is never counted.
- `npm run replay` counts a phone as noticed within 6.5 seconds, the length of a recorded round. Before it was 5.

## Recordings

- Format 2. The number grows only when old programs can no longer read a file. The replay tool refuses files newer than itself.
- The time of a value is the time of its picture (`at`), and the line of sight has its own because it comes later.
- Names of places are stored once per recording, the pictures only carry their id.
- The two older phone detectors no longer run along in recordings.

## After the first try of version 6

- Swipes are on from the start, because a gesture that silently does nothing is worse than a rare wrong one. Settings with all four switched off are the old default and are turned on; any other choice stays.
- The head angle counts only as far as the calibration went, and not at all for which display it is.
- The button for silent speech takes one command and ends when the mouth rests for 0.7 seconds, or after 6. Dictation by button runs until "Done".
- The frame also shows on the window in use. A pinch still only brings other windows forward.
