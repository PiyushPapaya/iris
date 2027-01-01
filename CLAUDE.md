# Iris

Start with `PROGRESS.md` (state, known problems) and `DECISIONS.md` (why things are the way they are). Newest facts win. If code and document disagree, the code is right.

## Check
- Everything: `npm run check` (types, lint, 447 tests, about 1.5 minutes)
- One file: `npx vitest run tests/hands.test.ts`
- In the real app: `npm run smoke`, pictures with `npm run shots`
- Without camera and real clicks: `npm run dev:sim`

## Gotchas
- Never run two things at once that use the camera or the graphics chip. It spoils the measurement.
- Smart App Control blocks unsigned native modules and the installed build. Check before adding a dependency; `npm run dev` works.
- `npm run replay -- --held` is only for reporting. Never tune anything on it.
- Everything stays local. Ask before adding network access, weakening a privacy rule, or touching recordings, calibration or settings in `%APPDATA%\Iris`.

## Done means
Check passes, the fitting part of smoke passes, numbers before and after are in `PROGRESS.md`, including what failed.
