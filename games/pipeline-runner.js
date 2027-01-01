/* Pipeline Runner — a commit sprints through CI/CD (Lint → Build → Test → Prod).
   Chrome-Dino style: jump failing tests, duck merge conflicts and deprecated warnings. */
(function (root) {
    'use strict';

    const ID = 'pipeline';
    const SCORE_CAP = 100000;
    const W = 720, H = 320, GROUND = 272;
    const PLAYER_X = 90;
    const RUN_W = 26, RUN_H = 42, DUCK_W = 36, DUCK_H = 24;
    const GRAVITY = 2600, JUMP_V = 780, CUT_V = 350, FAST_FALL = 3.2;
    const JUMP_BUFFER = 0.12, COYOTE = 0.06, CANCEL_WINDOW = 0.12;
    const STEP = 1 / 120;
    const PX_PER_M = 10;
    const MAX_SPEED = 720;
    const SPEED_RAMP = 0.03;
    const MAX_OBSTACLES = 8;
    const HIT_INSET = 3;
    const FLAKY_PERIOD = 1, FLAKY_RED = 0.55;
    const RELEASE_EVERY = 2500, RELEASE_BONUS = 500;

    const STAGES = [
        { name: 'Lint', at: 0, speed: 330, bonus: 0, color: '#38bdf8', verb: 'Lint failed',
            reasons: ['missing semicolon', 'unused variable "temp"', 'line longer than 120 chars', 'trailing whitespace'],
            mix: { test: 1 } },
        { name: 'Build', at: 500, speed: 395, bonus: 200, color: '#f59e0b', verb: 'Build failed',
            reasons: ['missing semicolon', 'cannot resolve module "left-pad"', 'type error in utils.ts', 'heap out of memory'],
            mix: { test: 0.5, tests: 0.3, deprecated: 0.2 } },
        { name: 'Test', at: 1500, speed: 460, bonus: 400, color: '#a78bfa', verb: 'Tests failed',
            reasons: ['expected true, received undefined', 'snapshot mismatch', '1 of 842 tests failed', 'timeout after 5000ms'],
            mix: { test: 0.3, tests: 0.2, flaky: 0.2, deprecated: 0.15, conflict: 0.15 } },
        { name: 'Prod', at: 3000, speed: 530, bonus: 800, color: '#22c55e', verb: 'Prod incident',
            reasons: ['null reference in checkout', 'disk full on db-01', 'p95 latency hit 9s', "it's always DNS"],
            mix: { test: 0.25, tests: 0.2, flaky: 0.15, deprecated: 0.2, conflict: 0.2 } }
    ];
    const PROD_AT = STAGES[STAGES.length - 1].at;
    const KIND_REASONS = {
        flaky: ['flaky test failed on retry #3', 'passed locally, failed in CI'],
        conflict: ['merge conflict in package-lock.json', 'both modified: README.md'],
        deprecated: ['called a deprecated API', 'warning promoted to error']
    };
    const DUCK_KINDS = { conflict: true, deprecated: true };

    // ---------- pure rules (unit-tested) ----------
    function stageIndexAt(m) {
        let i = 0;
        while (i + 1 < STAGES.length && m >= STAGES[i + 1].at) i++;
        return i;
    }

    function speedAt(m) {
        const s = STAGES[stageIndexAt(m)];
        return Math.min(MAX_SPEED, s.speed + (m - s.at) * SPEED_RAMP);
    }

    function releasesAt(m) {
        return m >= PROD_AT ? Math.floor((m - PROD_AT) / RELEASE_EVERY) : 0;
    }

    function bonusAt(m) {
        let b = 0;
        for (let i = 0; i < STAGES.length; i++) if (m >= STAGES[i].at) b += STAGES[i].bonus;
        return b + releasesAt(m) * RELEASE_BONUS;
    }

    function scoreFor(m) {
        m = Math.max(0, Number(m) || 0);
        return Math.min(SCORE_CAP, Math.floor(m) + bonusAt(m));
    }

    // Room for a full-height jump plus a reaction window before the next obstacle.
    function minGap(speed) {
        return speed * 0.9 + 60;
    }

    function overlaps(ax, ay, aw, ah, bx, by, bw, bh) {
        return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
    }

    function flakyFailing(t, phase) {
        return (t + phase) % FLAKY_PERIOD < FLAKY_RED;
    }

    function pickKind(stage, rng) {
        const mix = STAGES[stage].mix;
        let roll = rng(), last = 'test';
        for (const kind in mix) {
            last = kind;
            if ((roll -= mix[kind]) < 0) return kind;
        }
        return last;
    }

    function deathMessage(stage, kind, m) {
        const list = KIND_REASONS[kind] || STAGES[stage].reasons;
        const at = Math.floor(m);
        return `${STAGES[stage].verb} at ${at.toLocaleString('en-US')}m: ${list[at % list.length]}`;
    }

    // DOM-free simulation so it can be driven by tests and a bot.
    class RunnerSim {
        constructor(rng) {
            this.rng = rng || Math.random;
            this.obstacles = [];
            for (let i = 0; i < MAX_OBSTACLES; i++) this.obstacles.push({ active: false, kind: 'test', x: 0, y: 0, w: 0, h: 0, n: 1, phase: 0, passed: false });
            this.reset();
        }

        reset() {
            this.t = 0;
            this.acc = 0;
            this.px = 0;
            this.m = 0;
            this.speed = STAGES[0].speed;
            this.topSpeed = this.speed;
            this.stage = 0;
            this.release = 0;
            this.feet = GROUND;
            this.vy = 0;
            this.ground = true;
            this.duck = false;
            this.wantDuck = false;
            this.jumpHeld = false;
            this.jumpBuffer = 0;
            this.coyote = COYOTE;
            this.jumpAge = 1;
            this.cleared = 0;
            this.sinceSpawn = 0;
            this.nextGap = 560;
            this.dead = false;
            this.killer = null;
            this.stageChanged = false;
            this.released = false;
            this.jumped = false;
            for (let i = 0; i < this.obstacles.length; i++) this.obstacles[i].active = false;
        }

        get w() { return this.duck ? DUCK_W : RUN_W; }
        get h() { return this.duck ? DUCK_H : RUN_H; }

        pressJump() {
            this.jumpBuffer = JUMP_BUFFER;
            this.jumpHeld = true;
        }

        releaseJump() {
            this.jumpHeld = false;
            if (this.vy < -CUT_V) this.vy = -CUT_V;
        }

        setDuck(on) {
            this.wantDuck = !!on;
        }

        // A touch swipe-down starts with a tap-jump; undo it if it only just began.
        cancelJump() {
            this.jumpBuffer = 0;
            this.jumpHeld = false;
            if (!this.ground && this.vy < 0 && this.jumpAge < CANCEL_WINDOW) {
                this.feet = GROUND;
                this.vy = 0;
                this.ground = true;
            }
        }

        update(dt) {
            this.acc += dt;
            while (this.acc >= STEP && !this.dead) {
                this.acc -= STEP;
                this.tick(STEP);
            }
        }

        tick(dt) {
            this.t += dt;
            this.speed = speedAt(this.m);
            if (this.speed > this.topSpeed) this.topSpeed = this.speed;
            const dx = this.speed * dt;
            this.px += dx;
            this.m = this.px / PX_PER_M;
            const stage = stageIndexAt(this.m);
            if (stage > this.stage) { this.stage = stage; this.stageChanged = true; }
            const rel = releasesAt(this.m);
            if (rel > this.release) { this.release = rel; this.released = true; }

            this.jumpBuffer -= dt;
            this.jumpAge += dt;
            this.coyote = this.ground ? COYOTE : this.coyote - dt;
            if (this.jumpBuffer > 0 && this.coyote > 0) {
                this.vy = -JUMP_V;
                this.ground = false;
                this.jumpBuffer = 0;
                this.coyote = 0;
                this.jumpAge = 0;
                this.jumped = true;
            }
            if (!this.ground) {
                this.vy += GRAVITY * (this.wantDuck ? FAST_FALL : 1) * dt;
                this.feet += this.vy * dt;
                if (this.feet >= GROUND) {
                    this.feet = GROUND;
                    this.vy = 0;
                    this.ground = true;
                }
            }
            this.duck = this.wantDuck && this.ground;

            const pw = this.w, ph = this.h;
            const ax = PLAYER_X + HIT_INSET, ay = this.feet - ph + HIT_INSET;
            const aw = pw - HIT_INSET * 2, ah = ph - HIT_INSET * 2;
            for (let i = 0; i < this.obstacles.length; i++) {
                const o = this.obstacles[i];
                if (!o.active) continue;
                o.x -= dx;
                if (!o.passed && o.x + o.w < PLAYER_X) { o.passed = true; this.cleared++; }
                if (o.x + o.w < -40) { o.active = false; continue; }
                if (o.kind === 'flaky' && !flakyFailing(this.t, o.phase)) continue;
                if (overlaps(ax, ay, aw, ah, o.x + HIT_INSET, o.y + HIT_INSET, o.w - HIT_INSET * 2, o.h - HIT_INSET * 2)) {
                    this.dead = true;
                    this.killer = o;
                    return;
                }
            }

            this.sinceSpawn += dx;
            if (this.sinceSpawn >= this.nextGap) {
                const o = this.spawn(pickKind(this.stage, this.rng));
                this.sinceSpawn = 0;
                const gap = minGap(this.speed);
                this.nextGap = gap + (o ? o.w : 0) + this.rng() * gap * 0.8;
            }
        }

        spawn(kind) {
            let o = null;
            for (let i = 0; i < this.obstacles.length; i++) {
                if (!this.obstacles[i].active) { o = this.obstacles[i]; break; }
            }
            if (!o) return null;
            o.active = true;
            o.passed = false;
            o.kind = kind;
            o.x = W + 10;
            o.n = 1;
            o.phase = this.rng() * FLAKY_PERIOD;
            if (kind === 'tests') {
                o.n = this.rng() < 0.5 ? 2 : 3;
                o.w = o.n * 20 + (o.n - 1) * 4;
                o.h = 34;
            } else if (kind === 'flaky') {
                o.w = 22; o.h = 40;
            } else if (kind === 'conflict') {
                o.w = 64; o.h = 26;
            } else if (kind === 'deprecated') {
                o.w = 46; o.h = GROUND - 30;
            } else {
                o.w = 20; o.h = this.rng() < 0.5 ? 36 : 46;
            }
            o.y = kind === 'conflict' ? GROUND - 56 : kind === 'deprecated' ? 0 : GROUND - o.h;
            return o;
        }
    }

    // ---------- presentation (monochrome offline-runner look) ----------
    const PALETTES = {
        light: { bg: '#f7f7f7', fg: '#535353', ink: '#2f2f2f', muted: '#6b6b6b', cloud: '#c8c8c8', pebble: '#8f8f8f' },
        dark: { bg: '#141414', fg: '#d0d0d0', ink: '#ececec', muted: '#a0a0a0', cloud: '#3f3f3f', pebble: '#7a7a7a' }
    };
    const STAGE_LABELS = STAGES.map(s => s.name.toUpperCase());
    const MONO = '"Share Tech Mono", "Courier New", monospace';
    const F_SCORE = `700 18px ${MONO}`;
    const F_BANNER = `700 18px ${MONO}`;
    const F_BIG = `700 24px ${MONO}`;
    const F_SMALL = `700 12px ${MONO}`;
    const F_TAG = `700 10px ${MONO}`;
    const PX = 2;
    const CLOUD_W = 46, CLOUD_H = 14;

    // Pixel art: '#' = ink, 'o' = background-coloured cut-out, '.' = transparent. 1 char = 2x2 px.
    const ROBOT_HEAD = [
        '.......##....',
        '........#....',
        '..##########.',
        '.############',
        '.####oo##oo##',
        '.####oo##oo##',
        '.############',
        '.#######oooo#',
        '.############',
        '..##########.'
    ];
    const ROBOT_HEAD_DEAD = ROBOT_HEAD.slice(0, 4).concat(['.###o#o#o#o##', '.####o###o###', '.###o#o#o#o##'], ROBOT_HEAD.slice(7));
    const ROBOT_BODY = [
        '....#####....',
        '..#########..',
        '.###########.',
        '##.##ooo##.##',
        '#..##ooo##..#',
        '...#######...',
        '...#######...'
    ];
    const LEGS_A = ['...##...##...', '..##....##...', '.##.....##...', '.##.....###..'];
    const LEGS_B = ['...##...##...', '...##....##..', '...##.....##.', '..###.....##.'];
    const LEGS_AIR = ['...##...##...', '..###..###...', '.............', '.............'];
    const DUCK = [
        '...............#..',
        '..............#...',
        '..........########',
        '..........##oo#oo#',
        '############oo#oo#',
        '##################',
        '###ooo#######oooo#',
        '###ooo############',
        '##########........',
        '.########.........'
    ];
    const DUCK_DEAD = DUCK.slice(0, 3).concat(['..........##o##o##', '#############o##o#'], DUCK.slice(5));
    const DUCK_LEGS_A = ['.##...##..........', '.##...##..........'];
    const DUCK_LEGS_B = ['..##...##.........', '..##...##.........'];
    const CLOUD = [
        '.........#####.........',
        '.......##.....##.......',
        '...####.........#......',
        '..#...............###..',
        '.#...................#.',
        '#.....................#',
        '#######################'
    ];

    function pixelSprite(rows, ink, cut, dpr) {
        const cols = rows[0].length;
        const cv = document.createElement('canvas');
        cv.width = Math.ceil(cols * PX * dpr);
        cv.height = Math.ceil(rows.length * PX * dpr);
        const c = cv.getContext('2d');
        c.scale(dpr, dpr);
        for (let y = 0; y < rows.length; y++) {
            for (let x = 0; x < cols; x++) {
                const ch = rows[y][x];
                if (ch === '.') continue;
                c.fillStyle = ch === '#' ? ink : cut;
                c.fillRect(x * PX, y * PX, PX, PX);
            }
        }
        return cv;
    }

    function buildArt(pal, dpr) {
        const sprite = rows => pixelSprite(rows, pal.fg, pal.bg, dpr);
        return {
            runA: sprite(ROBOT_HEAD.concat(ROBOT_BODY, LEGS_A)),
            runB: sprite(ROBOT_HEAD.concat(ROBOT_BODY, LEGS_B)),
            air: sprite(ROBOT_HEAD.concat(ROBOT_BODY, LEGS_AIR)),
            dead: sprite(ROBOT_HEAD_DEAD.concat(ROBOT_BODY, LEGS_A)),
            deadAir: sprite(ROBOT_HEAD_DEAD.concat(ROBOT_BODY, LEGS_AIR)),
            duckA: sprite(DUCK.concat(DUCK_LEGS_A)),
            duckB: sprite(DUCK.concat(DUCK_LEGS_B)),
            duckDead: sprite(DUCK_DEAD.concat(DUCK_LEGS_A)),
            cloud: pixelSprite(CLOUD, pal.cloud, pal.bg, dpr)
        };
    }

    function hash(n) {
        n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
        n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
        return (n ^ (n >>> 16)) >>> 0;
    }

    function pad5(n) {
        return String(n).padStart(5, '0');
    }

    const S = `#typingGame[data-game="${ID}"]`;
    const CSS = `
${S} .gk-pipeline {
    --pr-bg: #141414; --pr-fg: #e6e6e6; --pr-mid: #b0b0b0; --pr-line: #8a8a8a;
    --primary-color: var(--pr-fg); --text-primary: var(--pr-fg); --text-secondary: var(--pr-mid); --glass-border: var(--pr-line);
    background: var(--pr-bg); color: var(--pr-fg); font-family: ${MONO};
    border: 2px solid var(--pr-line); border-radius: 4px; box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none;
}
body.light-theme ${S} .gk-pipeline { --pr-bg: #f7f7f7; --pr-fg: #2f2f2f; --pr-mid: #535353; --pr-line: #535353; }
${S} .gk-over.gk-pipeline { width: calc(100% - 2rem); max-width: 640px; margin: 1rem auto; padding: clamp(1.25rem, 4vw, 2rem); }
${S} .gk-pipeline .game-header { border-bottom: 2px dashed var(--pr-line); }
${S} .gk-pipeline .game-header h3, ${S} .gk-pipeline h2, ${S} .gk-pipeline .game-start-screen h4 { font-family: ${MONO}; color: var(--pr-fg); text-transform: uppercase; letter-spacing: 2px; text-shadow: none; }
${S} .gk-pipeline h2 i, ${S} .gk-pipeline .game-header h3 i, ${S} .gk-pipeline .game-icon-large { color: var(--pr-fg); }
${S} .gk-pipeline .game-icon-large { animation: none; }
${S} .gk-pipeline .btn-back, ${S} .gk-pipeline .game-close, ${S} .gk-pipeline .btn-player-name { min-width: 44px; min-height: 44px; border-radius: 0; background: transparent; border: 2px solid var(--pr-fg); color: var(--pr-fg); font-family: ${MONO}; box-shadow: none; }
${S} .gk-pipeline .btn-back:hover, ${S} .gk-pipeline .game-close:hover, ${S} .gk-pipeline .btn-player-name:hover { background: var(--pr-fg); border-color: var(--pr-fg); color: var(--pr-bg); transform: none; }
${S} .gk-pipeline .game-start-screen { color: var(--pr-fg); }
${S} .gk-pipeline .game-description, ${S} .gk-pipeline .gk-howto, ${S} .gk-pipeline .gk-hint { color: var(--pr-mid); }
${S} .gk-pipeline .gk-howto strong { color: var(--pr-fg); }
${S} .gk-pipeline kbd { background: var(--pr-bg); color: var(--pr-fg); border: 2px solid var(--pr-fg); border-radius: 0; box-shadow: 0 2px 0 var(--pr-fg); }
${S} .gk-pipeline .highscore-preview { background: transparent; border: 2px dashed var(--pr-line); border-radius: 0; }
${S} .gk-pipeline .score-preview-item, ${S} .gk-pipeline .score-preview-item.personal, ${S} .gk-pipeline .score-preview-item.global { background: transparent; border: 2px solid var(--pr-fg); border-radius: 0; color: var(--pr-fg); }
${S} .gk-pipeline .score-preview-label, ${S} .gk-pipeline .score-preview-name, ${S} .gk-pipeline .score-preview-empty { opacity: 1; color: var(--pr-mid); }
${S} .gk-pipeline .score-preview-icon, ${S} .gk-pipeline .score-preview-value, ${S} .gk-pipeline .score-preview-item.global .score-preview-icon, ${S} .gk-pipeline .score-preview-item.global .score-preview-value,
${S} .gk-pipeline .score-preview-item.personal .score-preview-icon, ${S} .gk-pipeline .score-preview-item.personal .score-preview-value { opacity: 1; color: var(--pr-fg); font-family: ${MONO}; }
${S} .gk-pipeline .btn-view-leaderboard, ${S} .gk-pipeline .btn.btn-secondary { min-height: 44px; border-radius: 0; background: transparent; border: 2px solid var(--pr-fg); color: var(--pr-fg); font-family: ${MONO}; box-shadow: none; }
${S} .gk-pipeline .btn-view-leaderboard:hover, ${S} .gk-pipeline .btn.btn-secondary:hover { background: var(--pr-fg); color: var(--pr-bg); border-color: var(--pr-fg); box-shadow: none; transform: none; }
${S} .gk-pipeline .btn-game-start, ${S} .gk-pipeline .btn.btn-primary {
    min-height: 48px; border-radius: 0; background: var(--pr-fg); color: var(--pr-bg); border: 2px solid var(--pr-fg);
    font-family: ${MONO}; text-transform: uppercase; letter-spacing: 2px; box-shadow: 4px 4px 0 var(--pr-line);
}
${S} .gk-pipeline .btn-game-start:hover, ${S} .gk-pipeline .btn.btn-primary:hover { transform: translate(-1px, -1px); box-shadow: 5px 5px 0 var(--pr-line); }
${S} .gk-pipeline .btn-game-start:active, ${S} .gk-pipeline .btn.btn-primary:active { transform: translate(3px, 3px); box-shadow: 1px 1px 0 var(--pr-line); }
${S} .gk-pipeline .btn::before { display: none; }
${S} .gk-pipeline button:focus-visible, ${S} .gk-pipeline .gk-canvas:focus-visible { outline: 3px dashed var(--pr-fg); outline-offset: 3px; }
${S} .gk-pipeline .gk-stat { background: transparent; border: 2px solid var(--pr-line); border-radius: 0; color: var(--pr-fg); font-family: ${MONO}; }
${S} .gk-pipeline .gk-stat i { color: var(--pr-mid); }
${S} .gk-pipeline .gk-stat b { font-variant-numeric: tabular-nums; }
${S} .gk-pipeline .gk-canvas { border: 2px solid var(--pr-line); border-radius: 0; }
${S} .gk-pipeline .gk-record { background: transparent; border: 2px solid var(--pr-fg); border-radius: 0; color: var(--pr-fg); }
${S} .gk-pipeline .final-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.75rem; margin: 1.25rem 0; color: var(--pr-fg); }
${S} .gk-pipeline .stat-item { display: flex; align-items: center; gap: 0.75rem; text-align: left; padding: 0.85rem 1rem; background: transparent; border: 2px solid var(--pr-line); border-radius: 0; }
${S} .gk-pipeline .stat-item i, ${S} .gk-pipeline .stat-label { color: var(--pr-mid); opacity: 1; }
${S} .gk-pipeline .stat-value, ${S} .gk-pipeline .rating { color: var(--pr-fg); font-family: ${MONO}; }
@media (max-width: 520px) {
    ${S} .gk-over.gk-pipeline { width: 100%; margin: 0; }
}
@media (prefers-reduced-motion: reduce) {
    ${S} .gk-pipeline button:hover, ${S} .gk-pipeline button:active { transform: none !important; }
}
`;

    class PipelineRunner {
        constructor(hub) {
            this.hub = hub;
            this.scoreManager = new HighScoreManager('pipelineRunner', 'higher');
            this.maxScore = SCORE_CAP;
            this.sim = null;
        }

        async start() {
            const K = root.GameKit;
            K.style(ID, CSS);
            const screen = await K.startScreen(this, {
                title: 'Pipeline Runner',
                icon: 'person-running',
                description: 'Your commit is sprinting through CI/CD. Survive Lint, Build and Test to reach Prod — then keep shipping.',
                howTo: [
                    '<strong>Jump:</strong> <kbd>Space</kbd>, <kbd>↑</kbd> or <kbd>W</kbd> — or tap the game. Hold for a higher jump.',
                    '<strong>Duck:</strong> <kbd>↓</kbd> or <kbd>S</kbd> — or swipe down and hold. Ducking in mid-air drops you fast.',
                    'Jump the solid ✕ failing tests. Duck under merge conflicts and low-hanging deprecated warnings.',
                    'Flaky tests flicker — they only hurt while solid; a dotted ✓ outline is safe.',
                    'Score = metres run + stage bonuses (Build +200, Test +400, Prod +800, every 2,500 m in Prod +500).'
                ]
            });
            if (!screen || this.hub.currentGame !== this) return;
            screen.querySelector('#gkStart').addEventListener('click', () => this.begin());
        }

        begin() {
            const K = root.GameKit;
            const st = K.stage(this, {
                title: 'Pipeline Runner',
                icon: 'person-running',
                width: W,
                height: H,
                hint: '<kbd>Space</kbd>/<kbd>↑</kbd>/tap = jump (hold = higher) · <kbd>↓</kbd>/swipe down = duck',
                hudHTML: `
                    <span class="gk-stat"><i class="fas fa-code-branch"></i> <b data-pr="stage">Lint</b></span>
                    <span class="gk-stat"><i class="fas fa-ruler-horizontal"></i> <b data-pr="dist">0</b>&nbsp;m</span>
                    <span class="gk-stat"><i class="fas fa-star"></i> <b data-pr="score">0</b></span>`
            });
            this.ctx = st.ctx;
            this.canvas = st.canvas;
            this.hudStage = st.hud.querySelector('[data-pr="stage"]');
            this.hudDist = st.hud.querySelector('[data-pr="dist"]');
            this.hudScore = st.hud.querySelector('[data-pr="score"]');
            this.reduceMotion = K.reducedMotion();
            this.sim = new RunnerSim(Math.random);
            this.state = 'ready';
            this.clock = 0;
            this.deadTimer = 0;
            this.banner = { text: '', life: 0 };
            this.shown = { stage: -1, dist: -1, score: -1 };
            this.touch = { id: null, y: 0, ducking: false };
            this.deco = [];
            for (let i = 0; i < 4; i++) this.deco.push({ x: (i + Math.random()) * W / 4, y: 40 + Math.random() * 90 });
            const dpr = Math.min(2, root.devicePixelRatio || 1);
            this.art = { light: buildArt(PALETTES.light, dpr), dark: buildArt(PALETTES.dark, dpr) };
            const best = this.scoreManager.getLocalHighScore();
            this.hiStr = `HI ${pad5(best ? best.score : 0)}`;
            this.scoreShown = -1;
            this.scoreStr = '';
            this.deathText = '';
            K.input(this, this.canvas, {
                onKey: (e, down) => this.onKey(e, down),
                onPointer: (type, x, y, e) => this.onPointer(type, x, y, e)
            });
            K.loop(this, dt => this.update(dt), () => this.render());
            this.canvas.focus({ preventScroll: true });
        }

        // ---------- input ----------
        onKey(e, down) {
            const k = e.key;
            if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') {
                e.preventDefault();
                if (down && !e.repeat) this.jump();
                else if (!down && this.sim) this.sim.releaseJump();
            } else if (k === 'ArrowDown' || k === 's' || k === 'S') {
                e.preventDefault();
                if (this.sim) this.sim.setDuck(down);
            }
        }

        onPointer(type, x, y, e) {
            const t = this.touch;
            if (type === 'down') {
                t.id = e && e.pointerId;
                t.y = y;
                t.ducking = false;
                this.jump();
            } else if (type === 'move') {
                if (t.id === null || (e && e.pointerId !== t.id) || t.ducking) return;
                if (y - t.y > 18 && this.sim) {
                    t.ducking = true;
                    this.sim.cancelJump();
                    this.sim.setDuck(true);
                }
            } else if (t.id !== null && (!e || e.pointerId === t.id)) {
                t.id = null;
                if (this.sim) {
                    this.sim.releaseJump();
                    if (t.ducking) this.sim.setDuck(false);
                }
                t.ducking = false;
            }
        }

        jump() {
            if (!this.sim) return;
            if (this.state === 'ready') this.state = 'running';
            if (this.state === 'running') this.sim.pressJump();
        }

        // ---------- loop ----------
        update(dt) {
            this.clock += dt;
            if (this.banner.life > 0) this.banner.life -= dt;
            if (this.state === 'running') {
                const sim = this.sim;
                sim.update(dt);
                if (sim.jumped) {
                    sim.jumped = false;
                    if (!sim.dead) root.GameKit.sfx('jump');
                }
                if (sim.stageChanged) {
                    sim.stageChanged = false;
                    const s = STAGES[sim.stage];
                    root.GameKit.sfx('levelUp');
                    this.showBanner(`${s.name.toUpperCase()} STAGE  +${s.bonus}`);
                }
                if (sim.released) {
                    sim.released = false;
                    root.GameKit.sfx('coin');
                    this.showBanner(`RELEASE v1.${sim.release} SHIPPED  +${RELEASE_BONUS}`);
                }
                if (sim.dead) {
                    this.state = 'dead';
                    this.deadTimer = 0.9;
                }
            } else if (this.state === 'dead' && (this.deadTimer -= dt) <= 0) {
                this.finish();
            }
            if (this.state === 'running') this.moveDeco(dt);
        }

        moveDeco(dt) {
            const drift = this.sim.speed * 0.12 * dt;
            for (let i = 0; i < this.deco.length; i++) {
                const d = this.deco[i];
                d.x -= drift;
                if (d.x + CLOUD_W < 0) { d.x = W + Math.random() * 160; d.y = 40 + Math.random() * 90; }
            }
        }

        showBanner(text) {
            this.banner.text = text;
            this.banner.life = 1.8;
        }

        finish() {
            this.state = 'done';
            const sim = this.sim;
            const score = scoreFor(sim.m);
            const stage = STAGES[sim.stage];
            root.GameKit.finish(this, {
                score,
                won: sim.stage === STAGES.length - 1,
                title: deathMessage(sim.stage, sim.killer ? sim.killer.kind : 'test', sim.m),
                stats: [
                    { icon: 'ruler-horizontal', label: 'Distance', value: `${Math.floor(sim.m).toLocaleString('en-US')} m` },
                    { icon: 'code-branch', label: 'Stage reached', value: sim.release ? `Prod · v1.${sim.release}` : stage.name },
                    { icon: 'check', label: 'Obstacles cleared', value: sim.cleared },
                    { icon: 'gauge-high', label: 'Top speed', value: `${Math.round(sim.topSpeed / 10)} m/s` }
                ],
                rating: sim.release ? '🚀 Continuous Deployer' : sim.stage === 3 ? '✅ Shipped to Prod' : sim.stage === 2 ? '🧪 Green-ish Tests' : sim.stage === 1 ? '🔨 It Compiles' : '🧹 Stuck in Lint'
            });
        }

        // ---------- rendering ----------
        render() {
            const ctx = this.ctx;
            if (!ctx || !this.sim) return;
            const sim = this.sim;
            const light = root.GameKit.isLight();
            const pal = light ? PALETTES.light : PALETTES.dark;
            const art = light ? this.art.light : this.art.dark;

            ctx.fillStyle = pal.bg;
            ctx.fillRect(0, 0, W, H);
            for (let i = 0; i < this.deco.length; i++) {
                const d = this.deco[i];
                ctx.drawImage(art.cloud, Math.round(d.x), Math.round(d.y), CLOUD_W, CLOUD_H);
            }
            this.drawProgress(ctx, pal, sim);
            this.drawScore(ctx, pal, sim);
            this.drawGround(ctx, pal, sim.px);
            for (let i = 0; i < sim.obstacles.length; i++) {
                const o = sim.obstacles[i];
                if (o.active) this.drawObstacle(ctx, pal, o, sim);
            }
            this.drawPlayer(ctx, art, sim);

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (this.state === 'running' && this.banner.life > 0) {
                ctx.globalAlpha = Math.min(1, this.banner.life * 2);
                ctx.font = F_BANNER;
                ctx.fillStyle = pal.ink;
                ctx.fillText(this.banner.text, W / 2, 74);
                ctx.fillStyle = STAGES[sim.stage].color;
                ctx.fillRect(W / 2 - 60, 88, 120, 4);
                ctx.globalAlpha = 1;
            } else if (this.state === 'ready') {
                ctx.font = F_BANNER;
                ctx.fillStyle = pal.ink;
                ctx.fillText('PRESS SPACE OR TAP TO START', W / 2, GROUND / 2 + 10);
            } else if (this.state === 'dead' || this.state === 'done') {
                if (!this.deathText) this.deathText = deathMessage(sim.stage, sim.killer ? sim.killer.kind : 'test', sim.m);
                ctx.font = F_BIG;
                ctx.fillStyle = pal.ink;
                ctx.fillText('G A M E   O V E R', W / 2, 76);
                ctx.font = F_SMALL;
                ctx.fillStyle = pal.muted;
                ctx.fillText(this.deathText, W / 2, 104);
            }
            this.syncHud();
        }

        // Monochrome stage track (top-left): ticks fill in as each stage is reached.
        drawProgress(ctx, pal, sim) {
            const x0 = 24, x1 = 236, y = 18;
            const span = (x1 - x0) / (STAGES.length - 1);
            const next = STAGES[sim.stage + 1];
            const frac = next ? Math.min(1, (sim.m - STAGES[sim.stage].at) / (next.at - STAGES[sim.stage].at)) : 0;
            ctx.fillStyle = pal.muted;
            for (let x = x0; x < x1; x += 4) ctx.fillRect(x, y, 2, 2);
            ctx.fillStyle = pal.fg;
            ctx.fillRect(x0, y, Math.round(span * (sim.stage + frac)), 2);
            ctx.font = F_TAG;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            for (let i = 0; i < STAGES.length; i++) {
                const cx = Math.round(x0 + span * i);
                const done = i <= sim.stage;
                ctx.fillStyle = done ? pal.fg : pal.bg;
                ctx.fillRect(cx - 4, y - 3, 8, 8);
                if (!done) {
                    ctx.fillStyle = pal.muted;
                    ctx.fillRect(cx - 4, y - 3, 8, 2); ctx.fillRect(cx - 4, y + 3, 8, 2);
                    ctx.fillRect(cx - 4, y - 1, 2, 4); ctx.fillRect(cx + 2, y - 1, 2, 4);
                }
                ctx.fillStyle = done ? pal.ink : pal.muted;
                ctx.fillText(STAGE_LABELS[i], cx, y + 9);
            }
        }

        drawScore(ctx, pal, sim) {
            ctx.font = F_SCORE;
            const score = scoreFor(sim.m);
            if (score !== this.scoreShown) {
                this.scoreShown = score;
                this.scoreStr = pad5(score);
                this.scoreW = ctx.measureText(this.scoreStr).width;
            }
            ctx.textAlign = 'right';
            ctx.textBaseline = 'top';
            ctx.fillStyle = pal.ink;
            ctx.fillText(this.scoreStr, W - 18, 12);
            ctx.fillStyle = pal.muted;
            ctx.fillText(this.hiStr, W - 32 - this.scoreW, 12);
        }

        // Flat horizon with scrolling pebbles and dips, hashed from world cells (no allocation).
        drawGround(ctx, pal, px) {
            const cell = 24;
            const first = Math.floor(px / cell);
            const off = px - first * cell;
            ctx.fillStyle = pal.fg;
            ctx.fillRect(0, GROUND, W, 2);
            for (let k = 0; k * cell - off < W + cell; k++) {
                const h = hash(first + k);
                const x = Math.round(k * cell - off + (h & 15));
                ctx.fillStyle = pal.pebble;
                ctx.fillRect(x, GROUND + 6 + ((h >>> 4) & 7), (h >>> 7) & 1 ? 4 : 2, 2);
                if (((h >>> 13) & 1) === 0) ctx.fillRect(x + 9 + ((h >>> 14) & 7), GROUND + 16 + ((h >>> 17) & 7), 2, 2);
                if (((h >>> 9) & 3) === 0) {
                    ctx.fillStyle = pal.fg;
                    ctx.fillRect(x, GROUND + 2, 4 + ((h >>> 11) & 3) * 2, 2);
                }
            }
        }

        drawObstacle(ctx, pal, o, sim) {
            const x = Math.round(o.x);
            const tag = STAGE_LABELS[stageIndexAt(Math.max(0, (sim.px + o.x - W - 10) / PX_PER_M))];
            if (o.kind === 'test' || o.kind === 'tests' || o.kind === 'flaky') {
                const failing = o.kind !== 'flaky' || flakyFailing(sim.t, o.phase);
                const w = o.kind === 'tests' ? 20 : o.w;
                for (let i = 0; i < o.n; i++) {
                    if (failing) this.failBlock(ctx, pal, x + i * 24, o.y, w, o.h);
                    else this.passBlock(ctx, pal, x + i * 24, o.y, w, o.h);
                }
                this.tag(ctx, pal, o.kind === 'flaky' ? 'FLAKY' : tag, x + o.w / 2, o.y - 3);
            } else if (o.kind === 'conflict') {
                const y = o.y + (this.reduceMotion ? 0 : Math.round(Math.sin(sim.t * 6 + o.phase * 6) * 1.5));
                ctx.fillStyle = pal.fg;
                ctx.fillRect(x, y, o.w, o.h);
                ctx.fillStyle = pal.bg;
                ctx.font = F_TAG;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('<<<<<<<', x + o.w / 2, y + 8);
                ctx.fillText('>>>>>>>', x + o.w / 2, y + o.h - 7);
                this.tag(ctx, pal, tag, x + o.w / 2, y - 3);
            } else {
                const plateY = o.y + o.h - 30;
                ctx.fillStyle = pal.fg;
                ctx.fillRect(x + 7, 0, 2, plateY);
                ctx.fillRect(x + o.w - 9, 0, 2, plateY);
                ctx.fillRect(x, plateY, o.w, 30);
                ctx.fillStyle = pal.bg;
                ctx.font = F_TAG;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('DEPR', x + o.w / 2, plateY + 10);
                ctx.fillText('ECATED', x + o.w / 2, plateY + 21);
                this.tag(ctx, pal, tag, x + o.w / 2, plateY - 3);
            }
        }

        tag(ctx, pal, text, cx, bottom) {
            ctx.font = F_TAG;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillStyle = pal.muted;
            ctx.fillText(text, cx, bottom);
        }

        // Failing check: solid pixel block with a crenellated top and an X cut out.
        failBlock(ctx, pal, x, y, w, h) {
            ctx.fillStyle = pal.fg;
            ctx.fillRect(x, y + 2, w, h - 2);
            for (let tx = x; tx < x + w; tx += 4) ctx.fillRect(tx, y, 2, 2);
            ctx.fillStyle = pal.bg;
            const cx = x + (w >> 1) - 5, cy = y + Math.round(h * 0.4) - 4;
            for (let i = 0; i < 5; i++) {
                ctx.fillRect(cx + i * 2, cy + i * 2, 2, 2);
                ctx.fillRect(cx + 8 - i * 2, cy + i * 2, 2, 2);
            }
        }

        // Passing flaky test: dotted outline with a tick, harmless.
        passBlock(ctx, pal, x, y, w, h) {
            ctx.fillStyle = pal.muted;
            for (let tx = x; tx < x + w; tx += 4) { ctx.fillRect(tx, y, 2, 2); ctx.fillRect(tx, y + h - 2, 2, 2); }
            for (let ty = y; ty < y + h; ty += 4) { ctx.fillRect(x, ty, 2, 2); ctx.fillRect(x + w - 2, ty, 2, 2); }
            const cx = x + (w >> 1) - 5, cy = y + Math.round(h * 0.4);
            ctx.fillRect(cx, cy, 2, 2);
            ctx.fillRect(cx + 2, cy + 2, 2, 2);
            ctx.fillRect(cx + 4, cy, 2, 2);
            ctx.fillRect(cx + 6, cy - 2, 2, 2);
            ctx.fillRect(cx + 8, cy - 4, 2, 2);
        }

        drawPlayer(ctx, art, sim) {
            const feet = Math.round(sim.feet);
            const step = this.state === 'running' && sim.ground ? Math.floor(sim.t * 12) % 2 : 0;
            if (sim.duck) {
                const img = sim.dead ? art.duckDead : step ? art.duckB : art.duckA;
                ctx.drawImage(img, PLAYER_X, feet - DUCK_H, DUCK_W, DUCK_H);
                return;
            }
            const img = sim.dead ? (sim.ground ? art.dead : art.deadAir) : !sim.ground ? art.air : step ? art.runB : art.runA;
            ctx.drawImage(img, PLAYER_X, feet - RUN_H, RUN_W, RUN_H);
        }

        syncHud() {
            const sim = this.sim;
            const dist = Math.floor(sim.m);
            const score = scoreFor(sim.m);
            if (this.shown.stage !== sim.stage && this.hudStage) this.hudStage.textContent = STAGES[this.shown.stage = sim.stage].name;
            if (this.shown.dist !== dist && this.hudDist) this.hudDist.textContent = this.shown.dist = dist;
            if (this.shown.score !== score && this.hudScore) this.hudScore.textContent = this.shown.score = score;
        }

        cleanup() {
            this.sim = null;
            this.ctx = null;
            this.art = null;
            this.state = 'done';
            if (root.GameKit) root.GameKit.dispose(this);
        }
    }

    const api = { RunnerSim, stageIndexAt, speedAt, bonusAt, scoreFor, minGap, overlaps, flakyFailing, pickKind, deathMessage, STAGES, SCORE_CAP, GROUND, PLAYER_X, RUN_W, RUN_H, DUCK_H, DUCK_KINDS, W, H };
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root.GameKit) root.GameKit.register(ID, PipelineRunner);
})(typeof window !== 'undefined' ? window : globalThis);
