# Iris v3: independent review

You are working in `C:\Users\nagpa\Projects\iris`. Another session worked on `PROMPT-v3.md`. Check that work with fresh eyes. Reply to me in German. Code, comments, docs and commits stay in English.

Trust nothing because a document, a commit message or an earlier report says so. Look at the code, run it and measure.

## 1. Understand the idea

Read `PROMPT-v3.md`, `PROMPT-v2.md`, `README.md`, `DECISIONS.md` and `PROGRESS.md`. Then tell me in at most 10 lines what Iris is supposed to do for me. Keep this in mind for everything below: Iris watches over my studying, following my eyes is the core, and all parts should work as one app.

## 2. Check every requirement

Do not change anything in this part. `git status` should look the same before and after, apart from generated files.

Go through every requirement in `PROMPT-v3.md`, and every one in `PROMPT-v2.md` that still applies. Give each one a status:

- **Proven on me:** my recordings or my own live test show it. Name the number.
- **Only tested artificially:** unit test or simulator.
- **Partly**, **missing** or **broken:** say what exactly, with file and line.
- **Not started:** a later milestone. That is not a fault.

Run `npm run check`, `npm run smoke`, `npm run replay` and `npm run replay -- --held`. Show real results, including failures. If there are no recordings, say so clearly: then no camera feature can be proven.

## 3. Look for problems

- **Eyes:** two displays, a display plugged in or out, no calibration, an outdated calibration, face not visible, bad light. Does anything count as "looking away" when it should be "unknown"?
- **Accuracy numbers:** was anything tuned on the held-out recordings? How much data is behind each number?
- **Guard:** follow at least five situations from signal to reaction: a lecture on YouTube, Shorts, a distraction on the second display, a phone in the hand, reading on paper without touching the laptop. Where could it accuse me wrongly, and where would it miss something?
- **Sounds and reminders:** do they stop when they should? Can they play during a break, while paused, or after the session?
- **Commands:** can a normal sentence trigger something? Can spoken text reach a shell, a path or a URL?
- **Privacy:** can a picture, raw sound or screen text reach the disk, a log or the network? Do the privacy gates hold for all displays?
- **Safety:** do `Ctrl+Alt+Space` and `Ctrl+Alt+Shift+Q` work in every state, also with a cover on screen and after a camera crash?
- **Load:** processor, graphics and memory with everything on.
- **Tests:** do they check behaviour, or would they also pass if the feature were broken?

## 4. Look at it as a user

Start the simulator, take screenshots of every changed screen and look at them. Does it feel like one study companion or still like separate features? Can I tell within a few seconds what Iris thinks I am doing? Is anything confusing, cut off or unnecessary?

## 5. Report, then fix

Report first:

1. Your verdict in two sentences: does Iris do its main job for me yet?
2. A table of all requirements with their status and proof.
3. Problems, worst first, each with file, line, a concrete example and a suggested fix.
4. The three changes that would help me most.
5. A live test of at most ten minutes that only I can do, with the expected result for each step.

Then **stop and ask me which problems to fix**. After my answer, fix them one by one, each with a test that fails first. Run all checks again and update `PROGRESS.md` so that it says only what is proven. Never push. Commits are mine alone, with no AI attribution.
