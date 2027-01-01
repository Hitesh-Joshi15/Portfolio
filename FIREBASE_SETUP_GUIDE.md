# Firebase Setup Guide

This guide documents the Firebase integration used for global game leaderboards, including setup, configuration, internal behavior, and troubleshooting.

---

## 1. Current Integration Scope
The site uses Firebase compat SDK (loaded via CDN) for:
- **Firebase App** initialization
- **Anonymous Authentication** (no user sign-up required)
- **Cloud Firestore** for leaderboard persistence with offline caching

### Files Involved
| File | Role |
|------|------|
| `index.html` | Loads Firebase SDK scripts in correct order |
| `firebase-config.js` | Initializes Firebase app, Firestore, and anonymous auth |
| `highscore-manager.js` | Reads/writes leaderboard data via Firestore |
| `typing-game.js` | GameHub; lazy-loads each game's file from `games/` (and its data file) on first open |
| `games/*.js`, `word-tetris.js` | Game classes that call HighScoreManager on completion |

---

## 2. Firebase Project Setup
1. Create or open a Firebase project in [Firebase Console](https://console.firebase.google.com).
2. Add a **Web app** and copy its config object.
3. Enable **Cloud Firestore** database (start in production mode, then apply rules below).
4. Enable **Authentication** → Sign-in providers → **Anonymous** (toggle on).

---

## 3. Configure firebase-config.js

Update the `firebaseConfig` object with your project values:
```javascript
const firebaseConfig = {
    apiKey: "your-api-key",
    authDomain: "your-project.firebaseapp.com",
    projectId: "your-project-id",
    storageBucket: "your-project.appspot.com",
    messagingSenderId: "123456789",
    appId: "1:123456789:web:abcdef"
};
```

**Note:** These values are public (embedded in client-side code). Security is enforced via Firestore rules, not by hiding the config.

### What firebase-config.js Does Internally
1. Calls `firebase.initializeApp(firebaseConfig)` — creates the Firebase app instance.
2. Creates Firestore reference: `window.firebaseDB = firebase.firestore()`.
3. Calls `firebase.auth().signInAnonymously()` — creates an anonymous user session.
4. On auth success: sets `window.firebaseAuthReady = true` so game scripts know auth is available.
5. Calls `db.enablePersistence()` as best-effort offline caching (allows scores to be queued if offline).
6. Catches `failed-precondition` (multi-tab conflict — persistence only works in one tab) and `unimplemented` (browser doesn't support IndexedDB persistence). Both are logged but non-fatal.

---

## 4. Required Script Order in index.html

Firebase SDK scripts must load in this exact order before any game scripts:
```html
<!-- 1. Firebase core -->
<script src="https://www.gstatic.com/firebasejs/10.x.x/firebase-app-compat.js"></script>
<!-- 2. Firestore -->
<script src="https://www.gstatic.com/firebasejs/10.x.x/firebase-firestore-compat.js"></script>
<!-- 3. Auth -->
<script src="https://www.gstatic.com/firebasejs/10.x.x/firebase-auth-compat.js"></script>
<!-- 3b. App Check (see section 11) -->
<script src="https://www.gstatic.com/firebasejs/10.x.x/firebase-app-check-compat.js"></script>
<!-- 4. Your config (uses firebase global) -->
<script src="firebase-config.js"></script>
<!-- 5. Score manager, then the game hub (it fetches each game from games/ when opened) -->
<script src="highscore-manager.js"></script>
<script src="typing-game.js"></script>
```

**Why order matters:** Each compat script extends the global `firebase` object. If `firebase-config.js` runs before the SDK scripts, `firebase.initializeApp` is undefined. If game scripts run before config, `window.firebaseDB` is undefined.

---

## 5. Firestore Data Model

### Collection Structure
```
/leaderboards
  /{gameName}          (e.g., "typingGame", "memoryGame", "wordTetris")
    /scores
      /{auto-generated-id}
```

### Document Fields
| Field | Type | Description |
|-------|------|-------------|
| `score` | number | The player's score (meaning varies by game) |
| `playerName` | string | Player-entered name (1–50 chars) |
| `userId` | string | Anonymous auth UID (auto-assigned) |
| `timestamp` | Firestore Timestamp | Server-generated write time |
| `date` | string | Human-readable date string for display |
| `gameVersion` | string | Version identifier for future compatibility |

### How Game Names Map
Games use their class name or a short identifier as the Firestore collection key:
- TypingGame → `typingGame`
- MemoryGame → `memoryGame`
- ReactionGame → `reactionGame`
- CodeQuiz → `codeQuiz`
- WordTetris → `wordTetris`
- TerminalHacker → `terminalHacker`
- BinaryConverter → `binaryConverter`
- CSSBattle → `cssBattle`
- RegexGolf → `regexGolf`
- Minesweeper → `minesweeper`
- PathFinder → `pathFinder`
- Tic-Tac-Overflow → `ticTacOverflow`
- Snake → `snake`
- Breakout → `breakout`
- Bug Ninja → `bugNinja`
- Pipeline Runner → `pipelineRunner`
- Friday Deploy → `fridayDeploy` (lower = better)

---

## 6. Recommended Firestore Rules

These rules match the current client-side write pattern and enforce **per-game score caps** so out-of-range values can never reach a leaderboard, even from a spoofed client:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /leaderboards/{gameName}/scores/{scoreId} {

      // Highest score each game can legitimately produce.
      // Unknown/new games fall back to the generic 100000 ceiling.
      function maxFor(g) {
        return {
          'codeQuiz': 11,           // 1 pt per question, 11 questions
          'terminalHacker': 100,    // one mission per submission, 100 max
          'sqlDetective': 100,      // one case per submission, 100 max
          'cssBattle': 100,         // 25 + 35 + 40 round marks
          'typingGame': 1000,       // ~18 pts/snippet, 60s — 1000 is unreachable
          'regexGolf': 1250,        // 5 holes x (100 + 100 + 50)
          'binaryConverter': 2000,  // 40 pts/answer ceiling with streaks
          'minesweeper': 2500,      // (100 + 300 + efficiency) x 2 hard cap
          'memoryGame': 500,        // moves (lower = better)
          'reactionGame': 100000,   // avg ms incl. 5000ms penalty rounds
          'wordTetris': 100000,     // open-ended
          'pathFinder': 100000,     // cumulative, open-ended
          'ticTacOverflow': 1000,   // 3 rounds x (250 + 3 x 25 speed) + 25 sweep (Hard)
          'snake': 10000,           // 10 pts/food on a 20x20 board (3970 max)
          'breakout': 5000,         // 389 brick hp x 10 + level bonuses + lives (4940 max)
          'bugNinja': 5000,
          'pipelineRunner': 100000, // endless runner, open-ended
          'fridayDeploy': 1000      // lower = better
        }.get(g, 100000);
      }

      // Floors for lower-is-better games (blocks impossible "records").
      function minFor(g) {
        return {
          'memoryGame': 8,    // 8 pairs — can't win in fewer moves
          'reactionGame': 80, // faster than any human reaction
          'fridayDeploy': 0
        }.get(g, 0);
      }

      // Anyone can read leaderboard scores
      allow read: if true;

      // Only authenticated users can create scores, with strict validation
      allow create: if
        request.auth != null &&
        request.resource.data.keys().hasOnly(
          ['score', 'playerName', 'userId', 'timestamp', 'date', 'gameVersion', 'variant']
        ) &&
        request.resource.data.score is int &&
        request.resource.data.score >= minFor(gameName) &&
        request.resource.data.score <= maxFor(gameName) &&
        request.resource.data.playerName is string &&
        request.resource.data.playerName.size() > 0 &&
        request.resource.data.playerName.size() <= 50 &&
        request.resource.data.playerName.matches('[^<>]*') &&
        request.resource.data.playerName.lower() != 'anonymous' &&
        request.resource.data.userId == request.auth.uid &&
        request.resource.data.timestamp == request.time &&
        (!('date' in request.resource.data) ||
          (request.resource.data.date is string && request.resource.data.date.size() <= 20)) &&
        (!('gameVersion' in request.resource.data) ||
          (request.resource.data.gameVersion is string && request.resource.data.gameVersion.size() <= 10)) &&
        (!('variant' in request.resource.data) ||
          (request.resource.data.variant is string && request.resource.data.variant.size() <= 40));

      // Scores are append-only — no edits or deletions from client
      allow update, delete: if false;
    }
  }
}
```

**Why these constraints:**
- `request.auth != null` — requires anonymous auth (minimum identity).
- **Per-game caps (`maxFor`/`minFor`)** — a spoofed `submitGlobalScore(99999)` call bounces for every game with a known ceiling (e.g. Code Quiz caps at 11). Lower-is-better games also get floors (a 1ms "reaction time" is rejected).
- `keys().hasOnly([...])` — no extra fields can be smuggled into score documents.
- `score is int` — the client always sends `Math.floor()`ed integers.
- `playerName.matches('[^<>]*')` — blocks HTML tags at the database layer (the client also escapes on render — defense in depth).
- `playerName.lower() != 'anonymous'` — a name is mandatory; the game asks for one before a global submit and keeps the score on the device if the player cancels.
- `timestamp == request.time` — forces `serverTimestamp()`; client-supplied times are rejected.
- `date`/`gameVersion`/`variant` — optional, but type- and length-checked when present.
- `userId == request.auth.uid` — ties score to auth session, prevents impersonation.
- No update/delete — append-only makes the leaderboard tamper-resistant from the client.

**When adding a new game:** add its collection key and realistic max to the `maxFor` map (it still works without — you just get the generic 100000 ceiling until you do).

---

## 7. How Submission Works Internally

Inside `highscore-manager.js` → `submitGlobalScore(score)`:

```
1. Check: Is window.firebaseDB available?
   └── No → return false (Firebase not loaded)

2. Check: Is window.firebaseAuthReady true?
   └── No → Wait with retry (500ms interval, 3 attempts)
       └── Still no → Attempt firebase.auth().signInAnonymously()
           └── Wait for resolution

3. Get current user UID: firebase.auth().currentUser.uid

4. Write document to Firestore:
   firebaseDB.collection('leaderboards')
     .doc(gameName)
     .collection('scores')
     .add({
       score, playerName, userId,
       timestamp: firebase.firestore.FieldValue.serverTimestamp(),
       date: new Date().toLocaleDateString(),
       gameVersion: '1.0'
     })

5. On success: invalidate cached top-scores (set cache timestamp to 0)

6. Return true
```

---

## 8. How Reads Work Internally

### getGlobalTopFive()
```
1. Check short-lived cache (1-minute TTL)
   └── Cache valid → return cached results

2. Query Firestore:
   .collection('leaderboards/{gameName}/scores')
   .orderBy('score', direction)   // 'desc' for higher-is-better, 'asc' for lower-is-better
   .limit(5)
   .get()

3. Map documents to { score, playerName, date } objects

4. Store in cache with current timestamp

5. Return array
```

### getGlobalHighScore()
Same as above but `.limit(1)` — returns single top score. Uses same cache.

### showLeaderboard(waitForSubmission)
```
1. If waitForSubmission === true → delay 500ms (allow Firestore propagation)
2. Call getGlobalTopFive()
3. Render modal with ranked score cards
```

---

## 9. Verification Checklist
- [ ] `firebase-config.js` logs "Firebase initialized successfully" in console.
- [ ] Console shows "Anonymous authentication successful".
- [ ] Complete a game and submit score — no console errors.
- [ ] Open leaderboard modal — recently submitted score appears.
- [ ] In Firebase Console → Firestore → navigate to `leaderboards/{gameName}/scores` — document exists with correct fields.
- [ ] Offline persistence: disconnect network, complete a game, reconnect — score should sync.

---

## 10. Common Issues and Solutions

| Symptom | Cause | Solution |
|---------|-------|----------|
| `permission-denied` error on write | Firestore rules don't match write pattern | Update rules per Section 6 |
| `auth/operation-not-allowed` | Anonymous provider not enabled | Firebase Console → Auth → Enable Anonymous |
| `firebase is not defined` | SDK scripts not loaded or wrong order | Check script order per Section 4 |
| Score submitted but not on leaderboard | Propagation delay or cache staleness | Use `showLeaderboard(true)` for post-submit delay |
| `failed-precondition` on persistence | Multiple tabs open | Non-fatal — persistence limited to one tab |
| `unimplemented` on persistence | Browser lacks IndexedDB | Non-fatal — works without offline cache |

---

## 11. Optional: App Check (blocks score spam from scripts)

The site only uses Firestore + Anonymous Auth, so **Realtime Database is not needed**. App Check is optional hardening: it proves requests come from the real site, so a script can't post fake leaderboard scores with the public config.

1. **Google Cloud → Security → reCAPTCHA (Fraud Defense) → Create key**
   - Display name: `portfolio`; platform type: **Web**.
   - Domains: `hitesh-joshi.netlify.app` (plus any custom domain later). Never add `localhost` to this production key.
   - Keep **domain verification on** (don't tick "Disable domain verification") and leave **"Use checkbox challenge" off** — App Check needs a score-based, invisible key.
2. **Firebase console → Security → App Check → Apps** → register the web app with **reCAPTCHA Enterprise** and paste the site key (default TTL 1 hour and risk threshold 0.5 are fine).
3. **Site code** (the site key is public, so it is safe to commit):
   - ✅ Done: `firebase-app-check-compat.js` (9.22.0) loads after the other Firebase SDK scripts in `tools/play.html` (the only page that loads Firebase), and `firebase-config.js` defines `APP_CHECK_SITE_KEY` and calls, right after `firebase.initializeApp(firebaseConfig)`:
   ```javascript
   firebase.appCheck().activate(new firebase.appCheck.ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY), true);
   ```
   - Optional, for testing on localhost (the key only works on the listed domains): add this line before `activate()`:
   ```javascript
   if (['localhost', '127.0.0.1'].includes(location.hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
   ```
   Then open the site once on localhost, copy the debug token printed in the console and add it under **App Check → Apps → ⋮ → Manage debug tokens** (keep that token private). Without it, localhost requests have no valid token, which only matters while enforcement is on.
4. Deploy, then watch **App Check → APIs → Cloud Firestore / Authentication** metrics for a few days. Click **Enforce** only when almost all requests show as verified — before that, nothing is blocked.

> ⚠️ **Enforce before the code is live = broken leaderboards.** While enforcement is on, every request without an App Check token (any build that doesn't call `activate()`, or localhost without a debug token) is rejected: anonymous sign-in fails, scores aren't saved and leaderboards stay empty. If you enforced early, click **Unenforce** for Cloud Firestore and Authentication until the activated build is deployed and the metrics show mostly verified requests.

The free reCAPTCHA tier (10,000 assessments a month) is plenty because each visitor's token is cached and refreshed only about every 30 minutes.
