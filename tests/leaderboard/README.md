# Leaderboard test tools

Test data and helpers for the game leaderboards. None of this is loaded by the site.

| File | What it does |
|------|--------------|
| `generate-test-data.mjs` | Builds `players.json` (50 Indian-named players) and `records.json` (their scores in all 18 games). Deterministic: re-running gives the same result. |
| `offline-test.html` | Runs the real `highscore-manager.js` against `records.json` through a fake Firestore and checks sorting, ranks, medals, score and name display, variant sections, top-N windows and the name filter. Open it through a local server. |
| `../leaderboard.spec.js` | Playwright wrapper that fails if the page above reports a problem (`npm run test:portfolio`). |
| `seed.mjs` | Writes the records to your real Firestore, or removes them again. Dry run by default. |

## How the records are marked

The Firestore rules only allow the fields `score`, `playerName`, `userId`, `timestamp`, `date`, `gameVersion` and `variant`, so there is no `isTest` field. A test record is recognised by all three of:

- document id starts with `test-` (for example `test-snake-07-1`)
- `userId` is `test-seed-NN` (`NN` = 01 to 50, the same player keeps the same id and name in every game)
- `gameVersion` is `test-seed`

`seed.mjs` only writes or deletes documents that carry all three, creates with `create()` so an existing document is never overwritten, and never touches anything else.

## Steps

1. `node tests/leaderboard/generate-test-data.mjs` (needs Node 18+, writes the two JSON files here).
2. Serve the repo (`npm run serve`) and open `/tests/leaderboard/offline-test.html`, or run `npx playwright test leaderboard`.
3. To put the data on the live boards:
   1. `cd tests/leaderboard && npm install`
   2. Firebase console -> Project settings -> Service accounts -> Generate new private key. Save the file **outside this repository** and never commit it (`seed.mjs` refuses a key inside the repo).
   3. PowerShell: `$env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\keys\portfolio-games-admin.json'`
   4. `node seed.mjs` (dry run), then `node seed.mjs --apply`.
4. To remove it all again: `node seed.mjs --cleanup` (dry run), then `node seed.mjs --cleanup --apply`.

Client code can't write these records (the rules require `userId` to be the signed-in user and `timestamp` to be the server time), which is why seeding uses the Admin SDK. The Admin SDK bypasses the rules, so `seed.mjs` checks every record itself before writing.

## What the UI shows

- Non-variant games: top 10. Word Tetris and Tic-Tac-Overflow: top 50 read, then the best 5 per mode. There is no paging control, so "pagination" here means the top-N window (`offline-test.html` also checks that a wider query continues the narrower one without reordering).
- Those two games read one window of 50 across all modes. Once they hold more than 50 scores, a weak mode can be clipped from the board. Per-mode queries need a composite Firestore index (`variant` + `score`).
