// Breakout — five levels of bricks with dev-themed capsules:
// Multi-thread (ball splits into 3), Hotfix (one-time safety net), Rollback (ball speed reset)
// and Scope Creep, a power-DOWN that pushes the wall down with worthless TODO bricks or squeezes the paddle.
(function () {
    'use strict';

    const W = 480;
    const H = 600;
    const COLS = 10;
    const ROWS = 10;
    const BW = 42;
    const BH = 18;
    const GAP = 4;
    const MARGIN = 12;
    const TOP = 56;
    const PITCH_X = BW + GAP;
    const PITCH_Y = BH + GAP;
    const R = 6;
    const PADDLE_Y = 556;
    const PADDLE_H = 12;
    const PADDLE_W = 84;
    const SHRUNK_W = 58;
    const PADDLE_SPEED = 560;
    const NET_Y = H - 10;
    const SUBSTEP = 4;
    const BASE_SPEED = 300;
    const LEVEL_SPEED_STEP = 15;
    const SPEED_STEP = 4;
    const MAX_SPEED = 560;
    const MIN_DY = 0.35;
    const MAX_BOUNCE = Math.PI / 3;
    const SPLIT_ANGLE = 0.4;
    const MAX_BALLS = 9;
    const MAX_CAPSULES = 4;
    const CAPSULE_SPEED = 120;
    const CAPSULE_W = 40;
    const CAPSULE_H = 16;
    const DROP_CHANCE = 0.14;
    const MAX_CREEPS = 2;
    const SHRINK_TIME = 12;
    const LIVES = 3;
    const POINTS_PER_HP = 10;
    const CLEAR_BONUS = 50;
    const LIFE_BONUS = 100;
    const PARTICLES = 160;

    // '.' empty, '1'-'3' hit points.
    const LEVELS = [
        { name: 'Hello, World', rows: ['2222222222', '1111111111', '1111111111', '1111111111', '1111111111'] },
        { name: 'Stack Trace', rows: ['....33....', '...2222...', '..211112..', '.21111112.', '2111111112'] },
        { name: 'Merge Conflict', rows: ['3333..3333', '2222..2222', '1111..1111', '..........', '1111..1111', '2222..2222'] },
        { name: 'Firewall', rows: ['3.3.3.3.3.', '.2.2.2.2.2', '1111111111', '2222222222', '1111111111', '.3.3..3.3.'] },
        { name: 'Legacy Monolith', rows: ['3333333333', '3222222223', '3211111123', '3211111123', '3222222223', '3333333333'] }
    ];

    const P_MULTI = 0;
    const P_HOTFIX = 1;
    const P_ROLLBACK = 2;
    const P_CREEP = 3;
    const POWERS = [
        { label: 'x3', name: 'Multi-thread', weight: 0.3 },
        { label: 'FIX', name: 'Hotfix', weight: 0.25 },
        { label: 'UNDO', name: 'Rollback', weight: 0.2 },
        { label: '+REQ', name: 'Scope Creep', weight: 0.25 }
    ];

    const EV_HIT = 1;
    const EV_BREAK = 2;
    const EV_POWER = 3;
    const EV_NET = 4;
    const EV_LIFE = 5;
    const EV_CLEAR = 6;
    const EV_OVER = 7;
    const EV_PADDLE = 8;
    const EV_WALL = 9;

    // Pushes a circle (b.x, b.y, radius R) out of a rectangle and reflects its unit direction.
    function resolveCircleRect(b, rx, ry, rw, rh) {
        const cx = b.x < rx ? rx : b.x > rx + rw ? rx + rw : b.x;
        const cy = b.y < ry ? ry : b.y > ry + rh ? ry + rh : b.y;
        let nx = b.x - cx;
        let ny = b.y - cy;
        const d2 = nx * nx + ny * ny;
        if (d2 >= R * R) return false;
        if (d2 > 1e-9) {
            const d = Math.sqrt(d2);
            nx /= d;
            ny /= d;
            b.x = cx + nx * R;
            b.y = cy + ny * R;
        } else {
            // Centre inside the rectangle: leave through the nearest side.
            const left = b.x - rx;
            const right = rx + rw - b.x;
            const up = b.y - ry;
            const down = ry + rh - b.y;
            const m = Math.min(left, right, up, down);
            nx = 0;
            ny = 0;
            if (m === up) { ny = -1; b.y = ry - R; } else if (m === down) { ny = 1; b.y = ry + rh + R; } else if (m === left) { nx = -1; b.x = rx - R; } else { nx = 1; b.x = rx + rw + R; }
        }
        const dot = b.dx * nx + b.dy * ny;
        if (dot < 0) {
            b.dx -= 2 * dot * nx;
            b.dy -= 2 * dot * ny;
        }
        return true;
    }

    // Keeps the direction a unit vector and never too flat, so the ball can't skim sideways forever.
    function fixAngle(b) {
        const len = Math.sqrt(b.dx * b.dx + b.dy * b.dy) || 1;
        b.dx /= len;
        b.dy /= len;
        if (Math.abs(b.dy) < MIN_DY) {
            b.dy = b.dy < 0 ? -MIN_DY : MIN_DY;
            b.dx = (b.dx < 0 ? -1 : 1) * Math.sqrt(1 - MIN_DY * MIN_DY);
        }
    }

    function maxScore() {
        let hp = 0;
        for (const level of LEVELS) {
            for (const row of level.rows) {
                for (const ch of row) if (ch >= '1' && ch <= '3') hp += Number(ch);
            }
        }
        let bonus = 0;
        for (let i = 1; i <= LEVELS.length; i++) bonus += CLEAR_BONUS * i;
        return hp * POINTS_PER_HP + bonus + LIFE_BONUS * LIVES;
    }

    // ---------- Pure simulation (no DOM) ----------
    class World {
        constructor(rand = Math.random) {
            this.rand = rand;
            this.hp = new Uint8Array(ROWS * COLS);
            this.maxHp = new Uint8Array(ROWS * COLS);
            this.creep = new Uint8Array(ROWS * COLS);
            this.balls = [];
            for (let i = 0; i < MAX_BALLS; i++) this.balls.push({ x: 0, y: 0, dx: 0, dy: -1, active: false });
            this.capsules = [];
            for (let i = 0; i < MAX_CAPSULES; i++) this.capsules.push({ x: 0, y: 0, type: 0, active: false });
            this.paddle = { x: W / 2, w: PADDLE_W };
            this.onEvent = null;
            this.score = 0;
            this.lives = LIVES;
            this.bricksBroken = 0;
            this.powerups = 0;
            this.state = 'ready';
            this.loadLevel(0);
        }

        emit(type, a = 0, b = 0, c = 0) {
            if (this.onEvent) this.onEvent(type, a, b, c);
        }

        loadLevel(index) {
            this.level = index;
            this.hp.fill(0);
            this.maxHp.fill(0);
            this.creep.fill(0);
            this.bricksLeft = 0;
            const rows = LEVELS[index].rows;
            for (let r = 0; r < rows.length; r++) {
                for (let c = 0; c < COLS; c++) {
                    const v = rows[r].charCodeAt(c) - 48;
                    if (v < 1 || v > 3) continue;
                    this.hp[r * COLS + c] = v;
                    this.maxHp[r * COLS + c] = v;
                    this.bricksLeft++;
                }
            }
            this.levelSpeed = Math.min(MAX_SPEED, BASE_SPEED + LEVEL_SPEED_STEP * index);
            this.creepsUsed = 0;
            this.net = false;
            this.resetRound();
        }

        resetRound() {
            this.state = 'ready';
            this.speed = this.levelSpeed;
            this.paddle.w = PADDLE_W;
            this.shrinkLeft = 0;
            for (let i = 0; i < MAX_CAPSULES; i++) this.capsules[i].active = false;
            for (let i = 0; i < MAX_BALLS; i++) this.balls[i].active = false;
            const b = this.balls[0];
            b.active = true;
            b.dx = 0;
            b.dy = -1;
            this.ballCount = 1;
            this.movePaddleTo(this.paddle.x);
        }

        movePaddleTo(x) {
            const half = this.paddle.w / 2;
            this.paddle.x = x < half ? half : x > W - half ? W - half : x;
            if (this.state === 'ready') {
                this.balls[0].x = this.paddle.x;
                this.balls[0].y = PADDLE_Y - R - 1;
            }
        }

        launch() {
            if (this.state !== 'ready') return false;
            const b = this.balls[0];
            const a = (this.rand() < 0.5 ? -1 : 1) * (0.15 + this.rand() * 0.25);
            b.dx = Math.sin(a);
            b.dy = -Math.cos(a);
            this.state = 'play';
            return true;
        }

        update(dt) {
            if (this.state !== 'play') return;
            if (this.shrinkLeft > 0) {
                this.shrinkLeft -= dt;
                if (this.shrinkLeft <= 0) {
                    this.shrinkLeft = 0;
                    this.paddle.w = PADDLE_W;
                    this.movePaddleTo(this.paddle.x);
                }
            }
            for (let i = 0; i < MAX_BALLS && this.state === 'play'; i++) {
                if (this.balls[i].active) this.stepBall(this.balls[i], dt);
            }
            if (this.state !== 'play') return;
            this.updateCapsules(dt);
            if (this.ballCount === 0) this.loseLife();
        }

        // Sub-stepped so a ball never moves more than SUBSTEP px (< R) between collision checks.
        stepBall(b, dt) {
            const dist = this.speed * dt;
            const n = Math.max(1, Math.ceil(dist / SUBSTEP));
            const d = dist / n;
            for (let s = 0; s < n; s++) {
                b.x += b.dx * d;
                b.y += b.dy * d;
                if (b.x < R) {
                    b.x = R;
                    if (b.dx < 0) this.emit(EV_WALL, b.x, b.y);
                    b.dx = Math.abs(b.dx);
                } else if (b.x > W - R) {
                    b.x = W - R;
                    if (b.dx > 0) this.emit(EV_WALL, b.x, b.y);
                    b.dx = -Math.abs(b.dx);
                }
                if (b.y < R) {
                    b.y = R;
                    if (b.dy < 0) this.emit(EV_WALL, b.x, b.y);
                    b.dy = Math.abs(b.dy);
                }
                if (this.hitPaddle(b)) continue;
                if (this.hitBricks(b)) {
                    if (this.state !== 'play') return;
                    continue;
                }
                if (b.dy > 0 && this.net && b.y + R >= NET_Y) {
                    b.y = NET_Y - R;
                    b.dy = -Math.abs(b.dy);
                    this.net = false;
                    this.emit(EV_NET, b.x, NET_Y);
                } else if (b.y - R > H) {
                    b.active = false;
                    this.ballCount--;
                    return;
                }
            }
        }

        hitPaddle(b) {
            const p = this.paddle;
            const half = p.w / 2;
            if (b.dy <= 0 || b.y + R < PADDLE_Y || b.y - R > PADDLE_Y + PADDLE_H) return false;
            if (b.x < p.x - half - R || b.x > p.x + half + R) return false;
            // Where the ball lands on the paddle sets the angle (up to 60 degrees off vertical).
            const off = Math.max(-1, Math.min(1, (b.x - p.x) / (half + R)));
            const a = off * MAX_BOUNCE;
            b.dx = Math.sin(a);
            b.dy = -Math.cos(a);
            b.y = PADDLE_Y - R;
            this.emit(EV_PADDLE, b.x);
            return true;
        }

        hitBricks(b) {
            const r1 = Math.min(ROWS - 1, Math.floor((b.y + R - TOP) / PITCH_Y));
            if (r1 < 0) return false;
            const r0 = Math.max(0, Math.floor((b.y - R - TOP) / PITCH_Y));
            const c0 = Math.max(0, Math.floor((b.x - R - MARGIN) / PITCH_X));
            const c1 = Math.min(COLS - 1, Math.floor((b.x + R - MARGIN) / PITCH_X));
            for (let r = r0; r <= r1; r++) {
                for (let c = c0; c <= c1; c++) {
                    const i = r * COLS + c;
                    if (!this.hp[i]) continue;
                    if (resolveCircleRect(b, MARGIN + c * PITCH_X, TOP + r * PITCH_Y, BW, BH)) {
                        fixAngle(b);
                        this.damage(i);
                        return true;
                    }
                }
            }
            return false;
        }

        damage(i) {
            const x = MARGIN + (i % COLS) * PITCH_X + BW / 2;
            const y = TOP + ((i / COLS) | 0) * PITCH_Y + BH / 2;
            const creep = this.creep[i] === 1;
            this.hp[i]--;
            if (!creep) this.score += POINTS_PER_HP;
            this.speed = Math.min(MAX_SPEED, this.speed + SPEED_STEP);
            if (this.hp[i] > 0) {
                this.emit(EV_HIT, x, y, this.hp[i]);
                return;
            }
            const tier = creep ? 0 : this.maxHp[i];
            this.maxHp[i] = 0;
            this.creep[i] = 0;
            this.bricksLeft--;
            this.bricksBroken++;
            this.emit(EV_BREAK, x, y, tier);
            if (this.bricksLeft === 0) this.clearLevel();
            else if (this.rand() < DROP_CHANCE) this.dropCapsule(x, y);
        }

        clearLevel() {
            this.score += CLEAR_BONUS * (this.level + 1);
            if (this.level === LEVELS.length - 1) {
                this.score += LIFE_BONUS * this.lives;
                this.state = 'won';
            } else {
                this.state = 'clear';
            }
            this.emit(EV_CLEAR, this.level + 1);
        }

        nextLevel() {
            if (this.state === 'clear') this.loadLevel(this.level + 1);
        }

        dropCapsule(x, y) {
            for (let i = 0; i < MAX_CAPSULES; i++) {
                const cap = this.capsules[i];
                if (cap.active) continue;
                cap.active = true;
                cap.x = x;
                cap.y = y;
                cap.type = this.pickPower();
                return;
            }
        }

        pickPower() {
            let roll = this.rand();
            for (let t = 0; t < POWERS.length; t++) {
                roll -= POWERS[t].weight;
                if (roll < 0) return t;
            }
            return POWERS.length - 1;
        }

        updateCapsules(dt) {
            const p = this.paddle;
            for (let i = 0; i < MAX_CAPSULES; i++) {
                const cap = this.capsules[i];
                if (!cap.active) continue;
                cap.y += CAPSULE_SPEED * dt;
                if (cap.y + CAPSULE_H / 2 >= PADDLE_Y && cap.y - CAPSULE_H / 2 <= PADDLE_Y + PADDLE_H
                    && cap.x + CAPSULE_W / 2 >= p.x - p.w / 2 && cap.x - CAPSULE_W / 2 <= p.x + p.w / 2) {
                    cap.active = false;
                    this.applyPower(cap.type);
                } else if (cap.y - CAPSULE_H / 2 > H) {
                    cap.active = false;
                }
            }
        }

        applyPower(type) {
            this.powerups++;
            let detail = 0;
            if (type === P_MULTI) this.split();
            else if (type === P_HOTFIX) this.net = true;
            else if (type === P_ROLLBACK) this.speed = this.levelSpeed;
            else detail = this.scopeCreep();
            this.emit(EV_POWER, type, detail);
        }

        // Multi-thread: the first live ball forks into three.
        split() {
            let src = null;
            for (let i = 0; i < MAX_BALLS && !src; i++) if (this.balls[i].active) src = this.balls[i];
            if (!src) return;
            for (let k = -1; k <= 1; k += 2) {
                let slot = null;
                for (let i = 0; i < MAX_BALLS && !slot; i++) if (!this.balls[i].active) slot = this.balls[i];
                if (!slot) return;
                const a = k * SPLIT_ANGLE;
                slot.x = src.x;
                slot.y = src.y;
                slot.dx = src.dx * Math.cos(a) - src.dy * Math.sin(a);
                slot.dy = src.dx * Math.sin(a) + src.dy * Math.cos(a);
                fixAngle(slot);
                slot.active = true;
                this.ballCount++;
            }
        }

        // Returns 1 when the wall advanced with a new TODO row, 2 when the paddle was squeezed instead.
        scopeCreep() {
            let room = this.creepsUsed < MAX_CREEPS;
            for (let c = 0; c < COLS && room; c++) if (this.hp[(ROWS - 1) * COLS + c]) room = false;
            if (room) {
                this.creepsUsed++;
                const end = (ROWS - 1) * COLS;
                this.hp.copyWithin(COLS, 0, end);
                this.maxHp.copyWithin(COLS, 0, end);
                this.creep.copyWithin(COLS, 0, end);
                for (let c = 0; c < COLS; c++) {
                    this.hp[c] = 1;
                    this.maxHp[c] = 1;
                    this.creep[c] = 1;
                }
                this.bricksLeft += COLS;
                return 1;
            }
            this.paddle.w = SHRUNK_W;
            this.shrinkLeft = SHRINK_TIME;
            this.movePaddleTo(this.paddle.x);
            return 2;
        }

        loseLife() {
            this.lives--;
            if (this.lives <= 0) {
                this.lives = 0;
                this.state = 'over';
                this.emit(EV_OVER);
                return;
            }
            this.resetRound();
            this.emit(EV_LIFE, this.lives);
        }
    }

    const Logic = {
        World, LEVELS, POWERS, resolveCircleRect, fixAngle, maxScore,
        P: { MULTI: P_MULTI, HOTFIX: P_HOTFIX, ROLLBACK: P_ROLLBACK, CREEP: P_CREEP },
        EV: { HIT: EV_HIT, BREAK: EV_BREAK, POWER: EV_POWER, NET: EV_NET, LIFE: EV_LIFE, CLEAR: EV_CLEAR, OVER: EV_OVER, PADDLE: EV_PADDLE, WALL: EV_WALL },
        C: { W, H, COLS, ROWS, BW, BH, GAP, MARGIN, TOP, PITCH_X, PITCH_Y, R, PADDLE_Y, PADDLE_H, PADDLE_W, SHRUNK_W, NET_Y, MAX_SPEED, MAX_BALLS, LIVES, POINTS_PER_HP, CLEAR_BONUS, LIFE_BONUS }
    };

    const POWER_TOASTS = ['Multi-thread: three balls!', 'Hotfix: safety net deployed', 'Rollback: speed reset'];
    const CREEP_TOASTS = ['', 'Scope creep! New TODOs pushed the wall down', 'Scope creep! Paddle squeezed'];
    const FX_TEXT = ['', 'Hotfix armed', 'Paddle squeezed', 'Hotfix armed · squeezed'];
    const DASH = [8, 6];
    const NO_DASH = [];

    // Arcade cabinet palette (same in both site themes): two screen rows per brick colour, top to bottom.
    const ROW_FACE = ['#ff3b30', '#ff9500', '#ffd60a', '#34c759', '#0a84ff'];
    const ROW_LIT = ['#ff9d97', '#ffc773', '#fff08a', '#9cebb0', '#7dbcff'];
    const ROW_DARK = ['#9e140c', '#9c5700', '#8f7400', '#1a7331', '#00479b'];
    const TODO_FACE = '#8e8e93';
    const TODO_LIT = '#c7c7cc';
    const TODO_DARK = '#4a4a4f';
    const DEBRIS = ROW_FACE.concat(TODO_FACE);
    const CAPSULE_FILL = ['#34c759', '#5ac8fa', '#ffd60a', '#ff3b30'];
    const PADDLE_COLOURS = ['#5ac8fa', '#d2f1ff', '#1b6a94'];
    const SQUEEZED_COLOURS = [ROW_FACE[0], ROW_LIT[0], ROW_DARK[0]];
    const ARMOUR = 'rgba(0, 0, 0, 0.45)';
    const CRACK = 'rgba(0, 0, 0, 0.6)';
    const BALL_GLOW = 'rgba(255, 255, 255, 0.16)';
    const BALL_HALF = 5;
    const ARCADE_MONO = '"Share Tech Mono", ui-monospace, Consolas, monospace';
    const BRICK_FONT = `700 9px ${ARCADE_MONO}`;
    const CAPSULE_FONT = `700 10px ${ARCADE_MONO}`;
    const TOAST_FONT = `16px ${ARCADE_MONO}`;
    const MSG_FONT = `18px ${ARCADE_MONO}`;
    const MSG_X = 24;

    // Raised tile: dark base, light top-left edge, flat face.
    function bevel(ctx, x, y, w, h, face, lit, dark) {
        ctx.fillStyle = dark;
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = lit;
        ctx.fillRect(x, y, w - 2, h - 3);
        ctx.fillStyle = face;
        ctx.fillRect(x + 2, y + 3, w - 4, h - 6);
    }

    function pill(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    class Breakout {
        constructor(hub) {
            this.hub = hub;
            this.maxScore = 5000;
            this.scoreManager = new HighScoreManager('breakout', 'higher');
            this.particles = [];
            for (let i = 0; i < PARTICLES; i++) this.particles.push({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, col: 0 });
        }

        async start() {
            const root = await GameKit.startScreen(this, {
                title: 'Breakout',
                icon: 'table-tennis-paddle-ball',
                description: `Smash ${LEVELS.length} levels of bricks. Catch the good patches, dodge the scope creep.`,
                howTo: [
                    'Move the paddle with the mouse, by dragging on touch screens, or with <kbd>←</kbd> <kbd>→</kbd> / <kbd>A</kbd> <kbd>D</kbd>. Click, release a touch or press <kbd>Space</kbd> to launch; <kbd>P</kbd> pauses.',
                    '<b class="bo-tag bo-multi">x3</b> Multi-thread splits the ball into three. <b class="bo-tag bo-fix">FIX</b> Hotfix adds a one-time safety net. <b class="bo-tag bo-undo">UNDO</b> Rollback resets the ball speed.',
                    '<b class="bo-tag bo-req">+REQ</b> Scope Creep is a trap: it pushes the wall down with extra TODO bricks (worth nothing) or squeezes your paddle. Dodge it!',
                    `Scoring: ${POINTS_PER_HP} per brick hit, ${CLEAR_BONUS} × level for each cleared level, ${LIFE_BONUS} per life left after the last level.`
                ]
            });
            if (!root) return;
            root.querySelector('#gkStart').addEventListener('click', () => this.play());
        }

        play() {
            const world = this.world = new World();
            world.onEvent = (type, a, b, c) => this.onWorldEvent(type, a, b, c);
            this.paused = false;
            this.left = false;
            this.right = false;
            this.elapsed = 0;
            this.toastText = '';
            this.toastLeft = 0;
            this.bannerText = '';
            this.toastSrc = '';
            this.toastCaps = '';
            this.msgSrc = '';
            this.msgCaps = '';
            this.hudCache = [-1, -1, -1, -1];
            for (let i = 0; i < PARTICLES; i++) this.particles[i].life = 0;
            const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
            this.readyText = coarse ? 'Drag to aim · lift your finger to launch' : 'Click or press Space to launch';
            this.pausedText = coarse ? 'Paused · tap to resume' : 'Paused · press P or click to resume';

            const st = GameKit.stage(this, {
                title: 'Breakout',
                icon: 'table-tennis-paddle-ball',
                width: W,
                height: H,
                hudHTML: `
                    <span class="gk-stat"><i class="fas fa-star"></i> <b data-bo="score">0</b></span>
                    <span class="gk-stat"><i class="fas fa-layer-group"></i> Level <b data-bo="level">1</b>/${LEVELS.length}</span>
                    <span class="gk-stat"><i class="fas fa-heart"></i> <b data-bo="lives">${LIVES}</b></span>
                    <span class="gk-stat bo-fx" data-bo="fx" role="status" hidden></span>`,
                hint: coarse
                    ? 'Drag anywhere on the board to move the paddle.'
                    : 'Mouse or ← → / A D to move · Space or click to launch · P to pause'
            });
            this.ctx = st.ctx;
            // Cabinet: the HUD becomes the LED marquee above a walled CRT screen; the kit keeps sizing the canvas from .gk-stage.
            const cabinet = document.createElement('div');
            cabinet.className = 'bo-cabinet';
            cabinet.innerHTML = '<div class="bo-screen"></div>';
            const screen = cabinet.firstElementChild;
            cabinet.insertBefore(st.hud, screen);
            screen.appendChild(st.canvas);
            st.body.appendChild(cabinet);
            this.hud = {
                score: st.hud.querySelector('[data-bo="score"]'),
                level: st.hud.querySelector('[data-bo="level"]'),
                lives: st.hud.querySelector('[data-bo="lives"]'),
                fx: st.hud.querySelector('[data-bo="fx"]')
            };
            screen.appendChild(this.hud.fx);
            GameKit.input(this, st.canvas, {
                onKey: (e, down) => this.onKey(e, down),
                onPointer: (type, x) => this.onPointer(type, x)
            });
            const onVisibility = () => {
                if (document.hidden && this.world && this.world.state === 'play') this.paused = true;
            };
            document.addEventListener('visibilitychange', onVisibility);
            GameKit.track(this, () => document.removeEventListener('visibilitychange', onVisibility));
            st.onResize = () => this.render();
            GameKit.loop(this, dt => this.update(dt), () => this.render());
            this.updateHud();
            st.canvas.focus({ preventScroll: true });
        }

        onKey(e, down) {
            const k = e.code || e.key;
            if (k === 'ArrowLeft' || k === 'KeyA') this.left = down;
            else if (k === 'ArrowRight' || k === 'KeyD') this.right = down;
            else if (!down || e.repeat) return;
            else if (k === 'Space' || k === 'ArrowUp' || k === 'KeyW' || e.key === ' ') this.action();
            else if (k === 'KeyP' || e.key === 'p' || e.key === 'P') this.togglePause();
        }

        onPointer(type, x) {
            if (type === 'up') this.action();
            else if (!this.paused) this.world.movePaddleTo(x);
        }

        action() {
            if (this.paused) this.paused = false;
            else this.world.launch();
        }

        togglePause() {
            const s = this.world.state;
            if (s === 'play' || s === 'ready') this.paused = !this.paused;
        }

        update(dt) {
            const w = this.world;
            if (this.paused) return;
            if (w.state === 'play' || w.state === 'ready') {
                const dir = (this.right ? 1 : 0) - (this.left ? 1 : 0);
                if (dir) w.movePaddleTo(w.paddle.x + dir * PADDLE_SPEED * dt);
            }
            if (w.state === 'play') this.elapsed += dt;
            w.update(dt);
            this.updateParticles(dt);
            if (this.toastLeft > 0) this.toastLeft -= dt;
            this.updateHud();
        }

        onWorldEvent(type, a, b, c) {
            const w = this.world;
            if (type === EV_HIT || type === EV_BREAK) {
                // Atari-style: bricks higher up the wall ring higher.
                const rowUp = ROWS - 1 - Math.max(0, Math.min(ROWS - 1, ((b - TOP) / PITCH_Y) | 0));
                GameKit.sfx('brick', { pitch: 0.8 + rowUp * 0.08, pan: (a / W - 0.5) * 0.6 });
                if (type === EV_BREAK) this.burst(a, b, c);
            } else if (type === EV_PADDLE) {
                GameKit.sfx('paddle', { pan: (a / W - 0.5) * 0.6 });
            } else if (type === EV_WALL) {
                GameKit.sfx('bounce', { pan: (a / W - 0.5) * 0.6 });
            } else if (type === EV_POWER) {
                GameKit.sfx(a === P_CREEP ? 'wrong' : 'coin');
                this.toast(a === P_CREEP ? CREEP_TOASTS[b] : POWER_TOASTS[a]);
            } else if (type === EV_NET) {
                GameKit.sfx('bounce', { pitch: 0.8, pan: (a / W - 0.5) * 0.6 });
                this.toast('Hotfix caught the ball!');
            } else if (type === EV_LIFE) {
                GameKit.sfx('lose');
                this.toast(a === 1 ? 'Ball lost! Last life' : `Ball lost! ${a} lives left`);
            } else if (type === EV_CLEAR) {
                if (w.state === 'won') {
                    this.bannerText = 'All levels shipped!';
                    GameKit.after(this, 1200, () => this.end(true));
                } else {
                    GameKit.sfx('levelUp');
                    this.bannerText = `Level ${a} shipped! +${CLEAR_BONUS * a}`;
                    GameKit.after(this, 1500, () => {
                        this.bannerText = '';
                        this.world.nextLevel();
                        this.toast(`Level ${this.world.level + 1}: ${LEVELS[this.world.level].name}`);
                    });
                }
            } else if (type === EV_OVER) {
                GameKit.after(this, 700, () => this.end(false));
            }
        }

        toast(text) {
            this.toastText = text;
            this.toastLeft = 2;
        }

        burst(x, y, tier) {
            if (GameKit.reducedMotion()) return;
            const col = tier ? Math.min(ROW_FACE.length - 1, Math.max(0, ((y - TOP) / (PITCH_Y * 2)) | 0)) : ROW_FACE.length;
            let n = 8;
            for (let i = 0; i < PARTICLES && n > 0; i++) {
                const p = this.particles[i];
                if (p.life > 0) continue;
                const a = Math.random() * Math.PI * 2;
                const sp = 40 + Math.random() * 120;
                p.x = x;
                p.y = y;
                p.vx = Math.cos(a) * sp;
                p.vy = Math.sin(a) * sp;
                p.life = p.max = 0.45 + Math.random() * 0.3;
                p.col = col;
                n--;
            }
        }

        updateParticles(dt) {
            for (let i = 0; i < PARTICLES; i++) {
                const p = this.particles[i];
                if (p.life <= 0) continue;
                p.life -= dt;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.vy += 320 * dt;
            }
        }

        updateHud() {
            const w = this.world;
            const c = this.hudCache;
            const fx = (w.net ? 1 : 0) | (w.shrinkLeft > 0 ? 2 : 0);
            if (c[0] !== w.score) this.hud.score.textContent = c[0] = w.score;
            if (c[1] !== w.level) this.hud.level.textContent = (c[1] = w.level) + 1;
            if (c[2] !== w.lives) this.hud.lives.textContent = c[2] = w.lives;
            if (c[3] !== fx) {
                c[3] = fx;
                this.hud.fx.hidden = fx === 0;
                this.hud.fx.textContent = FX_TEXT[fx];
            }
        }

        end(won) {
            const w = this.world;
            GameKit.finish(this, {
                score: w.score,
                won,
                title: won ? 'All levels shipped!' : 'Game over',
                stats: [
                    { icon: 'layer-group', label: 'Level', value: `${won ? LEVELS.length : w.level + 1}/${LEVELS.length}` },
                    { icon: 'cubes', label: 'Bricks broken', value: w.bricksBroken },
                    { icon: 'capsules', label: 'Capsules caught', value: w.powerups },
                    { icon: 'clock', label: 'Time', value: `${Math.round(this.elapsed)}s` }
                ],
                rating: won
                    ? (w.lives === LIVES ? 'Zero incidents. Ship it!' : 'Shipped, with a few incidents.')
                    : w.level >= 3 ? 'So close to production.' : 'Back to the backlog.'
            });
        }

        render() {
            const ctx = this.ctx;
            const w = this.world;
            if (!ctx || !w) return;
            ctx.globalAlpha = 1;
            ctx.fillStyle = '#000000';
            ctx.fillRect(0, 0, W, H);
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            this.drawBricks(ctx, w);

            if (w.net) {
                ctx.strokeStyle = ROW_FACE[3];
                ctx.lineWidth = 3;
                ctx.setLineDash(DASH);
                ctx.beginPath();
                ctx.moveTo(4, NET_Y);
                ctx.lineTo(W - 4, NET_Y);
                ctx.stroke();
                ctx.setLineDash(NO_DASH);
            }

            ctx.font = CAPSULE_FONT;
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = '#ffffff';
            for (let i = 0; i < MAX_CAPSULES; i++) {
                const cap = w.capsules[i];
                if (!cap.active) continue;
                pill(ctx, cap.x - CAPSULE_W / 2, cap.y - CAPSULE_H / 2, CAPSULE_W, CAPSULE_H, CAPSULE_H / 2);
                ctx.fillStyle = CAPSULE_FILL[cap.type];
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = '#000000';
                ctx.fillText(POWERS[cap.type].label, cap.x, cap.y + 0.5);
            }

            const pw = w.paddle.w;
            const pc = w.shrinkLeft > 0 ? SQUEEZED_COLOURS : PADDLE_COLOURS;
            bevel(ctx, w.paddle.x - pw / 2, PADDLE_Y, pw, PADDLE_H, pc[0], pc[1], pc[2]);

            // Square arcade ball with a stepped glow (collision still uses radius R).
            ctx.fillStyle = BALL_GLOW;
            for (let i = 0; i < MAX_BALLS; i++) {
                const b = w.balls[i];
                if (!b.active) continue;
                ctx.fillRect(b.x - BALL_HALF * 2, b.y - BALL_HALF * 2, BALL_HALF * 4, BALL_HALF * 4);
                ctx.fillRect(b.x - BALL_HALF * 1.5, b.y - BALL_HALF * 1.5, BALL_HALF * 3, BALL_HALF * 3);
            }
            ctx.fillStyle = '#ffffff';
            for (let i = 0; i < MAX_BALLS; i++) {
                const b = w.balls[i];
                if (b.active) ctx.fillRect(b.x - BALL_HALF, b.y - BALL_HALF, BALL_HALF * 2, BALL_HALF * 2);
            }

            for (let i = 0; i < PARTICLES; i++) {
                const q = this.particles[i];
                if (q.life <= 0) continue;
                ctx.globalAlpha = q.life / q.max;
                ctx.fillStyle = DEBRIS[q.col];
                ctx.fillRect(q.x - 2, q.y - 2, 4, 4);
            }
            ctx.globalAlpha = 1;

            if (this.toastLeft > 0 && this.toastText) {
                if (this.toastSrc !== this.toastText) {
                    this.toastSrc = this.toastText;
                    this.toastCaps = this.toastText.toUpperCase();
                }
                ctx.globalAlpha = Math.min(1, this.toastLeft * 2);
                ctx.fillStyle = ROW_FACE[2];
                ctx.font = TOAST_FONT;
                ctx.fillText(this.toastCaps, W / 2, PADDLE_Y - 80);
                ctx.globalAlpha = 1;
            }

            let msg = '';
            if (this.paused) msg = this.pausedText;
            else if (w.state === 'ready') msg = this.readyText;
            else if (w.state === 'clear' || w.state === 'won') msg = this.bannerText;
            if (msg) {
                if (this.msgSrc !== msg) {
                    this.msgSrc = msg;
                    this.msgCaps = msg.toUpperCase();
                }
                ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
                ctx.fillRect(MSG_X, 372, W - MSG_X * 2, 52);
                ctx.strokeStyle = ROW_FACE[2];
                ctx.lineWidth = 2;
                ctx.strokeRect(MSG_X + 1, 373, W - MSG_X * 2 - 2, 50);
                ctx.fillStyle = '#ffffff';
                ctx.font = MSG_FONT;
                ctx.fillText(this.msgCaps, W / 2, 398);
            }
        }

        // Colour comes from the screen row (two rows per colour); pips show the hits left, cracks show damage.
        drawBricks(ctx, w) {
            ctx.font = BRICK_FONT;
            ctx.beginPath();
            for (let r = 0; r < ROWS; r++) {
                const y = TOP + r * PITCH_Y;
                const tone = r >> 1;
                for (let c = 0; c < COLS; c++) {
                    const i = r * COLS + c;
                    const hp = w.hp[i];
                    if (!hp) continue;
                    const x = MARGIN + c * PITCH_X;
                    if (w.creep[i]) {
                        bevel(ctx, x, y, BW, BH, TODO_FACE, TODO_LIT, TODO_DARK);
                        ctx.fillStyle = '#1c1c1e';
                        ctx.fillText('TODO', x + BW / 2, y + BH / 2 + 0.5);
                        continue;
                    }
                    bevel(ctx, x, y, BW, BH, ROW_FACE[tone], ROW_LIT[tone], ROW_DARK[tone]);
                    if (hp > 1) {
                        ctx.fillStyle = ARMOUR;
                        const left = x + (BW - (hp * 7 - 3)) / 2;
                        for (let k = 0; k < hp; k++) ctx.fillRect(left + k * 7, y + BH / 2 - 2, 4, 4);
                    }
                    if (w.maxHp[i] > hp) {
                        ctx.moveTo(x + BW - 14, y + 4);
                        ctx.lineTo(x + BW - 9, y + 9);
                        ctx.lineTo(x + BW - 12, y + 12);
                        ctx.lineTo(x + BW - 6, y + BH - 4);
                    }
                }
            }
            ctx.strokeStyle = CRACK;
            ctx.lineWidth = 1.5;
            ctx.stroke();
        }

        cleanup() {
            this.paused = true;
            GameKit.dispose(this);
        }
    }

    Breakout.Logic = Logic;

    GameKit.style('breakout', `
        #typingGame .gk-breakout {
            --bo-arcade: 'Orbitron', 'Share Tech Mono', ui-monospace, Consolas, monospace;
            --bo-mono: 'Share Tech Mono', ui-monospace, Consolas, monospace;
            --bo-title: #ffd60a; --bo-accent: #ff9f2e; --bo-focus: #ffd60a;
            --bo-bezel: 16px; --bo-wall: 6px;
        }
        body.light-theme #typingGame .gk-breakout { --bo-title: #a3140c; --bo-accent: #9c4a00; --bo-focus: #00479b; }
        #typingGame .gk-breakout .game-header h3, #typingGame .gk-breakout .game-start-screen h4, #typingGame .gk-breakout.gk-over h2 {
            font-family: var(--bo-arcade); font-weight: 700; letter-spacing: 2px; text-transform: uppercase; color: var(--bo-title);
        }
        #typingGame .gk-breakout .game-header h3 i, #typingGame .gk-breakout.gk-over h2 i { color: var(--bo-accent); }
        #typingGame .gk-breakout .game-icon-large {
            display: inline-flex; align-items: flex-end; justify-content: center; width: 6.5rem; height: 6.5rem;
            padding-bottom: 0.65rem; font-size: 2.1rem; color: #ffffff; border-radius: 10px;
            border: 5px solid #9aa0a8; border-bottom-color: #2b2f38;
            background:
                repeating-linear-gradient(90deg, transparent 0 16px, #000 16px 18px) 0 8px / 100% 33px no-repeat,
                linear-gradient(#ff3b30 0 5px, #000 5px 7px, #ff9500 7px 12px, #000 12px 14px, #ffd60a 14px 19px, #000 19px 21px,
                    #34c759 21px 26px, #000 26px 28px, #0a84ff 28px 33px) 0 8px / 100% 33px no-repeat,
                #000;
            box-shadow: 0 0 0 3px #1a1c22, 0 8px 18px rgba(0, 0, 0, 0.35), 0 0 22px rgba(255, 214, 10, 0.18);
            animation: none;
        }
        #typingGame .gk-breakout .game-icon-large i { color: #ffffff; }
        #typingGame .gk-breakout .highscore-preview {
            background: #000; border: 4px solid #9aa0a8; border-radius: 10px; box-shadow: 0 0 0 3px #1a1c22, 0 0 22px rgba(90, 200, 250, 0.12);
        }
        #typingGame .gk-breakout .score-preview-item { background: #0b0b0d; border: 1px solid #3a3d44; border-radius: 6px; }
        #typingGame .gk-breakout .score-preview-label, #typingGame .gk-breakout .score-preview-name,
        #typingGame .gk-breakout .score-preview-empty { color: #e5e5ea; opacity: 1; }
        #typingGame .gk-breakout .score-preview-label, #typingGame .gk-breakout .score-preview-empty p {
            font-family: var(--bo-mono); letter-spacing: 1px; text-transform: uppercase;
        }
        #typingGame .gk-breakout .score-preview-icon, #typingGame .gk-breakout .score-preview-value { color: #5ac8fa; opacity: 1; }
        #typingGame .gk-breakout .score-preview-item.global .score-preview-icon,
        #typingGame .gk-breakout .score-preview-item.global .score-preview-value { color: #ffd60a; }
        #typingGame .gk-breakout .score-preview-value { font-family: var(--bo-arcade); }
        #typingGame .gk-breakout .score-preview-empty i { color: #ffd60a; opacity: 0.8; }
        #typingGame .gk-breakout .btn-view-leaderboard {
            min-height: 44px; border-radius: 10px; border: 2px solid #ffd60a; background: #111318; color: #ffd60a;
            font-family: var(--bo-mono); letter-spacing: 1px; text-transform: uppercase;
        }
        #typingGame .gk-breakout .btn-view-leaderboard:hover {
            background: #22252c; color: #ffe14d; border-color: #ffe14d; box-shadow: 0 0 16px rgba(255, 214, 10, 0.3);
        }
        #typingGame .gk-breakout .game-start-screen h4 {
            padding-bottom: 0.6rem;
            background: linear-gradient(90deg, #ff3b30 0 20%, #ff9500 20% 40%, #ffd60a 40% 60%, #34c759 60% 80%, #0a84ff 80%)
                center bottom / min(13rem, 70%) 5px no-repeat;
        }
        #typingGame .gk-breakout .bo-tag {
            display: inline-block; min-width: 2.8em; padding: 0 0.45em; border-radius: 999px; text-align: center;
            font-family: var(--bo-mono); font-size: 0.8em; font-weight: 700; color: #000; border: 1px solid rgba(0, 0, 0, 0.55);
        }
        #typingGame .gk-breakout .bo-multi { background: #34c759; }
        #typingGame .gk-breakout .bo-fix { background: #5ac8fa; }
        #typingGame .gk-breakout .bo-undo { background: #ffd60a; }
        #typingGame .gk-breakout .bo-req { background: #ff3b30; }
        #typingGame .gk-breakout .btn-game-start, #typingGame .gk-breakout .play-again-btn {
            min-height: 44px; border-radius: 10px; border: 3px solid #111111; background: #ffd60a; color: #111111;
            font-family: var(--bo-arcade); font-weight: 700; letter-spacing: 1px; text-transform: uppercase;
            box-shadow: 0 4px 0 #8f7400, 0 0 18px rgba(255, 214, 10, 0.3);
        }
        #typingGame .gk-breakout .btn-game-start:hover, #typingGame .gk-breakout .play-again-btn:hover {
            background: #ffe14d; color: #111111; box-shadow: 0 6px 0 #8f7400, 0 0 24px rgba(255, 214, 10, 0.45);
        }
        #typingGame .gk-breakout .btn-secondary {
            min-height: 44px; border-radius: 10px; border: 2px solid #3a3d44; background: #111318; color: #f5f5f7;
        }
        #typingGame .gk-breakout .btn-secondary:hover { background: #22252c; color: #ffffff; border-color: #ffd60a; }
        #typingGame .gk-breakout button:focus-visible { outline: 3px solid var(--bo-focus); outline-offset: 3px; }

        #typingGame .gk-breakout .gk-stage { width: auto; margin: 0 calc(var(--bo-bezel) + var(--bo-wall) + 1px); }
        #typingGame .gk-breakout .bo-cabinet {
            position: relative; flex: none; display: flex; flex-direction: column; align-items: center;
            padding: 0 var(--bo-bezel) var(--bo-bezel); border-radius: 16px 16px 10px 10px; border: 1px solid #000;
            background: linear-gradient(180deg, #2b2f38 0%, #1a1c22 45%, #111216 100%);
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12), inset 0 -4px 10px rgba(0, 0, 0, 0.5), 0 14px 30px rgba(0, 0, 0, 0.35);
        }
        #typingGame .gk-breakout .bo-cabinet::before, #typingGame .gk-breakout .bo-cabinet::after {
            content: ''; position: absolute; top: 60px; bottom: 14px; width: 6px; border-radius: 3px; pointer-events: none;
            background: linear-gradient(90deg, #ff3b30 0 2px, #ff9500 2px 4px, #ffd60a 4px 6px);
        }
        #typingGame .gk-breakout .bo-cabinet::before { left: calc((var(--bo-bezel) - 6px) / 2); }
        #typingGame .gk-breakout .bo-cabinet::after { right: calc((var(--bo-bezel) - 6px) / 2); transform: scaleX(-1); }
        #typingGame .gk-breakout .bo-cabinet .gk-hud {
            align-self: stretch; flex-wrap: nowrap; justify-content: space-between; gap: 0.4rem; margin: 0; padding: 10px 0 9px;
        }
        #typingGame .gk-breakout .gk-hud .gk-stat {
            min-width: 0; overflow: hidden; gap: 0.4rem; padding: 0.3rem 0.65rem; border-radius: 6px;
            background: #050506; border: 1px solid #3a3d44; box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.8);
            color: #c9ccd1; font-family: var(--bo-mono); font-size: 0.85rem; text-transform: uppercase;
        }
        #typingGame .gk-breakout .gk-hud .gk-stat b { font-family: var(--bo-arcade); color: #ffd60a; text-shadow: 0 0 6px rgba(255, 214, 10, 0.55); }
        #typingGame .gk-breakout .gk-hud .gk-stat i { color: #ffd60a; }
        #typingGame .gk-breakout .gk-hud .gk-stat:nth-child(2) i { color: #34c759; }
        #typingGame .gk-breakout .gk-hud .gk-stat:nth-child(3) i { color: #ff3b30; }
        #typingGame .gk-breakout .bo-screen {
            position: relative; line-height: 0; background: #000;
            border: var(--bo-wall) solid #9aa0a8; border-bottom: 0;
            box-shadow: 0 0 0 2px #050506, 0 0 26px rgba(90, 200, 250, 0.16);
        }
        #typingGame .gk-breakout .bo-screen::after {
            content: ''; position: absolute; inset: 0; z-index: 1; pointer-events: none;
            background:
                linear-gradient(160deg, rgba(255, 255, 255, 0.07) 0%, rgba(255, 255, 255, 0) 32%),
                repeating-linear-gradient(180deg, rgba(0, 0, 0, 0) 0 2px, rgba(0, 0, 0, 0.18) 2px 3px),
                radial-gradient(ellipse at 50% 45%, rgba(0, 0, 0, 0) 62%, rgba(0, 0, 0, 0.42) 100%);
        }
        #typingGame .gk-breakout .gk-canvas { border: 0; border-radius: 0; }
        #typingGame .gk-breakout .gk-canvas:focus-visible { outline: 3px solid #ffd60a; outline-offset: 2px; }
        #typingGame .gk-breakout .bo-fx {
            position: absolute; top: 6px; right: 6px; z-index: 2; pointer-events: none; line-height: 1.3;
            padding: 0.15rem 0.5rem; border-radius: 4px; font-family: var(--bo-mono); font-size: 0.78rem; text-transform: uppercase;
            color: #ffd60a; background: rgba(0, 0, 0, 0.8); border: 1px solid rgba(255, 214, 10, 0.65);
        }
        #typingGame .gk-breakout .bo-fx[hidden] { display: none; }

        #typingGame .gk-breakout.gk-over { padding: 1.5rem 1.25rem 1.75rem; width: calc(100% - 2rem); max-width: 860px; margin: 1rem auto; }
        #typingGame .gk-breakout.gk-over h2 { font-size: clamp(1.3rem, 5vw, 2rem); margin: 0 0 1rem; }
        #typingGame .gk-breakout .final-stats {
            display: flex; flex-wrap: wrap; justify-content: center; gap: 0.6rem; max-width: 640px; margin: 1rem auto; padding: 1rem;
            border-radius: 8px; border: 6px solid #9aa0a8; box-shadow: 0 0 0 3px #1a1c22, 0 0 24px rgba(90, 200, 250, 0.15);
            background: repeating-linear-gradient(180deg, rgba(255, 255, 255, 0.03) 0 2px, rgba(0, 0, 0, 0) 2px 4px), #000;
        }
        #typingGame .gk-breakout .stat-item {
            display: flex; align-items: center; gap: 0.6rem; min-width: 120px; padding: 0.55rem 0.8rem; text-align: left;
            background: #0b0b0d; border: 1px solid #2c2f36; border-radius: 6px;
        }
        #typingGame .gk-breakout .stat-item i { color: #ffd60a; font-size: 1.1rem; }
        #typingGame .gk-breakout .stat-item:nth-child(2) i { color: #ff9500; }
        #typingGame .gk-breakout .stat-item:nth-child(3) i { color: #34c759; }
        #typingGame .gk-breakout .stat-item:nth-child(4) i { color: #5ac8fa; }
        #typingGame .gk-breakout .stat-item:nth-child(5) i { color: #ff3b30; }
        #typingGame .gk-breakout .stat-label { color: #c9ccd1; font-family: var(--bo-mono); font-size: 0.75rem; letter-spacing: 1px; text-transform: uppercase; }
        #typingGame .gk-breakout .stat-value {
            color: #ffd60a; font-family: var(--bo-arcade); font-size: 1.3rem; font-weight: 700; text-shadow: 0 0 6px rgba(255, 214, 10, 0.45);
        }
        #typingGame .gk-breakout .rating {
            color: var(--bo-accent); font-family: var(--bo-mono); font-size: 1.1rem; letter-spacing: 1px; text-transform: uppercase; margin-top: 0.5rem;
        }
        @media (max-width: 520px) {
            #typingGame .gk-breakout { --bo-bezel: 10px; --bo-wall: 4px; }
            #typingGame .gk-breakout.gk-over { width: 100%; margin: 0; padding: 1rem 0.75rem; }
            #typingGame .gk-breakout .bo-cabinet .gk-hud { gap: 0.3rem; }
            #typingGame .gk-breakout .gk-hud .gk-stat { font-size: 0.78rem; padding: 0.25rem 0.5rem; gap: 0.3rem; }
            #typingGame .gk-breakout .stat-item { min-width: 0; flex: 1 1 40%; }
        }
        @media (prefers-reduced-motion: reduce) {
            #typingGame .gk-breakout .btn-game-start:hover, #typingGame .gk-breakout .play-again-btn:hover,
            #typingGame .gk-breakout .btn-view-leaderboard:hover, #typingGame .gk-breakout .score-preview-item:hover { transform: none; }
        }
    `);

    GameKit.register('breakout', Breakout);
})();
