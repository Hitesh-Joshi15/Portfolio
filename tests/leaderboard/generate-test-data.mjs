// Builds the leaderboard test data: 50 Indian-named players across all 18 games.
//   node tests/leaderboard/generate-test-data.mjs            -> writes players.json + records.json
// Deterministic (seeded), so re-running gives the same players, scores and relative dates.
// Records use ONLY the fields the Firestore rules allow (score, playerName, userId, timestamp, date,
// gameVersion, variant). Test records are marked by gameVersion 'test-seed', userId 'test-seed-NN'
// and doc ids that start with 'test-'. seed.mjs relies on those three markers.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HERE = new URL('.', import.meta.url);
const SEED = 20260514;
const DAYS = 45;
const MARKER = 'test-seed';
const IST_MS = 5.5 * 3600000;
const DAY_MS = 86400000;
const ANCHOR = process.env.TEST_DATA_ANCHOR ? new Date(process.env.TEST_DATA_ANCHOR) : new Date();

// The real name filter decides whether a name can appear on the boards, so the generator uses it.
const HighScoreManager = new Function(`${readFileSync(new URL('../../highscore-manager.js', import.meta.url), 'utf8')}\nreturn HighScoreManager;`)();
const filter = new HighScoreManager('snake');

const PEOPLE = [
    ['Aarav', 'Sharma', 'M'], ['Vihaan', 'Patel', 'M'], ['Arjun', 'Nair', 'M'], ['Rohan', 'Mehta', 'M'],
    ['Kabir', 'Singh', 'M'], ['Ishaan', 'Iyer', 'M'], ['Siddharth', 'Rao', 'M'], ['Karthik', 'Reddy', 'M'],
    ['Aditya', 'Joshi', 'M'], ['Rahul', 'Verma', 'M'], ['Vivek', 'Kulkarni', 'M'], ['Harsh', 'Desai', 'M'],
    ['Manish', 'Banerjee', 'M'], ['Nikhil', 'Chatterjee', 'M'], ['Pranav', 'Menon', 'M'], ['Yash', 'Malhotra', 'M'],
    ['Devansh', 'Gupta', 'M'], ['Tanmay', 'Deshmukh', 'M'], ['Sahil', 'Khan', 'M'], ['Rajat', 'Bose', 'M'],
    ['Gaurav', 'Pillai', 'M'], ['Abhishek', 'Naidu', 'M'], ['Mohit', 'Ghosh', 'M'], ['Varun', 'Kapoor', 'M'],
    ['Ankit', 'Tiwari', 'M'], ['Jaspreet', 'Gill', 'M'],
    ['Ananya', 'Krishnan', 'F'], ['Diya', 'Shah', 'F'], ['Aisha', 'Ansari', 'F'], ['Priya', 'Nambiar', 'F'],
    ['Sneha', 'Patil', 'F'], ['Kavya', 'Bhat', 'F'], ['Harshita', 'Mukherjee', 'F'], ['Meera', 'Agarwal', 'F'],
    ['Riya', 'Chopra', 'F'], ['Tara', 'Dhillon', 'F'], ['Neha', 'Saxena', 'F'], ['Pooja', 'Yadav', 'F'],
    ['Shreya', 'Sen', 'F'], ['Anjali', 'Mishra', 'F'], ['Divya', 'Hegde', 'F'], ['Lakshmi', 'Venkatesh', 'F'],
    ['Pallavi', 'Jain', 'F'], ['Simran', 'Kaur', 'F'], ['Fatima', 'Sheikh', 'F'], ['Aditi', 'Rastogi', 'F'],
    ['Nandini', 'Das', 'F'], ['Swati', 'Pandey', 'F'], ['Isha', 'Trivedi', 'F'], ['Poornima', 'Thakkar', 'F']
];

// lo/hi = plausible range for real players; cap/min = what the Firestore rules accept.
const GAMES = {
    typingGame: { mode: 'higher', lo: 40, hi: 700, cap: 1000 },
    wordTetris: { mode: 'higher', lo: 150, hi: 9000, cap: 100000, variants: { 'Normal · Infinite': 1, 'Normal · Timed': 0.55, 'Hard · Infinite': 1.25, 'Hard · Timed': 0.7 } },
    memoryGame: { mode: 'lower', lo: 12, hi: 60, cap: 500, min: 8 },
    reactionGame: { mode: 'lower', lo: 180, hi: 520, cap: 100000, min: 80 },
    codeQuiz: { mode: 'higher', lo: 2, hi: 10, cap: 11 },
    terminalHacker: { mode: 'higher', lo: 20, hi: 100, cap: 100 },
    sqlDetective: { mode: 'higher', lo: 20, hi: 100, cap: 100 },
    binaryConverter: { mode: 'higher', lo: 50, hi: 1800, cap: 2000 },
    cssBattle: { mode: 'higher', lo: 20, hi: 98, cap: 100 },
    regexGolf: { mode: 'higher', lo: 60, hi: 1200, cap: 1250 },
    minesweeper: { mode: 'higher', lo: 60, hi: 2300, cap: 2500 },
    pathFinder: { mode: 'higher', lo: 100, hi: 9000, cap: 100000 },
    ticTacOverflow: {
        mode: 'higher', lo: 30, hi: 900, cap: 1000,
        variants: Object.fromEntries(['Overflow', 'Slide'].flatMap(rule => [['Easy', 0.5], ['Medium', 0.8], ['Hard', 1]].map(([d, m]) => [`${rule} · ${d}`, m])))
    },
    snake: { mode: 'higher', lo: 10, hi: 1200, cap: 10000 },
    breakout: { mode: 'higher', lo: 100, hi: 4500, cap: 5000 },
    bugNinja: { mode: 'higher', lo: 50, hi: 4200, cap: 5000 },
    pipelineRunner: { mode: 'higher', lo: 100, hi: 9000, cap: 100000 },
    fridayDeploy: { mode: 'lower', lo: 2, hi: 400, cap: 1000, min: 0 }
};
const GAME_KEYS = Object.keys(GAMES);

const TIERS = {
    beginner: { count: 15, skill: [0.05, 0.35], games: [3, 8] },
    average: { count: 18, skill: [0.35, 0.6], games: [5, 12] },
    skilled: { count: 11, skill: [0.6, 0.82], games: [9, 16] },
    top: { count: 6, skill: [0.82, 0.98], games: [12, 18] }
};
const MIN_PLAYERS_PER_GAME = 24;

function mulberry32(a) {
    return () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const rand = mulberry32(SEED);
const between = (lo, hi) => lo + rand() * (hi - lo);
const intBetween = (lo, hi) => Math.floor(between(lo, hi + 1));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const pick = list => list[Math.floor(rand() * list.length)];
function shuffle(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

// ---- players ----
const tierPool = Object.entries(TIERS).flatMap(([tier, t]) => Array(t.count).fill(tier));
if (tierPool.length !== PEOPLE.length) throw new Error('Tier counts must add up to the number of people');
const tiersShuffled = shuffle(tierPool);

const players = PEOPLE.map(([first, last, gender], i) => {
    const tier = tiersShuffled[i];
    return {
        id: `${MARKER}-${String(i + 1).padStart(2, '0')}`,
        playerName: `${first} ${last}`,
        handle: `${first}.${last}`.toLowerCase(),
        gender,
        tier,
        skill: +between(...TIERS[tier].skill).toFixed(3),
        firstActiveDaysAgo: +between(3, DAYS).toFixed(1),
        games: []
    };
});

// ---- who plays what ----
const popularity = Object.fromEntries(GAME_KEYS.map(g => [g, 0.5 + rand()]));
for (const p of players) {
    const [lo, hi] = TIERS[p.tier].games;
    const keyed = GAME_KEYS.map(g => [g, popularity[g] * rand()]).sort((a, b) => b[1] - a[1]);
    p.games = keyed.slice(0, intBetween(lo, hi)).map(([g]) => g);
}
for (const g of GAME_KEYS) {
    let count = players.filter(p => p.games.includes(g)).length;
    for (const p of [...players].sort((a, b) => a.games.length - b.games.length)) {
        if (count >= MIN_PLAYERS_PER_GAME) break;
        if (!p.games.includes(g)) { p.games.push(g); count++; }
    }
}
for (const p of players) p.games.sort((a, b) => GAME_KEYS.indexOf(a) - GAME_KEYS.indexOf(b));

// ---- records ----
function scoreFor(def, strength, variantFactor) {
    const f = clamp(strength, 0, 1);
    const x = def.mode === 'higher' ? f ** 1.35 : (1 - f) ** 1.6;
    let value = def.lo + (def.hi - def.lo) * x;
    if (def.mode === 'higher') value *= variantFactor;
    return clamp(Math.round(value), def.min ?? 0, def.cap);
}

// Evenings in India are busiest: a day in the player's active window, hour ~ N(20, 3.5) IST.
function timestampsFor(player, attempts) {
    const stamps = [];
    for (let i = 0; i < attempts; i++) {
        const dayMs = Math.floor((ANCHOR.getTime() - between(0.3, player.firstActiveDaysAgo) * DAY_MS + IST_MS) / DAY_MS) * DAY_MS;
        const hour = clamp(20 + normal() * 3.5, 8, 23.9);
        const ms = dayMs + Math.floor(hour * 3600000) + intBetween(0, 59) * 1000 - IST_MS;
        stamps.push(new Date(Math.min(ms, ANCHOR.getTime() - 60000)));
    }
    return stamps.sort((a, b) => a - b);
}
const istDate = date => date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });

const records = [];
for (const p of players) {
    for (const game of p.games) {
        const def = GAMES[game];
        const attempts = 1 + (rand() < 0.45 ? 1 : 0) + (rand() < 0.15 ? 1 : 0);
        const stamps = timestampsFor(p, attempts);
        const variantNames = def.variants ? Object.keys(def.variants) : null;
        const favourite = variantNames ? pick(variantNames) : null;
        for (let a = 0; a < attempts; a++) {
            const variant = variantNames ? (rand() < 0.7 ? favourite : pick(variantNames)) : null;
            const strength = p.skill + normal() * 0.08 + a * 0.03;
            const data = {
                score: scoreFor(def, strength, variant ? def.variants[variant] : 1),
                playerName: p.playerName,
                userId: p.id,
                timestamp: stamps[a].toISOString(),
                date: istDate(stamps[a]),
                gameVersion: MARKER
            };
            if (variant) data.variant = variant;
            records.push({ game, id: `test-${game}-${p.id.slice(-2)}-${a + 1}`, data });
        }
    }
}

// ---- validate against what the Firestore rules accept ----
const ALLOWED = new Set(['score', 'playerName', 'userId', 'timestamp', 'date', 'gameVersion', 'variant']);
const problems = [];
const ids = new Set();
for (const r of records) {
    const d = r.data, def = GAMES[r.game];
    const bad = msg => problems.push(`${r.id}: ${msg}`);
    if (ids.has(r.id)) bad('duplicate doc id');
    ids.add(r.id);
    for (const k of Object.keys(d)) if (!ALLOWED.has(k)) bad(`field ${k} not allowed by the rules`);
    if (!Number.isInteger(d.score) || d.score < (def.min ?? 0) || d.score > def.cap) bad(`score ${d.score} outside ${def.min ?? 0}..${def.cap}`);
    if (d.playerName.length < 1 || d.playerName.length > 30) bad('playerName length');
    if (filter._displayName(d.playerName) !== d.playerName) bad(`name "${d.playerName}" is altered/blocked by the name filter`);
    if (!/^test-seed-\d\d$/.test(d.userId)) bad('userId marker');
    if (d.date.length > 20) bad('date too long');
    if (d.gameVersion.length > 10) bad('gameVersion too long');
    if (d.variant ? !def.variants?.[d.variant] || d.variant.length > 40 : def.variants) bad('variant');
    if (Number.isNaN(Date.parse(d.timestamp)) || Date.parse(d.timestamp) > ANCHOR.getTime()) bad('timestamp');
}
if (new Set(players.map(p => p.playerName.toLowerCase())).size !== players.length) problems.push('duplicate player names');
if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
}

const perGame = Object.fromEntries(GAME_KEYS.map(g => [g, records.filter(r => r.game === g).length]));
const meta = {
    generatedBy: 'tests/leaderboard/generate-test-data.mjs',
    seed: SEED,
    anchor: ANCHOR.toISOString(),
    spanDays: DAYS,
    marker: { gameVersion: MARKER, userIdPrefix: `${MARKER}-`, docIdPrefix: 'test-' },
    players: players.length,
    records: records.length,
    perGame
};

const write = (name, value) => writeFileSync(fileURLToPath(new URL(name, HERE)), JSON.stringify(value, null, 2) + '\n');
write('players.json', players);
write('records.json', { meta, records });
console.log(`players: ${players.length}, records: ${records.length}`);
console.log(Object.entries(perGame).map(([g, n]) => `${g}=${n}`).join('  '));
