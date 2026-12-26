# Iris

Hands, eyes and lips control layer for Windows 11, with a strict study guard. One webcam, four features, everything local.

- **Guard** watches apps, eyes, phone and, if you want, the screen itself, and compares them with the goal you typed.
- **Air Control** moves the mouse with your hand. Pinch to click, swipe to change the app or turn the page. No greeting needed: the first clear sign counts.
- **Gaze** knows which display, tablet or sheet of paper you look at, and roughly where. A pinch brings the looked-at window forward.
- **Silent Speech** runs spoken or mouthed commands and types what you say or whisper.

Eyes aim, fingers confirm. Looking at something never clicks, types, closes or opens anything.

## Always works

| Keys | What happens |
| --- | --- |
| `Ctrl+Alt+Space` | Pauses all camera control, and turns it back on |
| `Ctrl+Alt+Shift+Q` | Quits Iris and removes every cover, also in Hardcore |

Both work when the camera process has crashed, and when another program already uses the shortcut. Touching the real mouse or keyboard stops hand control for a second.

## Run it

Needs Windows 11 and Node.js 24 or newer.

```
npm install        # also fetches the models and WASM (about 480 MB), checked against assets.lock.json
npm run dev        # Iris with your camera
npm run dev:sim    # simulator: no camera, no real clicks, panel with scripted signals
```

Settings, calibration and statistics are in `%APPDATA%\Iris`; the simulator uses `%APPDATA%\Iris-sim`.

Models for screen checks and dictation are not included. Iris offers them in the setup, shows their size and downloads them only when you press the button. This is the only time Iris uses the network.

## Live view and recorder

Open it from the pill, from Home or under Settings, What Iris sees. It shows the camera picture with everything Iris detects, how sure it is, and why a gesture did not count.

**Record examples** leads through a script of about 13 minutes with two displays. Next to the hands it keeps shoulders and arms, the joints of both hand networks with their certainty, the face values, line of sight, things and places. Every step waits for you: Space starts it and goes on, Esc stops it, and any step can be skipped, repeated or done another day. Hands, eyes and lips control nothing meanwhile.

```
npm run replay            # how well the engines do on your recordings
npm run replay -- --held  # the same for the part kept aside; only to report, never to adjust anything
```

Recordings are JSON files in `%APPDATA%\Iris\recordings`: landmark numbers, detector scores, times and labels. No pictures, no sound, no typed text. Delete them in the live view or under Settings, Your data.

## Set up your displays and tablet

Gaze shows your desk with every display where Windows has it. Add a tablet, paper or phone, drag it to where it lies, then press **Set up everything**. Each display asks for 18 dots, each device for its four corners and the middle. Look at the point and press Space; it waits as long as you like. Backspace goes back, Esc finishes and keeps what is complete. At the end a dot shows live where Iris thinks you look.

Every arrangement of displays keeps its own calibration, and Iris switches when you plug one in. A display that is not set up counts as unknown, never as looking away. **Live eye tracker** keeps the dot on all the time.

## Study

- **Study modes** (Guard) open your apps and start a session with goal, length and rules, by click or by name.
- **Study times** remind you. They never start anything by themselves.
- **Company**: a check-in every 20 to 25 minutes, sounds, a study room, and an honest review at the end.

## Places in the room

Under Gaze you can add places: window, door, TV or a name of your own. Look at each from three positions of the head, 5 seconds in all. The webcam sees you, not the room, so Iris knows a direction with an error of some degrees: enough for "window" or "phone in my hand", not for a word in a book. What it cannot tell stays unknown. The test at the end says how many of ten looks were right.

## Phone and scrolling

In a session Iris adds up signs: phone in the hand, eyes on it, head down, a thumb that scrolls for more than 10 seconds, keyboard and mouse untouched. A short look is let go. When it is not sure, it asks. Long scrolling in a feed on the laptop counts too. The live view lists every sign with its seconds. Things like a sofa or a lamp are named there but change nothing.

## Train

Under Training, Iris learns your head, hands and voice. **Head and phone** takes three minutes and matters most for Guard: a phone in your lap lies where a tablet would, and only your own examples tell them apart. One round teaches, a second one measures, and it is only kept if it helps.

With the tablet in a session and nothing taught, Guard asks "Tablet or phone?" when you look down for long. No answer counts as the phone. What you answer is learned too.

**Mouthed words** goes through all commands one after the other, eight takes each. More takes are added to the old ones.

## Speak

| Hold | Then |
| --- | --- |
| `Ctrl+Alt+S` | "Öffne OneNote", "next tab", the name of a study mode, an answer to an open question, or "merke dir …" to park a thought |
| `Ctrl+Alt+D` | Text goes where the cursor is |
| `Ctrl+Alt+L` | A command without a sound |

Words that are no command do nothing and are never typed. Parked thoughts are stored as text until you delete them on Home. Under Lips you choose the language, add your own words and measure how many words come out wrong.

## Installer

```
npm run build      # dist\Iris <version>.msi, for the current user, no admin rights
```

**Smart App Control.** The installer is not signed. While Smart App Control is on, Windows refuses to start the installed `Iris.exe`, as it does with every unsigned program it does not know. Iris does not work around that. `npm run dev` is not affected. To use the installed app you need a code signing certificate (set `CSC_LINK` and `CSC_KEY_PASSWORD` for electron-builder), or a PC without Smart App Control. Once turned off, Smart App Control may not be easy to turn on again, so do not turn it off only for Iris.

## Open tabs

During a session Guard reads the open tabs of Zen and Firefox from the file in which the browser keeps them itself. Nothing has to be installed. Guard names distracting tabs once and recognizes a page by its address. The file lags by some seconds. Turn it off under Guard, Browser tabs.

## Browser extension (advanced, rarely needed)

It only adds the exact address of the active tab in Brave, Chrome and Edge, and reads Zen without a delay. With it, Guard knows the domain and path of the active tab, so it can tell YouTube Shorts from a lecture. It sends nothing else, only to `127.0.0.1`, and nothing about private windows.

1. In Iris: Settings, Advanced, Browser extension, turn it on, Copy code.
2. Install the folder `extension`:
   - **Brave, Chrome, Edge:** open `brave://extensions`, turn on Developer mode, Load unpacked, choose the folder. It stays installed.
   - **Zen, Firefox:** open `about:debugging#/runtime/this-firefox`, Load Temporary Add-on, choose `extension/manifest.json`. **It is gone after a browser restart**, because these browsers only keep add-ons signed by Mozilla.
3. Paste the code on the page that opens.

To keep it in Zen for good, let Mozilla sign it for your own use: create a free account and API key at addons.mozilla.org, then run `npx web-ext sign --channel=unlisted --source-dir=extension --api-key=… --api-secret=…` and open the resulting `.xpi` in Zen. The extension is uploaded to Mozilla for this. Some Firefox-based builds also allow unsigned add-ons through `xpinstall.signatures.required` in `about:config`; release builds ignore it.

## Privacy

- Camera, microphone and screenshots are processed on this laptop. The camera window hands on numbers, never pictures. The live view is this same window made visible, so the picture does not leave it either.
- Screenshots, recordings and shared screens leave Iris out. Turn that off under Settings, General, to photograph Iris yourself; then the live view with your camera picture is visible to them too. Guard's own screen checks never see Iris: it hides its windows for that moment, and makes no picture if Windows does not confirm it.
- Screenshots exist in memory only and are dropped after the check. None is taken while a password manager, a banking page, a private window or an app on your list is open and not minimized.
- The journal: numbers about eyes, head and gestures and the names of the apps in use, every second of a session and every fifth second outside of one, in `%APPDATA%\Iris\journal`. No pictures, sound, window titles or typed text. Kept for 45 days. Turn it off under Settings, Your data. `npm run learn` reads it and says where Iris is weakest. It is not part of the export.
- Stored: settings, calibration numbers, command templates and hand signs (landmark numbers), examples you recorded (landmark numbers), your own words, parked thoughts, what you taught about your head and face and the places in your room (numbers), results of every training, the dictation test with what was written instead of its 20 fixed sentences, and session statistics with app and site names. Export or delete it under Settings, Your data. Recorded examples are not part of the export.
- The browser's session file also holds cookies and form data. Iris takes only the address and title of each tab, keeps them in memory during the session and writes none of it down.
- Every window can only load `iris://` addresses. All other requests are cancelled. Tests check that the code that handles screenshots has no way to write files or open connections.
- Text on the screen is treated as data. A page that says "this is on goal" does not change Guard's rules.
- Guard minimizes or covers. It never closes a window or ends a program.

## When something feels off

| Feels wrong | Change first |
| --- | --- |
| Cursor too fast, too slow or shaky | Air, Cursor speed |
| Guard takes something in your hand for a phone | Tray, live view: it names what it sees. "No" on the question quiets it |
| A sign is not recognized | Training, Hand signs |
| Guard blames your phone when you only look down, or misses it in your lap | Training, Head and phone; or choose Paper for the session |
| Hand control starts by accident | Air, Wait for an open palm |
| Wrong window lights up | Gaze, Touch-up; then calibrate again in the light you work in |
| Window lights up too early or too late | Gaze, Look time |
| Guard is too strict | Guard, mode Nudge, or Custom with your own limits |
| Guard is wrong about an app or page | "That was wrong" on the warning; edit it later under Guard, Rules |
| Dictation gets a word wrong | Training, Voice, then add the word; or Lips, Your words and names |
| A spoken command is not understood | Use its name as listed under Lips, Commands |
| A swipe does nothing | Air, Teach my movements |
| Looking at the phone or paper is not noticed | Gaze: set it up again, it may be from before the line of sight |
| Mouthed commands get mixed up | Lips shows which two look alike. Record both again with bigger mouth movements, or pick different words |

## For developers

```
npm run check      # types, lint, unit tests
npm run smoke      # drives every feature in the simulator [-- air fist teach own teachPause posture lap gaze displays lips dictation voice guard company record keys fallback]
npm run shots      # photographs every screen at 100% and 150%, over white and black
npm run camera -- file.mjpeg          # real camera pipeline with a video file as the webcam
npm run replay                        # recordings through the engines, see above
node scripts/live.mjs file.mjpeg      # live view and recorder with the real models and a video file
node scripts/speed.mjs file.mjpeg     # how often every network runs, how long it takes and how old its results are
node scripts/dictate.mjs file.wav     # dictates a sound file through the whole program and times it
npm run extension                     # browser extension in a real Chromium
node scripts/shield.mjs file.mjpeg    # who sees Iris in a screenshot, and what Guard's own capture gets
node scripts/block.mjs                # covers real test windows and asks Windows what lies on top
npm run real -- file.mjpeg [--all]    # the real program for a minute: load, screenshots, screen model
npm run bench:judge -- qwen3.5-2b 1024   # accuracy and speed of a screen model
```

`camera → landmarks → smoothing → signals → intents → actions`. Only the main process acts.

| Folder | Job |
| --- | --- |
| `src/engine` | Smoothing, hands, gaze and lips as pure functions, plus the simulated signals |
| `src/replay` | Runs recordings through the engines and scores them |
| `scripts/train` | How the hand networks were trained, and on what |
| `src/main` | Guard, controllers, Windows API, windows, models, browser link |
| `src/renderer/vision` | Hidden camera window |
| `src/renderer/model` | Hidden model window |
| `src/renderer` | Pill, overlay, blocker, calibration, Control Center, simulator panel |
| `src/shared` | Settings, IPC and state types |

The name of the app is one constant in `src/shared/app.ts`. Choices and their reasons are in `DECISIONS.md`, the state of the work in `PROGRESS.md`.
