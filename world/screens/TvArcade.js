// ===================================
// WORLD — TV ARCADE
// Games playable on the wall TV without leaving the room. The TV itself runs
// three classics, each in the look people remember: Snake on a Nokia-green
// LCD, Breakout with the Atari rainbow wall, Pong in black and white with a
// dashed net. Each of the three consoles on the TV unit runs its own set
// (tvGames.js), chosen with setSource() when a console is clicked. Arrows/WASD
// or the mouse play, Space pauses. Scores are just for fun (best of this
// visit); the ranked versions with leaderboards live on the Games page.
// ===================================

import { CanvasScreen, FONT, MONO, DISPLAY, openLink } from './CanvasScreen.js';
import { EXT, SOURCES } from './tvGames.js';

const H = 540;
const GAMES_URL = 'tools/games.html';

const GAMES = [
    { id: 'snake', title: 'SNAKE', blurb: 'Eat, grow, don’t bite yourself.', keys: 'Arrows / WASD · swipe on touch' },
    { id: 'breakout', title: 'BREAKOUT', blurb: 'Knock down two walls of bricks.', keys: 'Mouse or ← → · Space launches' },
    { id: 'pong', title: 'PONG', blurb: 'First to 7 against the TV.', keys: 'Mouse or ↑ ↓ / W S' },
];

// Menu colours per source, so each console looks like its own menu
const LOOK = {
    tv: { glow: '#ff40a0', title: '#ffd6ec', hi: '#ff8fca', rgb: '255, 64, 160' },
    playstation: { glow: '#3b82f6', title: '#dbeafe', hi: '#93c5fd', rgb: '59, 130, 246' },
    xbox: { glow: '#22c55e', title: '#dcfce7', hi: '#86efac', rgb: '34, 197, 94' },
    xboxSeries: { glow: '#14b8a6', title: '#ccfbf1', hi: '#5eead4', rgb: '20, 184, 166' },
};

const gameInfo = (id) => GAMES.find((g) => g.id === id) || EXT[id];

const KEYMAP = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    Space: 'action', Enter: 'enter', NumpadEnter: 'enter', KeyP: 'pause', KeyM: 'menu', Backspace: 'menu',
};

// Nokia 3310 LCD
const LCD_BG = '#c7f0d8';
const LCD_INK = '#43523d';
// Atari Breakout rows (two of each), points per brick
const BRICK_ROWS = [
    { color: '#c84848', pts: 7 }, { color: '#c84848', pts: 7 },
    { color: '#c66c3a', pts: 5 }, { color: '#c66c3a', pts: 5 },
    { color: '#48a048', pts: 3 }, { color: '#48a048', pts: 3 },
    { color: '#a2a22a', pts: 1 }, { color: '#a2a22a', pts: 1 },
];
// 3x5 pixel digits for the Pong score
const DIGITS = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001',
    '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111'];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---- sound: classic blips through the site's soft shared output (ui-sounds.js) ----
let bus = null;
function blip(freq, dur, peak = 0.22, type = 'square', glideTo = 0, at = 0) {
    try {
        const shared = window.soundSystem && window.soundSystem.output && window.soundSystem.output();
        if (!shared) return;
        const ctx = shared.ctx;
        if (!bus || bus.context !== ctx) {
            bus = ctx.createGain();
            bus.connect(shared.out);
        }
        const t = ctx.currentTime + at;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g);
        g.connect(bus);
        o.start(t);
        o.stop(t + dur + 0.02);
    } catch (e) { /* sound is optional */ }
}
const SFX = {
    select: () => blip(660, 0.05, 0.16),
    eat: () => blip(880, 0.07, 0.24),
    death: () => blip(660, 0.45, 0.24, 'square', 110),
    paddle: () => blip(440, 0.06, 0.26),
    wall: () => blip(220, 0.05, 0.22),
    brick: (row) => blip(560 + (8 - row) * 45, 0.07, 0.22),
    pongPaddle: () => blip(459, 0.04, 0.26),
    pongWall: () => blip(226, 0.04, 0.24),
    point: () => blip(490, 0.25, 0.24),
    lifeLost: () => [494, 415, 349].forEach((f, i) => blip(f, 0.12, 0.2, 'square', 0, i * 0.1)),
    levelUp: () => [523, 659, 784, 1047].forEach((f, i) => blip(f, 0.1, 0.2, 'square', 0, i * 0.07)),
};
function finishSound(won) {
    try { if (window.soundSystem) window.soundSystem.play(won ? 'gameWin' : 'gameOver'); } catch (e) { /* optional */ }
}

export class TvArcade extends CanvasScreen {
    constructor(aspect) {
        super(Math.round(H * aspect), H, 1);
        this.active = false;      // the camera is on the TV and keys go to the game
        this.powered = true;      // false = the TV is switched off (black glass)
        this.onPower = null;      // (on) — the room reacts (sound, leaving the TV view)
        this.screen = 'menu';     // menu | play | over
        this.source = 'tv';       // which game set the menu shows (see SOURCES in tvGames.js)
        this.game = null;         // a game id: snake | breakout | pong | a console game
        this.paused = false;
        this.sel = 0;
        this.overSel = 0;
        this.best = {};
        for (const s of Object.values(SOURCES)) for (const id of s.games) this.best[id] = 0;
        this.held = { up: false, down: false, left: false, right: false };
        this.pointer = null;      // canvas point under the mouse / finger
        this.mouseCtl = false;    // the paddle follows the pointer until a key is used
        this.swipe = null;
        this.result = null;
        this.g = null;
        this.t = 0;
        this.frameInterval = 0.2;
    }

    // ---- room hooks ----
    activate() {
        this.active = true;
        this.animating = this.powered;
        this.invalidate();
    }

    deactivate() {
        this.active = false;
        this.animating = false;
        this.mouseCtl = false;
        this.pointer = null;
        this.swipe = null;
        for (const k of Object.keys(this.held)) this.held[k] = false;
        if (this.screen === 'play') this.paused = true;
        this.invalidate();
    }

    /** Switch the TV on or off. Off ends the running game and blanks the glass. */
    setPower(on) {
        on = !!on;
        if (on === this.powered) return on;
        this.powered = on;
        if (!on) {
            this.toMenu();
            this.mouseCtl = false;
            this.pointer = null;
            this.swipe = null;
            for (const k of Object.keys(this.held)) this.held[k] = false;
        }
        this.animating = on && this.active;
        this.invalidate();
        if (this.onPower) this.onPower(on);
        return on;
    }

    /** Show another game set (the TV's own, or one console's). A different set returns to its menu. */
    setSource(id) {
        if (!SOURCES[id]) id = 'tv';
        if (id === this.source) return id;
        this.source = id;
        this.sel = 0;
        this.toMenu();
        return id;
    }

    /** Ids of the games in the set on screen. */
    ids() {
        return SOURCES[this.source].games;
    }

    blip(freq, dur, peak, type, glideTo) {
        blip(freq, dur, peak, type, glideTo);
    }

    hover(uv) {
        if (uv && this.active && this.powered) {
            const p = this.toCanvas(uv);
            if (!this.pointer || Math.abs(p.x - this.pointer.x) + Math.abs(p.y - this.pointer.y) > 0.5) this.mouseCtl = true;
            this.pointer = p;
        }
        const before = this.hoverId;
        const used = super.hover(uv);
        // Pointing at a card selects it once; resting on it doesn't fight the arrow keys.
        if (this.active && this.hoverId !== before && this.screen === 'menu') {
            const i = this.ids().findIndex((id) => `card-${id}` === this.hoverId);
            if (i >= 0 && i !== this.sel) this._select(i);
        }
        return used;
    }

    leave() {
        this.pointer = null;
        super.leave();
    }

    click(uv) {
        if (!this.active || !this.powered) return false;
        if (super.click(uv)) return true;
        if (this.screen === 'play') {
            if (this.paused) return this._resume();
            if (this.game === 'breakout' && this.g.stuck) {
                this._launch();
                return true;
            }
            const ext = EXT[this.game];
            if (ext && ext.click) {
                ext.click(this, this.g);
                return true;
            }
        }
        return false;
    }

    /** Touch: drag a finger across the TV to steer (swipes for Snake). */
    pointerDown(uv) {
        if (!this.active || !this.powered || !uv) return;
        const p = this.toCanvas(uv);
        this.swipe = { x: p.x, y: p.y };
        this.pointer = p;
        this.mouseCtl = true;
    }

    pointerMove(uv) {
        if (!this.active || !this.powered || !uv) return;
        const p = this.toCanvas(uv);
        this.pointer = p;
        this.mouseCtl = true;
        const ext = EXT[this.game];
        const swipes = this.game === 'snake' || (ext && ext.swipe);
        if (this.swipe && this.screen === 'play' && swipes && !this.paused) {
            const dx = p.x - this.swipe.x;
            const dy = p.y - this.swipe.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) > 36) {
                const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
                if (ext) ext.swipe(this, this.g, dir);
                else this._snakeTurn(dir);
                this.swipe = { x: p.x, y: p.y };
            }
        }
    }

    pointerUp() {
        this.swipe = null;
    }

    /** Keyboard while the TV is focused; true = the key was used. */
    key(e, down) {
        if (!this.active || !this.powered) return false;
        const k = KEYMAP[e.code] || KEYMAP[e.key];
        if (!k) return false;
        if (k in this.held) this.held[k] = down;
        if (!down) return true;
        if (k in this.held) this.mouseCtl = false;

        if (this.screen === 'menu') {
            if (k === 'left' || k === 'up') this._select(this.sel - 1);
            else if (k === 'right' || k === 'down') this._select(this.sel + 1);
            else if ((k === 'enter' || k === 'action') && !e.repeat) this.start(this.ids()[this.sel]);
            return true;
        }
        if (this.screen === 'over') {
            if (e.repeat) return true;
            if (k === 'left' || k === 'right') {
                this.overSel = (this.overSel + (k === 'left' ? 2 : 1)) % 3;
                this.invalidate();
            } else if (k === 'enter' || k === 'action') {
                [() => this.start(this.game), () => this.toMenu(), () => openLink(GAMES_URL)][this.overSel]();
            } else if (k === 'menu') this.toMenu();
            return true;
        }
        // playing
        if (this.paused) {
            if ((k === 'action' || k === 'enter' || k === 'pause') && !e.repeat) this._resume();
            else if (k === 'menu') this.toMenu();
            return true;
        }
        if (k === 'menu') {
            this._pause();
            return true;
        }
        if (this.game === 'snake' && k in this.held) this._snakeTurn(k);
        const ext = EXT[this.game];
        if (ext) {
            // Console games take Space and Enter themselves when they need them (ownsAction)
            if ((k === 'pause' || (k === 'action' && !ext.ownsAction)) && !e.repeat) this._pause();
            else if (ext.key) ext.key(this, this.g, k, e);
            return true;
        }
        if ((k === 'action' || k === 'enter') && !e.repeat) {
            if (this.game === 'breakout' && this.g.stuck) this._launch();
            else if (k === 'action') this._pause();
        }
        if (k === 'pause' && !e.repeat) this._pause();
        if (this.game === 'breakout' && k === 'up' && this.g.stuck) this._launch();
        return true;
    }

    // ---- flow ----
    start(id) {
        this.game = id;
        this.screen = 'play';
        this.paused = false;
        this.result = null;
        this.overSel = 0;
        if (EXT[id]) this.g = EXT[id].init(this);
        else if (id === 'snake') this._snakeInit();
        else if (id === 'breakout') this._breakoutInit();
        else this._pongInit();
        SFX.select();
        this.invalidate();
    }

    toMenu() {
        this.screen = 'menu';
        this.game = null;
        this.paused = false;
        this.g = null;
        this.invalidate();
    }

    _select(i) {
        const n = this.ids().length;
        this.sel = (i + n) % n;
        SFX.select();
        this.invalidate();
    }

    _pause() {
        if (this.screen !== 'play' || this.paused) return;
        this.paused = true;
        this.invalidate();
    }

    _resume() {
        this.paused = false;
        this.invalidate();
        return true;
    }

    /** A game ended. `label` replaces the default "SCORE n" line on the result screen. */
    _over(won, title, label) {
        const score = this.g.score;
        const record = score > (this.best[this.game] || 0);
        if (record) this.best[this.game] = score;
        this.result = { won, score, record, title, label };
        this.screen = 'over';
        this.overSel = 0;
        finishSound(won);
        this.invalidate();
    }

    tick(dt) {
        if (!this.active || !this.powered) return;
        this.t += dt;
        const playing = this.screen === 'play' && !this.paused;
        this.frameInterval = playing ? 1 / 30 : 0.2;
        if (!playing) return;
        dt = Math.min(dt, 0.05);
        if (EXT[this.game]) EXT[this.game].tick(this, this.g, dt);
        else if (this.game === 'snake') this._snakeTick(dt);
        else if (this.game === 'breakout') this._breakoutTick(dt);
        else if (this.game === 'pong') this._pongTick(dt);
    }

    // ================= SNAKE =================
    _snakeInit() {
        const top = 50;
        const pad = 14;
        const cols = 32;
        const cell = Math.floor(Math.min((this.w - pad * 2) / cols, (this.h - top - pad) / 15));
        const rows = Math.floor((this.h - top - pad) / cell);
        const cy = rows >> 1;
        this.g = {
            cols, rows, cell,
            ox: Math.round((this.w - cols * cell) / 2),
            oy: top + Math.round((this.h - top - pad - rows * cell) / 2),
            body: [{ x: 8, y: cy }, { x: 7, y: cy }, { x: 6, y: cy }],
            dir: { x: 1, y: 0 }, queue: [], food: null, score: 0, acc: 0, step: 0.13, grow: 0,
        };
        this._snakeFood();
    }

    _snakeFood() {
        const g = this.g;
        const occ = new Set(g.body.map((p) => p.y * g.cols + p.x));
        const free = [];
        for (let i = 0; i < g.cols * g.rows; i++) if (!occ.has(i)) free.push(i);
        const i = free.length ? free[(Math.random() * free.length) | 0] : -1;
        g.food = i < 0 ? null : { x: i % g.cols, y: (i / g.cols) | 0 };
    }

    _snakeTurn(name) {
        const d = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } }[name];
        const g = this.g;
        if (!d || !g) return;
        const last = g.queue.length ? g.queue[g.queue.length - 1] : g.dir;
        if ((d.x === -last.x && d.y === -last.y) || (d.x === last.x && d.y === last.y)) return;
        if (g.queue.length < 3) g.queue.push(d);
    }

    _snakeTick(dt) {
        const g = this.g;
        g.acc += dt;
        while (g.acc >= g.step) {
            g.acc -= g.step;
            if (g.queue.length) g.dir = g.queue.shift();
            const head = { x: g.body[0].x + g.dir.x, y: g.body[0].y + g.dir.y };
            const tailMoves = g.grow === 0;
            const last = g.body.length - 1;
            const bites = g.body.some((p, i) => p.x === head.x && p.y === head.y && !(tailMoves && i === last));
            if (head.x < 0 || head.y < 0 || head.x >= g.cols || head.y >= g.rows || bites) {
                SFX.death();
                this._over(false, 'GAME OVER');
                return;
            }
            g.body.unshift(head);
            if (g.food && head.x === g.food.x && head.y === g.food.y) {
                g.score += 10;
                g.grow += 2;
                g.step = Math.max(0.075, g.step - 0.003);
                SFX.eat();
                this._snakeFood();
            }
            if (g.grow > 0) g.grow--;
            else g.body.pop();
            if (!g.food) {
                this._over(true, 'BOARD CLEARED');
                return;
            }
        }
    }

    _snakeRender(ctx, w, h) {
        const g = this.g;
        ctx.fillStyle = LCD_BG;
        ctx.fillRect(0, 0, w, h);
        // faint LCD pixel grid
        ctx.fillStyle = 'rgba(67, 82, 61, 0.06)';
        for (let x = 0; x < g.cols; x++) {
            for (let y = 0; y < g.rows; y++) ctx.fillRect(g.ox + x * g.cell + 2, g.oy + y * g.cell + 2, g.cell - 4, g.cell - 4);
        }
        ctx.strokeStyle = LCD_INK;
        ctx.lineWidth = 3;
        ctx.strokeRect(g.ox - 5, g.oy - 5, g.cols * g.cell + 10, g.rows * g.cell + 10);
        ctx.fillStyle = LCD_INK;
        ctx.font = `700 30px ${MONO}`;
        ctx.textBaseline = 'middle';
        ctx.fillText(String(g.score).padStart(4, '0'), g.ox, 26);
        ctx.textAlign = 'right';
        ctx.font = `600 20px ${MONO}`;
        ctx.fillText(`BEST ${String(Math.max(this.best.snake, g.score)).padStart(4, '0')}`, g.ox + g.cols * g.cell, 26);
        ctx.textAlign = 'left';
        const c = g.cell;
        for (let i = 0; i < g.body.length; i++) {
            const p = g.body[i];
            const x = g.ox + p.x * c;
            const y = g.oy + p.y * c;
            ctx.fillRect(x + 2, y + 2, c - 4, c - 4);
            if (i === 0) {
                ctx.fillStyle = LCD_BG;
                const ex = g.dir.x === 0 ? [0.3, 0.7] : [0.5 + g.dir.x * 0.2, 0.5 + g.dir.x * 0.2];
                const ey = g.dir.y === 0 ? [0.3, 0.7] : [0.5 + g.dir.y * 0.2, 0.5 + g.dir.y * 0.2];
                ctx.fillRect(x + c * ex[0] - 2, y + c * ey[0] - 2, 4, 4);
                ctx.fillRect(x + c * ex[1] - 2, y + c * ey[1] - 2, 4, 4);
                ctx.fillStyle = LCD_INK;
            }
        }
        if (g.food) {
            const x = g.ox + g.food.x * c + c / 2;
            const y = g.oy + g.food.y * c + c / 2;
            const s = c * 0.22;
            ctx.fillRect(x - s, y - 3 * s / 2, 2 * s, s);
            ctx.fillRect(x - 3 * s / 2, y - s / 2, 3 * s, s);
            ctx.fillRect(x - s, y + s / 2, 2 * s, s);
        }
    }

    // ================= BREAKOUT =================
    _breakoutInit() {
        const top = 50;
        this.g = {
            top, left: 16, right: this.w - 16,
            px: this.w / 2, pw: 120, ph: 12, py: this.h - 34,
            bx: 0, by: 0, vx: 0, vy: 0, r: 6, base: 380,
            stuck: true, lives: 3, score: 0, level: 1, hits: 0, bricks: [],
        };
        this._breakoutWall();
    }

    _breakoutWall() {
        const g = this.g;
        const cols = 12;
        const gap = 4;
        const bw = (g.right - g.left - gap * (cols - 1)) / cols;
        const bh = 16;
        const y0 = g.top + 52;
        g.bricks = [];
        BRICK_ROWS.forEach((row, r) => {
            for (let c = 0; c < cols; c++) {
                g.bricks.push({ x: g.left + c * (bw + gap), y: y0 + r * (bh + gap), w: bw, h: bh, row: r, color: row.color, pts: row.pts, alive: true });
            }
        });
        g.stuck = true;
        g.hits = 0;
    }

    _launch() {
        const g = this.g;
        if (!g || !g.stuck) return;
        g.stuck = false;
        const sp = g.base + (g.level - 1) * 40;
        const a = (Math.random() * 0.6 - 0.3);
        g.vx = sp * Math.sin(a);
        g.vy = -sp * Math.cos(a);
        SFX.paddle();
    }

    _breakoutTick(dt) {
        const g = this.g;
        if (this.mouseCtl && this.pointer) g.px += (this.pointer.x - g.px) * Math.min(1, dt * 22);
        else g.px += ((this.held.right ? 1 : 0) - (this.held.left ? 1 : 0)) * 760 * dt;
        g.px = clamp(g.px, g.left + g.pw / 2, g.right - g.pw / 2);
        if (g.stuck) {
            g.bx = g.px;
            g.by = g.py - g.ph / 2 - g.r - 1;
            return;
        }
        const steps = Math.max(1, Math.ceil(Math.hypot(g.vx, g.vy) * dt / 4));
        const sdt = dt / steps;
        for (let s = 0; s < steps; s++) {
            g.bx += g.vx * sdt;
            g.by += g.vy * sdt;
            if (g.bx - g.r < g.left) { g.bx = g.left + g.r; g.vx = Math.abs(g.vx); SFX.wall(); }
            if (g.bx + g.r > g.right) { g.bx = g.right - g.r; g.vx = -Math.abs(g.vx); SFX.wall(); }
            if (g.by - g.r < g.top) { g.by = g.top + g.r; g.vy = Math.abs(g.vy); SFX.wall(); }
            const pTop = g.py - g.ph / 2;
            if (g.vy > 0 && g.by + g.r >= pTop && g.by - g.r <= g.py + g.ph / 2 && Math.abs(g.bx - g.px) <= g.pw / 2 + g.r) {
                const off = clamp((g.bx - g.px) / (g.pw / 2), -1, 1);
                const sp = Math.hypot(g.vx, g.vy);
                g.vx = sp * Math.sin(off * 1.05);
                g.vy = -sp * Math.cos(off * 1.05);
                g.by = pTop - g.r;
                SFX.paddle();
            }
            for (const b of g.bricks) {
                if (!b.alive) continue;
                const nx = clamp(g.bx, b.x, b.x + b.w);
                const ny = clamp(g.by, b.y, b.y + b.h);
                const dx = g.bx - nx;
                const dy = g.by - ny;
                if (dx * dx + dy * dy > g.r * g.r) continue;
                b.alive = false;
                g.score += b.pts;
                g.hits++;
                const ox = Math.min(g.bx + g.r - b.x, b.x + b.w - (g.bx - g.r));
                const oy = Math.min(g.by + g.r - b.y, b.y + b.h - (g.by - g.r));
                if (ox < oy) g.vx = g.bx < b.x + b.w / 2 ? -Math.abs(g.vx) : Math.abs(g.vx);
                else g.vy = g.by < b.y + b.h / 2 ? -Math.abs(g.vy) : Math.abs(g.vy);
                // Speeds up like the original: after 4 and 12 hits, and on reaching the top rows.
                if (g.hits === 4 || g.hits === 12 || (b.row < 4 && !g.fast)) {
                    if (b.row < 4) g.fast = true;
                    g.vx *= 1.1;
                    g.vy *= 1.1;
                }
                SFX.brick(b.row);
                break;
            }
            if (!g.bricks.some((b) => b.alive)) {
                if (g.level >= 2) {
                    this._over(true, 'BOTH WALLS CLEARED');
                    return;
                }
                g.level++;
                g.fast = false;
                SFX.levelUp();
                this._breakoutWall();
                return;
            }
            if (g.by - g.r > this.h) {
                g.lives--;
                if (g.lives <= 0) {
                    this._over(false, 'GAME OVER');
                    return;
                }
                SFX.lifeLost();
                g.stuck = true;
                g.fast = false;
                return;
            }
        }
    }

    _breakoutRender(ctx, w, h) {
        const g = this.g;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#8e8e8e';
        ctx.fillRect(0, g.top - 8, w, 8);
        ctx.fillRect(0, g.top - 8, g.left, h);
        ctx.fillRect(g.right, g.top - 8, w - g.right, h);
        ctx.fillStyle = '#c84848';
        ctx.fillRect(0, g.top - 8, g.left, 40);
        ctx.fillRect(g.right, g.top - 8, w - g.right, 40);
        ctx.fillStyle = '#8e8e8e';
        ctx.font = `700 30px ${MONO}`;
        ctx.textBaseline = 'middle';
        ctx.fillText(String(g.score).padStart(3, '0'), g.left + 10, 24);
        ctx.font = `600 20px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText(`WALL ${g.level}/2   BALLS ${'●'.repeat(Math.max(0, g.lives))}`, w / 2, 24);
        ctx.textAlign = 'right';
        ctx.fillText(`BEST ${String(Math.max(this.best.breakout, g.score)).padStart(3, '0')}`, g.right - 10, 24);
        ctx.textAlign = 'left';
        for (const b of g.bricks) {
            if (!b.alive) continue;
            ctx.fillStyle = b.color;
            ctx.fillRect(b.x, b.y, b.w, b.h);
        }
        ctx.fillStyle = '#4878c8';
        ctx.fillRect(g.px - g.pw / 2, g.py - g.ph / 2, g.pw, g.ph);
        ctx.fillStyle = '#e8e8e8';
        ctx.fillRect(g.bx - g.r, g.by - g.r, g.r * 2, g.r * 2);
        if (g.stuck && this.screen === 'play' && !this.paused && Math.floor(this.t * 2) % 2 === 0) {
            ctx.fillStyle = '#8e8e8e';
            ctx.font = `600 22px ${MONO}`;
            ctx.textAlign = 'center';
            ctx.fillText('SPACE OR CLICK TO LAUNCH', w / 2, g.py - 70);
            ctx.textAlign = 'left';
        }
    }

    // ================= PONG =================
    _pongInit() {
        this.g = {
            top: 8, bottom: this.h - 8, ph: 84, pw: 12, s: 12,
            lx: 40, rx: this.w - 52, ly: this.h / 2, ry: this.h / 2,
            bx: this.w / 2, by: this.h / 2, vx: 0, vy: 0,
            ls: 0, rs: 0, score: 0, serve: 1, dir: -1, aim: 0, speed: 0,
        };
    }

    _pongServe() {
        const g = this.g;
        g.bx = this.w / 2;
        g.by = g.top + 40 + Math.random() * (g.bottom - g.top - 80);
        g.speed = 380;
        const a = (Math.random() * 0.8 - 0.4);
        g.vx = g.dir * g.speed * Math.cos(a);
        g.vy = g.speed * Math.sin(a);
        g.aim = (Math.random() - 0.5) * 50;
    }

    _pongTick(dt) {
        const g = this.g;
        const half = g.ph / 2;
        if (this.mouseCtl && this.pointer) g.ly += (this.pointer.y - g.ly) * Math.min(1, dt * 22);
        else g.ly += ((this.held.down ? 1 : 0) - (this.held.up ? 1 : 0)) * 560 * dt;
        g.ly = clamp(g.ly, g.top + half, g.bottom - half);
        // The TV's paddle: follows the ball with a top speed and a small aiming error.
        const target = g.vx > 0 ? g.by + g.aim : this.h / 2;
        const maxV = 300 + Math.min(120, g.speed - 380);
        g.ry += clamp(target - g.ry, -maxV * dt, maxV * dt);
        g.ry = clamp(g.ry, g.top + half, g.bottom - half);

        if (g.serve > 0) {
            g.serve -= dt;
            if (g.serve <= 0) this._pongServe();
            return;
        }
        const steps = Math.max(1, Math.ceil(Math.hypot(g.vx, g.vy) * dt / 5));
        const sdt = dt / steps;
        const r = g.s / 2;
        for (let i = 0; i < steps; i++) {
            g.bx += g.vx * sdt;
            g.by += g.vy * sdt;
            if (g.by - r < g.top) { g.by = g.top + r; g.vy = Math.abs(g.vy); SFX.pongWall(); }
            if (g.by + r > g.bottom) { g.by = g.bottom - r; g.vy = -Math.abs(g.vy); SFX.pongWall(); }
            if (g.vx < 0 && g.bx - r <= g.lx + g.pw && g.bx + r >= g.lx && Math.abs(g.by - g.ly) <= half + r) this._pongHit(g.ly, 1);
            else if (g.vx > 0 && g.bx + r >= g.rx && g.bx - r <= g.rx + g.pw && Math.abs(g.by - g.ry) <= half + r) this._pongHit(g.ry, -1);
            if (g.bx < -20 || g.bx > this.w + 20) {
                const player = g.bx > this.w;
                if (player) { g.ls++; g.score++; } else g.rs++;
                SFX.point();
                if (g.ls >= 7 || g.rs >= 7) {
                    this._over(g.ls >= 7, g.ls >= 7 ? 'YOU WIN' : 'THE TV WINS');
                    return;
                }
                g.dir = player ? 1 : -1;
                g.serve = 0.9;
                g.vx = 0;
                g.vy = 0;
                return;
            }
        }
    }

    _pongHit(py, dir) {
        const g = this.g;
        const off = clamp((g.by - py) / (g.ph / 2), -1, 1);
        g.speed = Math.min(820, g.speed * 1.06);
        const a = off * 0.95;
        g.vx = dir * g.speed * Math.cos(a);
        g.vy = g.speed * Math.sin(a);
        g.bx = dir > 0 ? g.lx + g.pw + g.s / 2 : g.rx - g.s / 2;
        g.aim = (Math.random() - 0.5) * (40 + g.speed / 8);
        SFX.pongPaddle();
    }

    _digits(n, cx, y, px, color) {
        const { ctx } = this;
        const s = String(n);
        const cw = px * 4;
        let x = cx - (s.length * cw - px) / 2;
        ctx.fillStyle = color;
        for (const ch of s) {
            const bits = DIGITS[+ch];
            for (let i = 0; i < 15; i++) if (bits[i] === '1') ctx.fillRect(x + (i % 3) * px, y + Math.floor(i / 3) * px, px, px);
            x += cw;
        }
    }

    _pongRender(ctx, w, h) {
        const g = this.g;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#f2f2f2';
        ctx.fillRect(0, 0, w, g.top);
        ctx.fillRect(0, g.bottom, w, h - g.bottom);
        for (let y = g.top + 6; y < g.bottom; y += 26) ctx.fillRect(w / 2 - 3, y, 6, 14);
        this._digits(g.ls, w / 2 - 110, 28, 12, '#f2f2f2');
        this._digits(g.rs, w / 2 + 110, 28, 12, '#f2f2f2');
        ctx.fillRect(g.lx, g.ly - g.ph / 2, g.pw, g.ph);
        ctx.fillRect(g.rx, g.ry - g.ph / 2, g.pw, g.ph);
        if (g.serve <= 0) ctx.fillRect(g.bx - g.s / 2, g.by - g.s / 2, g.s, g.s);
        ctx.fillStyle = 'rgba(242, 242, 242, 0.45)';
        ctx.font = `600 16px ${MONO}`;
        ctx.textBaseline = 'middle';
        ctx.fillText('YOU', g.lx, g.bottom - 18);
        ctx.textAlign = 'right';
        ctx.fillText('TV', g.rx + g.pw, g.bottom - 18);
        ctx.textAlign = 'left';
    }

    // ================= SCREENS =================
    render(ctx, w, h) {
        if (!this.powered) {
            this._offRender(ctx, w, h);
            return;
        }
        if (this.screen === 'menu') this._menuRender(ctx, w, h);
        else {
            if (EXT[this.game]) EXT[this.game].render(this, ctx, w, h, this.g);
            else if (this.game === 'snake') this._snakeRender(ctx, w, h);
            else if (this.game === 'breakout') this._breakoutRender(ctx, w, h);
            else this._pongRender(ctx, w, h);
            if (this.screen === 'over') this._overRender(ctx, w, h);
            else if (this.paused && this.active) this._pausedRender(ctx, w, h);
        }
        if (!this.active) this._standbyRender(ctx, w, h);
        else if (this.screen !== 'play' || this.paused) this._powerButton(ctx, w);
    }

    /** Dark glass with a tiny red standby light. */
    _offRender(ctx, w, h) {
        ctx.fillStyle = '#020203';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(255, 60, 60, 0.85)';
        ctx.beginPath();
        ctx.arc(w - 34, h - 30, 4, 0, Math.PI * 2);
        ctx.fill();
    }

    /** Top-right power key (menu, pause and game-over screens). */
    _powerButton(ctx, w) {
        const bw = 46;
        const bh = 38;
        const x = w - bw - 18;
        const y = 16;
        const hov = this.isHover('tv-power');
        this.roundRect(x, y, bw, bh, 10);
        ctx.fillStyle = hov ? 'rgba(248, 113, 113, 0.32)' : 'rgba(0, 0, 0, 0.5)';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = hov ? '#f87171' : 'rgba(255, 255, 255, 0.4)';
        ctx.stroke();
        this.glyph('\uf011', x + bw / 2, y + bh / 2 + 1, 19, hov ? '#fca5a5' : 'rgba(255, 255, 255, 0.85)');
        this.region(x, y, bw, bh, () => this.setPower(false), { id: 'tv-power' });
    }

    _theme() {
        if (EXT[this.game]) return EXT[this.game].theme;
        if (this.game === 'snake') return { panel: 'rgba(199, 240, 216, 0.94)', ink: LCD_INK, accent: LCD_INK, font: MONO, btnInk: LCD_BG };
        if (this.game === 'breakout') return { panel: 'rgba(0, 0, 0, 0.86)', ink: '#e8e8e8', accent: '#c84848', font: MONO, btnInk: '#fff' };
        return { panel: 'rgba(0, 0, 0, 0.88)', ink: '#f2f2f2', accent: '#f2f2f2', font: MONO, btnInk: '#000' };
    }

    _button(x, y, bw, bh, label, onClick, id, selected, th) {
        const { ctx } = this;
        const on = selected || this.isHover(id);
        this.roundRect(x, y, bw, bh, 6);
        if (on) {
            ctx.fillStyle = th.accent;
            ctx.fill();
        }
        ctx.lineWidth = 2;
        ctx.strokeStyle = th.accent;
        ctx.stroke();
        ctx.fillStyle = on ? th.btnInk : th.ink;
        ctx.font = `700 20px ${th.font}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, x + bw / 2, y + bh / 2 + 1);
        ctx.textAlign = 'left';
        this.region(x, y, bw, bh, onClick, { id });
    }

    _pausedRender(ctx, w, h) {
        const th = this._theme();
        ctx.fillStyle = th.panel;
        ctx.fillRect(0, 0, w, h);
        this.region(0, 0, w, h, () => this._resume(), { id: 'resume-bg', cursor: false });
        ctx.fillStyle = th.ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 52px ${th.font}`;
        ctx.fillText('PAUSED', w / 2, h / 2 - 70);
        ctx.font = `500 20px ${th.font}`;
        ctx.fillText('SPACE, P OR CLICK TO CONTINUE', w / 2, h / 2 - 20);
        ctx.textAlign = 'left';
        this._button(w / 2 - 170, h / 2 + 30, 160, 46, 'RESUME', () => this._resume(), 'p-resume', false, th);
        this._button(w / 2 + 10, h / 2 + 30, 160, 46, 'MENU', () => this.toMenu(), 'p-menu', false, th);
    }

    _overRender(ctx, w, h) {
        const th = this._theme();
        const r = this.result || { score: 0 };
        ctx.fillStyle = th.panel;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = th.ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 50px ${th.font}`;
        ctx.fillText(r.title || 'GAME OVER', w / 2, h / 2 - 120);
        ctx.font = `600 26px ${th.font}`;
        const scoreLabel = r.label || (this.game === 'pong' ? `${this.g.ls} – ${this.g.rs}` : `SCORE ${r.score}`);
        ctx.fillText(scoreLabel, w / 2, h / 2 - 62);
        ctx.font = `500 19px ${th.font}`;
        ctx.fillText(r.record && r.score > 0 ? 'NEW BEST THIS VISIT!' : `BEST THIS VISIT ${this.best[this.game] || 0}`, w / 2, h / 2 - 26);
        ctx.textAlign = 'left';
        const bw = 190;
        const gap = 16;
        const x0 = w / 2 - (bw * 3 + gap * 2) / 2;
        const y = h / 2 + 20;
        this._button(x0, y, bw, 48, 'PLAY AGAIN', () => this.start(this.game), 'o-again', this.overSel === 0, th);
        this._button(x0 + bw + gap, y, bw, 48, 'MENU', () => this.toMenu(), 'o-menu', this.overSel === 1, th);
        this._button(x0 + (bw + gap) * 2, y, bw, 48, 'MORE GAMES ↗', () => openLink(GAMES_URL), 'o-more', this.overSel === 2, th);
        ctx.fillStyle = th.ink;
        ctx.globalAlpha = 0.7;
        ctx.font = `500 16px ${th.font}`;
        ctx.textAlign = 'center';
        ctx.fillText('Ranked versions with leaderboards are on the Games page.', w / 2, y + 90);
        ctx.textAlign = 'left';
        ctx.globalAlpha = 1;
    }

    _menuRender(ctx, w, h) {
        const src = SOURCES[this.source];
        const look = LOOK[this.source] || LOOK.tv;
        const bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#0b0820');
        bg.addColorStop(1, '#05030d');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        // retro sun-set grid
        ctx.strokeStyle = `rgba(${look.rgb}, 0.16)`;
        ctx.lineWidth = 1;
        const horizon = h * 0.62;
        for (let i = 0; i < 9; i++) {
            const y = horizon + Math.pow(i / 8, 2) * (h - horizon);
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }
        for (let i = -10; i <= 10; i++) {
            ctx.beginPath(); ctx.moveTo(w / 2 + i * 18, horizon); ctx.lineTo(w / 2 + i * 140, h); ctx.stroke();
        }

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `900 44px ${DISPLAY}`;
        ctx.shadowColor = look.glow;
        ctx.shadowBlur = 18;
        ctx.fillStyle = look.title;
        ctx.fillText(src.title, w / 2, 52);
        ctx.shadowBlur = 0;
        ctx.font = `500 17px ${FONT}`;
        ctx.fillStyle = 'rgba(230, 220, 255, 0.75)';
        ctx.fillText(src.tagline, w / 2, 92);
        ctx.textAlign = 'left';

        const pad = 40;
        const gap = 24;
        const cw = (w - pad * 2 - gap * 2) / 3;
        const ch = 300;
        const y = 120;
        this.ids().forEach((gid, i) => {
            const game = gameInfo(gid);
            const x = pad + i * (cw + gap);
            const id = `card-${gid}`;
            const on = this.sel === i;
            this.roundRect(x, y, cw, ch, 12);
            ctx.fillStyle = on ? 'rgba(40, 24, 70, 0.95)' : 'rgba(22, 14, 40, 0.9)';
            ctx.fill();
            ctx.lineWidth = on ? 3 : 1.5;
            ctx.strokeStyle = on ? look.glow : 'rgba(180, 150, 255, 0.35)';
            ctx.stroke();
            this._preview(gid, x + 14, y + 14, cw - 28, 150);
            ctx.fillStyle = '#fff';
            ctx.font = `800 26px ${DISPLAY}`;
            ctx.fillText(game.title, x + 16, y + 196);
            ctx.font = `500 17px ${FONT}`;
            ctx.fillStyle = 'rgba(235, 228, 255, 0.85)';
            ctx.fillText(this.fit(game.blurb, cw - 32), x + 16, y + 226);
            ctx.fillStyle = 'rgba(200, 190, 240, 0.6)';
            ctx.font = `500 15px ${FONT}`;
            ctx.fillText(this.fit(game.keys, cw - 32), x + 16, y + 252);
            ctx.fillStyle = on ? look.hi : 'rgba(200, 190, 240, 0.55)';
            ctx.font = `600 15px ${MONO}`;
            ctx.fillText(this.best[gid] ? `BEST ${this.best[gid]}` : (on ? 'ENTER / CLICK TO PLAY' : ''), x + 16, y + 280);
            this.region(x, y, cw, ch, () => this.start(gid), { id });
        });

        const bw = 360;
        const bx = w / 2 - bw / 2;
        const by = y + ch + 22;
        const hov = this.isHover('more');
        this.roundRect(bx, by, bw, 42, 21);
        ctx.fillStyle = hov ? `rgba(${look.rgb}, 0.25)` : 'rgba(255, 255, 255, 0.05)';
        ctx.fill();
        ctx.strokeStyle = hov ? look.glow : 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = `600 18px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('18 more games with leaderboards  ↗', w / 2, by + 22);
        ctx.textAlign = 'left';
        this.region(bx, by, bw, 42, () => openLink(GAMES_URL), { id: 'more' });
    }

    _preview(id, x, y, w, h) {
        const { ctx } = this;
        ctx.save();
        this.roundRect(x, y, w, h, 8);
        ctx.clip();
        if (EXT[id]) {
            EXT[id].preview(this, ctx, x, y, w, h);
        } else if (id === 'snake') {
            ctx.fillStyle = LCD_BG;
            ctx.fillRect(x, y, w, h);
            ctx.fillStyle = LCD_INK;
            const c = 14;
            const path = [[2, 7], [3, 7], [4, 7], [5, 7], [6, 7], [6, 6], [6, 5], [6, 4], [7, 4], [8, 4], [9, 4], [10, 4], [11, 4]];
            for (const [cx, cy] of path) ctx.fillRect(x + 10 + cx * c + 1, y + 6 + cy * c + 1, c - 2, c - 2);
            ctx.fillRect(x + 10 + 15 * c + 4, y + 6 + 4 * c + 4, c - 8, c - 8);
        } else if (id === 'breakout') {
            ctx.fillStyle = '#000';
            ctx.fillRect(x, y, w, h);
            const bw = (w - 20 - 5 * 3) / 6;
            BRICK_ROWS.forEach((row, r) => {
                ctx.fillStyle = row.color;
                for (let c = 0; c < 6; c++) if (!(r > 5 && (c === 2 || c === 3))) ctx.fillRect(x + 10 + c * (bw + 3), y + 12 + r * 10, bw, 7);
            });
            ctx.fillStyle = '#4878c8';
            ctx.fillRect(x + w / 2 - 30, y + h - 18, 60, 7);
            ctx.fillStyle = '#e8e8e8';
            ctx.fillRect(x + w / 2 + 14, y + h - 46, 7, 7);
        } else {
            ctx.fillStyle = '#000';
            ctx.fillRect(x, y, w, h);
            ctx.fillStyle = '#f2f2f2';
            for (let yy = y + 6; yy < y + h; yy += 16) ctx.fillRect(x + w / 2 - 2, yy, 4, 9);
            ctx.fillRect(x + 16, y + h / 2 - 30, 7, 40);
            ctx.fillRect(x + w - 23, y + h / 2 - 6, 7, 40);
            ctx.fillRect(x + w * 0.66, y + h * 0.35, 8, 8);
        }
        ctx.restore();
    }

    _standbyRender(ctx, w, h) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
        ctx.fillRect(0, 0, w, h);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.font = `700 34px ${FONT}`;
        ctx.fillText(this.screen === 'play' ? 'Paused — click the TV to continue' : 'Click the TV to play', w / 2, h / 2);
        ctx.textAlign = 'left';
    }
}
