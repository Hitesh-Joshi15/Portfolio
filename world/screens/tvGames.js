// ===================================
// WORLD — TV CONSOLE GAMES
// The wall TV runs one set of games by default (Snake, Breakout, Pong, in
// TvArcade.js); each of the three consoles on the TV unit runs its own set:
//   PlayStation 5   Sky Hop · Invaders · Meteors   (action)
//   Xbox            2048 · Memory · Tic-Tac-Toe    (puzzles)
//   Xbox Series X   Blocks · Whack · Echo          (skill)
// A game is a plain object: init(tv) returns its state (with a `score`), and
// tick / render / key / click / swipe are called by TvArcade while it plays.
// A game ends by calling tv._over(won, title, label). Scores are just for fun.
// ===================================

import { MONO } from './CanvasScreen.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[(Math.random() * list.length) | 0];

function shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
}

function text(ctx, s, x, y, size, color, { font = MONO, weight = 700, align = 'left' } = {}) {
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
    ctx.textAlign = 'left';
}

function disc(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
}

/** Score on the left, best of this visit on the right. */
function hud(tv, ctx, w, id, score, color) {
    text(ctx, String(score).padStart(4, '0'), 24, 28, 28, color);
    text(ctx, `BEST ${String(Math.max(tv.best[id] || 0, score)).padStart(4, '0')}`, w - 24, 28, 18, color, { weight: 600, align: 'right' });
}

// ================= SKY HOP (PlayStation) =================
const SKY = { grav: 1500, flap: -430, speed: 200, gap: 178, pipeW: 74, spacing: 310, r: 15 };

function skyFlap(tv, g) {
    g.started = true;
    g.vy = SKY.flap;
    tv.blip(520, 0.07, 0.18, 'square', 780);
}

const skyhop = {
    id: 'skyhop',
    title: 'SKY HOP',
    blurb: 'Flap through the gaps.',
    keys: 'Space / ↑ / click to flap',
    ownsAction: true,
    theme: { panel: 'rgba(12, 42, 74, 0.9)', ink: '#ffffff', accent: '#ffd23f', font: MONO, btnInk: '#10243b' },
    init(tv) {
        return { y: tv.h * 0.45, vy: 0, t: 0, started: false, pipes: [], score: 0, ground: 0 };
    },
    key(tv, g, k, e) {
        if ((k === 'action' || k === 'up' || k === 'enter') && !e.repeat) skyFlap(tv, g);
    },
    click(tv, g) {
        skyFlap(tv, g);
    },
    tick(tv, g, dt) {
        g.t += dt;
        const floor = tv.h - 34;
        if (!g.started) {
            g.y = tv.h * 0.45 + Math.sin(g.t * 4) * 8;
            g.ground = (g.ground + SKY.speed * dt * 0.5) % 40;
            return;
        }
        g.ground = (g.ground + SKY.speed * dt) % 40;
        g.vy += SKY.grav * dt;
        g.y += g.vy * dt;
        const bx = tv.w * 0.25;
        for (const p of g.pipes) {
            p.x -= SKY.speed * dt;
            if (!p.passed && p.x + SKY.pipeW < bx - SKY.r) {
                p.passed = true;
                g.score += 1;
                tv.blip(880, 0.07, 0.2);
            }
        }
        if (g.pipes.length && g.pipes[0].x < -SKY.pipeW - 10) g.pipes.shift();
        const last = g.pipes[g.pipes.length - 1];
        if (!last || last.x < tv.w - SKY.spacing) g.pipes.push({ x: tv.w + 30, top: rand(70, floor - SKY.gap - 70), passed: false });
        let dead = g.y + SKY.r > floor || g.y - SKY.r < 0;
        for (const p of g.pipes) {
            if (bx + SKY.r > p.x && bx - SKY.r < p.x + SKY.pipeW && (g.y - SKY.r < p.top || g.y + SKY.r > p.top + SKY.gap)) dead = true;
        }
        if (dead) {
            tv.blip(660, 0.45, 0.24, 'square', 110);
            tv._over(false, 'CRASHED');
        }
    },
    render(tv, ctx, w, h, g) {
        const floor = h - 34;
        const sky = ctx.createLinearGradient(0, 0, 0, floor);
        sky.addColorStop(0, '#5ab7f2');
        sky.addColorStop(1, '#bfe8ff');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 4; i++) {
            const span = w + 200;
            const cx = ((((i * 260 - g.t * 22) % span) + span) % span) - 100;
            const cy = 90 + (i % 2) * 60 + i * 20;
            disc(ctx, cx, cy, 26, 'rgba(255,255,255,0.75)');
            disc(ctx, cx + 30, cy + 6, 20, 'rgba(255,255,255,0.75)');
            disc(ctx, cx - 30, cy + 8, 18, 'rgba(255,255,255,0.75)');
        }
        for (const p of g.pipes) {
            const bottom = floor - p.top - SKY.gap;
            ctx.fillStyle = '#3fae49';
            ctx.fillRect(p.x, 0, SKY.pipeW, p.top);
            ctx.fillRect(p.x, p.top + SKY.gap, SKY.pipeW, bottom);
            ctx.fillStyle = '#2d8a37';
            ctx.fillRect(p.x - 5, p.top - 26, SKY.pipeW + 10, 26);
            ctx.fillRect(p.x - 5, p.top + SKY.gap, SKY.pipeW + 10, 26);
            ctx.fillStyle = 'rgba(255,255,255,0.22)';
            ctx.fillRect(p.x + 8, 0, 8, p.top - 26);
            ctx.fillRect(p.x + 8, p.top + SKY.gap + 26, 8, bottom - 26);
        }
        ctx.fillStyle = '#d9c27a';
        ctx.fillRect(0, floor, w, 34);
        ctx.fillStyle = '#c4aa5c';
        for (let x = -g.ground; x < w; x += 40) ctx.fillRect(x, floor, 20, 34);
        ctx.fillStyle = '#7fbf4a';
        ctx.fillRect(0, floor, w, 6);

        ctx.save();
        ctx.translate(w * 0.25, g.y);
        ctx.rotate(clamp(g.vy / 700, -0.5, 1));
        disc(ctx, 0, 0, SKY.r, '#ffd23f');
        disc(ctx, -4, 4, 7, '#f4b41a');
        disc(ctx, 6, -5, 5, '#fff');
        disc(ctx, 7.5, -5, 2.2, '#222');
        ctx.fillStyle = '#ff7a3d';
        ctx.beginPath();
        ctx.moveTo(11, -1);
        ctx.lineTo(24, 3);
        ctx.lineTo(11, 7);
        ctx.fill();
        ctx.restore();

        ctx.shadowColor = 'rgba(0,0,0,0.35)';
        ctx.shadowBlur = 6;
        text(ctx, String(g.score), w / 2, 76, 64, '#fff', { align: 'center' });
        ctx.shadowBlur = 0;
        text(ctx, `BEST ${Math.max(tv.best.skyhop || 0, g.score)}`, w - 24, 28, 18, '#10243b', { weight: 600, align: 'right' });
        if (!g.started) text(ctx, 'PRESS SPACE OR CLICK', w / 2, h * 0.72, 26, '#10243b', { align: 'center' });
    },
    preview(tv, ctx, x, y, w, h) {
        const sky = ctx.createLinearGradient(0, y, 0, y + h);
        sky.addColorStop(0, '#5ab7f2');
        sky.addColorStop(1, '#bfe8ff');
        ctx.fillStyle = sky;
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#3fae49';
        ctx.fillRect(x + w * 0.62, y, 40, h * 0.3);
        ctx.fillRect(x + w * 0.62, y + h * 0.66, 40, h * 0.34);
        ctx.fillStyle = '#2d8a37';
        ctx.fillRect(x + w * 0.62 - 4, y + h * 0.3 - 14, 48, 14);
        ctx.fillRect(x + w * 0.62 - 4, y + h * 0.66, 48, 14);
        disc(ctx, x + w * 0.3, y + h * 0.5, 13, '#ffd23f');
        disc(ctx, x + w * 0.3 + 5, y + h * 0.5 - 4, 3, '#222');
    },
};

// ================= INVADERS (PlayStation) =================
const ALIEN = [
    ['00100100', '00011000', '01111110', '11011011', '11111111', '10100101'],
    ['00100100', '10011001', '11111111', '11011011', '01111110', '01000010'],
];
const ALIEN_COLOR = ['#ff5a7a', '#ffb347', '#ffb347', '#5be37d', '#5be37d'];
const ALIEN_PTS = [30, 20, 20, 10, 10];
const AW = 24;
const AH = 18;

function sprite(ctx, rows, x, y, px, color) {
    ctx.fillStyle = color;
    rows.forEach((row, r) => {
        for (let c = 0; c < row.length; c++) if (row[c] === '1') ctx.fillRect(x + c * px, y + r * px, px, px);
    });
}

function invaderWave(tv, g) {
    const x0 = (tv.w - 8 * 46 - AW) / 2;
    g.aliens = [];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 9; c++) g.aliens.push({ x: x0 + c * 46, y: 84 + r * 34, r, c });
    g.dir = 1;
    g.stepT = 0;
    g.frame = 0;
    g.bullets = [];
    g.shots = [];
}

function invaderFire(tv, g) {
    if (g.cd > 0 || g.bullets.length >= 2) return;
    g.cd = 0.28;
    g.bullets.push({ x: g.x, y: tv.h - 64 });
    tv.blip(740, 0.06, 0.16, 'square', 420);
}

const invaders = {
    id: 'invaders',
    title: 'INVADERS',
    blurb: 'Hold the line, three lives.',
    keys: 'Mouse or ← → · Space fires',
    ownsAction: true,
    theme: { panel: 'rgba(4, 3, 12, 0.9)', ink: '#e8ffe8', accent: '#5be37d', font: MONO, btnInk: '#04030c' },
    init(tv) {
        const g = { x: tv.w / 2, cd: 0, lives: 3, level: 1, score: 0, hit: 0, enemyT: 1.2 };
        invaderWave(tv, g);
        return g;
    },
    key(tv, g, k) {
        if (k === 'action' || k === 'enter') invaderFire(tv, g);
    },
    click(tv, g) {
        invaderFire(tv, g);
    },
    tick(tv, g, dt) {
        if (tv.mouseCtl && tv.pointer) g.x += clamp(tv.pointer.x - g.x, -700 * dt, 700 * dt);
        else g.x += ((tv.held.right ? 1 : 0) - (tv.held.left ? 1 : 0)) * 360 * dt;
        g.x = clamp(g.x, 30, tv.w - 30);
        g.cd -= dt;
        g.hit = Math.max(0, g.hit - dt);
        for (const b of g.bullets) b.y -= 560 * dt;
        g.bullets = g.bullets.filter((b) => b.y > -10);
        for (const s of g.shots) s.y += (230 + g.level * 18) * dt;
        g.shots = g.shots.filter((s) => s.y < tv.h + 10);

        g.stepT += dt;
        const interval = Math.max(0.05, (0.08 + (0.6 * g.aliens.length) / 45) / (1 + (g.level - 1) * 0.2));
        if (g.stepT >= interval) {
            g.stepT = 0;
            g.frame ^= 1;
            const edge = g.aliens.some((a) => (g.dir > 0 && a.x + AW + 10 > tv.w - 16) || (g.dir < 0 && a.x - 10 < 16));
            if (edge) {
                g.dir = -g.dir;
                for (const a of g.aliens) a.y += 18;
            } else for (const a of g.aliens) a.x += 10 * g.dir;
        }

        for (const b of g.bullets) {
            for (const a of g.aliens) {
                if (!a.dead && b.x > a.x && b.x < a.x + AW && b.y > a.y && b.y < a.y + AH) {
                    a.dead = true;
                    b.y = -99;
                    g.score += ALIEN_PTS[a.r];
                    tv.blip(300 + a.r * 70, 0.08, 0.2, 'square', 120);
                    break;
                }
            }
        }
        g.aliens = g.aliens.filter((a) => !a.dead);

        g.enemyT -= dt;
        if (g.enemyT <= 0 && g.aliens.length) {
            g.enemyT = rand(0.5, 1.1) / (1 + (g.level - 1) * 0.15);
            const lowest = new Map();
            for (const a of g.aliens) if (!lowest.has(a.c) || a.y > lowest.get(a.c).y) lowest.set(a.c, a);
            const s = pick([...lowest.values()]);
            g.shots.push({ x: s.x + AW / 2, y: s.y + AH });
        }

        const sy = tv.h - 46;
        if (g.hit <= 0 && g.shots.some((s) => s.y > sy - 10 && s.y < sy + 14 && Math.abs(s.x - g.x) < 22)) {
            g.lives -= 1;
            g.hit = 1.5;
            g.shots = [];
            tv.blip(520, 0.35, 0.24, 'square', 90);
            if (g.lives <= 0) {
                tv._over(false, 'INVADED');
                return;
            }
        }
        if (g.aliens.some((a) => a.y + AH >= sy - 14)) {
            tv._over(false, 'INVADED');
            return;
        }
        if (!g.aliens.length) {
            g.level += 1;
            g.score += 100;
            tv.blip(784, 0.2, 0.2);
            invaderWave(tv, g);
        }
    },
    render(tv, ctx, w, h, g) {
        ctx.fillStyle = '#04030c';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        for (let i = 0; i < 70; i++) ctx.fillRect((i * 137) % w, (i * 71) % h, 2, 2);
        for (const a of g.aliens) sprite(ctx, ALIEN[g.frame], a.x, a.y, 3, ALIEN_COLOR[a.r]);
        ctx.fillStyle = '#ffe9a8';
        for (const b of g.bullets) ctx.fillRect(b.x - 1.5, b.y, 3, 14);
        ctx.fillStyle = '#ff7a7a';
        for (const s of g.shots) ctx.fillRect(s.x - 2, s.y, 4, 14);
        const sy = h - 46;
        if (!(g.hit > 0 && Math.floor(g.hit * 10) % 2)) {
            ctx.fillStyle = '#5be37d';
            ctx.beginPath();
            ctx.moveTo(g.x, sy - 16);
            ctx.lineTo(g.x + 22, sy + 12);
            ctx.lineTo(g.x - 22, sy + 12);
            ctx.closePath();
            ctx.fill();
            ctx.fillRect(g.x - 3, sy - 22, 6, 10);
        }
        ctx.fillStyle = 'rgba(91,227,125,0.5)';
        ctx.fillRect(0, sy + 24, w, 2);
        hud(tv, ctx, w, 'invaders', g.score, '#5be37d');
        text(ctx, `LEVEL ${g.level}`, w / 2, 28, 18, '#5be37d', { weight: 600, align: 'center' });
        for (let i = 0; i < g.lives; i++) {
            ctx.fillStyle = '#5be37d';
            ctx.beginPath();
            ctx.moveTo(24 + i * 30, h - 22);
            ctx.lineTo(36 + i * 30, h - 6);
            ctx.lineTo(12 + i * 30, h - 6);
            ctx.closePath();
            ctx.fill();
        }
    },
    preview(tv, ctx, x, y, w, h) {
        ctx.fillStyle = '#04030c';
        ctx.fillRect(x, y, w, h);
        for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) sprite(ctx, ALIEN[(r + c) & 1], x + w / 2 - 105 + c * 44, y + 14 + r * 30, 3, ALIEN_COLOR[r * 2 > 4 ? 4 : r * 2]);
        ctx.fillStyle = '#5be37d';
        ctx.beginPath();
        ctx.moveTo(x + w / 2, y + h - 30);
        ctx.lineTo(x + w / 2 + 16, y + h - 10);
        ctx.lineTo(x + w / 2 - 16, y + h - 10);
        ctx.fill();
        ctx.fillStyle = '#ffe9a8';
        ctx.fillRect(x + w / 2 - 1, y + h - 64, 3, 14);
    },
};

// ================= METEORS (PlayStation) =================
const meteors = {
    id: 'meteors',
    title: 'METEORS',
    blurb: 'Dodge the falling rocks.',
    keys: 'Mouse or arrows / WASD',
    theme: { panel: 'rgba(16, 8, 40, 0.9)', ink: '#ece6ff', accent: '#a78bfa', font: MONO, btnInk: '#10082a' },
    init(tv) {
        return {
            x: tv.w / 2, y: tv.h - 90, rocks: [], t: 0, spawn: 0.6, score: 0,
            stars: Array.from({ length: 70 }, () => ({ x: rand(0, tv.w), y: rand(0, tv.h), s: rand(0.6, 2.2) })),
        };
    },
    tick(tv, g, dt) {
        g.t += dt;
        g.score = Math.floor(g.t * 10);
        if (tv.mouseCtl && tv.pointer) {
            g.x += clamp(tv.pointer.x - g.x, -520 * dt, 520 * dt);
            g.y += clamp(tv.pointer.y - g.y, -520 * dt, 520 * dt);
        } else {
            g.x += ((tv.held.right ? 1 : 0) - (tv.held.left ? 1 : 0)) * 340 * dt;
            g.y += ((tv.held.down ? 1 : 0) - (tv.held.up ? 1 : 0)) * 340 * dt;
        }
        g.x = clamp(g.x, 20, tv.w - 20);
        g.y = clamp(g.y, 80, tv.h - 24);
        for (const s of g.stars) {
            s.y += s.s * 40 * dt;
            if (s.y > tv.h) {
                s.y = 0;
                s.x = rand(0, tv.w);
            }
        }
        g.spawn -= dt;
        if (g.spawn <= 0) {
            g.spawn = Math.max(0.16, 0.55 - g.t * 0.006);
            const r = rand(14, 34);
            g.rocks.push({
                x: rand(0, tv.w), y: -r, r, vx: rand(-50, 50), vy: rand(150, 240) + Math.min(g.t * 3, 180),
                a: rand(0, TAU), spin: rand(-2, 2), pts: Array.from({ length: 9 }, () => rand(0.78, 1.08)),
            });
        }
        for (const k of g.rocks) {
            k.x += k.vx * dt;
            k.y += k.vy * dt;
            k.a += k.spin * dt;
        }
        g.rocks = g.rocks.filter((k) => k.y < tv.h + 60);
        if (g.rocks.some((k) => Math.hypot(k.x - g.x, k.y - g.y) < k.r * 0.85 + 11)) {
            tv.blip(420, 0.5, 0.26, 'sawtooth', 70);
            tv._over(false, 'HIT', `SURVIVED ${g.t.toFixed(1)} S`);
        }
    },
    render(tv, ctx, w, h, g) {
        const bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#0a0620');
        bg.addColorStop(1, '#1d0f3f');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        for (const s of g.stars) ctx.fillRect(s.x, s.y, s.s, s.s);
        for (const k of g.rocks) {
            ctx.save();
            ctx.translate(k.x, k.y);
            ctx.rotate(k.a);
            ctx.beginPath();
            k.pts.forEach((f, i) => {
                const a = (i / k.pts.length) * TAU;
                ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * k.r * f, Math.sin(a) * k.r * f);
            });
            ctx.closePath();
            ctx.fillStyle = '#8b7f9c';
            ctx.fill();
            ctx.strokeStyle = '#c9bfdc';
            ctx.lineWidth = 2;
            ctx.stroke();
            disc(ctx, -k.r * 0.25, -k.r * 0.2, k.r * 0.18, 'rgba(0,0,0,0.25)');
            ctx.restore();
        }
        ctx.fillStyle = `rgba(255, ${140 + ((g.t * 30) % 2) * 60}, 60, 0.9)`;
        ctx.beginPath();
        ctx.moveTo(g.x - 6, g.y + 12);
        ctx.lineTo(g.x, g.y + 26 + Math.sin(g.t * 40) * 4);
        ctx.lineTo(g.x + 6, g.y + 12);
        ctx.fill();
        ctx.fillStyle = '#a78bfa';
        ctx.beginPath();
        ctx.moveTo(g.x, g.y - 16);
        ctx.lineTo(g.x + 13, g.y + 14);
        ctx.lineTo(g.x, g.y + 8);
        ctx.lineTo(g.x - 13, g.y + 14);
        ctx.closePath();
        ctx.fill();
        hud(tv, ctx, w, 'meteors', g.score, '#c4b5fd');
    },
    preview(tv, ctx, x, y, w, h) {
        const bg = ctx.createLinearGradient(0, y, 0, y + h);
        bg.addColorStop(0, '#0a0620');
        bg.addColorStop(1, '#1d0f3f');
        ctx.fillStyle = bg;
        ctx.fillRect(x, y, w, h);
        [[0.2, 0.25, 16], [0.55, 0.4, 24], [0.8, 0.2, 13], [0.38, 0.65, 11]].forEach(([fx, fy, r]) => {
            disc(ctx, x + w * fx, y + h * fy, r, '#8b7f9c');
            disc(ctx, x + w * fx - r * 0.25, y + h * fy - r * 0.2, r * 0.18, 'rgba(0,0,0,0.25)');
        });
        ctx.fillStyle = '#a78bfa';
        ctx.beginPath();
        ctx.moveTo(x + w / 2, y + h - 40);
        ctx.lineTo(x + w / 2 + 13, y + h - 10);
        ctx.lineTo(x + w / 2, y + h - 16);
        ctx.lineTo(x + w / 2 - 13, y + h - 10);
        ctx.fill();
    },
};

// ================= 2048 (Xbox) =================
const TILE = {
    0: ['#cdc1b4', '#776e65'], 2: ['#eee4da', '#776e65'], 4: ['#ede0c8', '#776e65'], 8: ['#f2b179', '#fff'],
    16: ['#f59563', '#fff'], 32: ['#f67c5f', '#fff'], 64: ['#f65e3b', '#fff'], 128: ['#edcf72', '#fff'],
    256: ['#edcc61', '#fff'], 512: ['#edc850', '#fff'], 1024: ['#edc53f', '#fff'], 2048: ['#edc22e', '#fff'],
};
const LINE = {
    left: (i) => [0, 1, 2, 3].map((c) => i * 4 + c),
    right: (i) => [3, 2, 1, 0].map((c) => i * 4 + c),
    up: (i) => [0, 1, 2, 3].map((r) => r * 4 + i),
    down: (i) => [3, 2, 1, 0].map((r) => r * 4 + i),
};

function addTile(g) {
    const free = [];
    g.cells.forEach((v, i) => { if (!v) free.push(i); });
    if (free.length) g.cells[pick(free)] = Math.random() < 0.9 ? 2 : 4;
}

function slide(g, dir) {
    let moved = false;
    for (let i = 0; i < 4; i++) {
        const idx = LINE[dir](i);
        const vals = idx.map((j) => g.cells[j]).filter(Boolean);
        const out = [];
        for (let k = 0; k < vals.length; k++) {
            if (vals[k] === vals[k + 1]) {
                out.push(vals[k] * 2);
                g.score += vals[k] * 2;
                k++;
            } else out.push(vals[k]);
        }
        while (out.length < 4) out.push(0);
        idx.forEach((j, n) => {
            if (g.cells[j] !== out[n]) moved = true;
            g.cells[j] = out[n];
        });
    }
    return moved;
}

function canMove(g) {
    if (g.cells.includes(0)) return true;
    for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
            const v = g.cells[r * 4 + c];
            if ((c < 3 && v === g.cells[r * 4 + c + 1]) || (r < 3 && v === g.cells[(r + 1) * 4 + c])) return true;
        }
    }
    return false;
}

function step2048(tv, g, dir) {
    if (!slide(g, dir)) return;
    addTile(g);
    tv.blip(330, 0.05, 0.18, 'triangle');
    if (g.cells.some((v) => v >= 2048)) tv._over(true, '2048!');
    else if (!canMove(g)) tv._over(false, 'NO MOVES');
}

function tile2048(ctx, v, x, y, s, fontSize) {
    const [bg, ink] = TILE[v] || ['#3c3a32', '#fff'];
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, s, s, 8) : ctx.rect(x, y, s, s);
    ctx.fill();
    if (v) text(ctx, String(v), x + s / 2, y + s / 2 + 2, v > 999 ? fontSize * 0.7 : v > 99 ? fontSize * 0.85 : fontSize, ink, { align: 'center' });
}

const n2048 = {
    id: 'n2048',
    title: '2048',
    blurb: 'Slide and merge to reach 2048.',
    keys: 'Arrows / WASD · swipe on touch',
    theme: { panel: 'rgba(250, 248, 239, 0.95)', ink: '#776e65', accent: '#8f7a66', font: MONO, btnInk: '#faf8ef' },
    init() {
        const g = { cells: Array(16).fill(0), score: 0 };
        addTile(g);
        addTile(g);
        return g;
    },
    key(tv, g, k, e) {
        if (!e.repeat && LINE[k]) step2048(tv, g, k);
    },
    swipe(tv, g, dir) {
        step2048(tv, g, dir);
    },
    tick() {},
    render(tv, ctx, w, h, g) {
        ctx.fillStyle = '#faf8ef';
        ctx.fillRect(0, 0, w, h);
        const s = 96;
        const gap = 10;
        const size = s * 4 + gap * 5;
        const ox = Math.round((w - size) / 2);
        const oy = 84;
        text(ctx, String(g.score).padStart(4, '0'), 24, 34, 30, '#776e65');
        text(ctx, `BEST ${String(Math.max(tv.best.n2048 || 0, g.score)).padStart(4, '0')}`, w - 24, 34, 18, '#776e65', { weight: 600, align: 'right' });
        ctx.fillStyle = '#bbada0';
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(ox, oy, size, size, 10) : ctx.rect(ox, oy, size, size);
        ctx.fill();
        g.cells.forEach((v, i) => tile2048(ctx, v, ox + gap + (i % 4) * (s + gap), oy + gap + ((i / 4) | 0) * (s + gap), s, 38));
    },
    preview(tv, ctx, x, y, w, h) {
        ctx.fillStyle = '#faf8ef';
        ctx.fillRect(x, y, w, h);
        const s = 34;
        const gap = 6;
        const ox = x + (w - (s * 4 + gap * 3)) / 2;
        const vals = [2, 4, 0, 0, 8, 16, 2, 0, 0, 32, 64, 4];
        vals.forEach((v, i) => tile2048(ctx, v, ox + (i % 4) * (s + gap), y + 12 + ((i / 4) | 0) * (s + gap), s, 14));
    },
};

// ================= MEMORY (Xbox) =================
const MEM_ICONS = [
    ['\uf005', '#facc15'], ['\uf004', '#fb7185'], ['\uf0e7', '#fde047'], ['\uf06d', '#fb923c'],
    ['\uf186', '#a5b4fc'], ['\uf06c', '#4ade80'], ['\uf3a5', '#67e8f9'], ['\uf135', '#f472b6'],
];

function memFlip(tv, g, i) {
    const c = g.cards[i];
    g.cur = i;
    if (g.lock > 0 || g.end || c.up || c.done) return;
    c.up = true;
    tv.blip(520 + c.icon * 40, 0.06, 0.16, 'triangle');
    if (g.first < 0) {
        g.first = i;
        return;
    }
    g.moves += 1;
    const a = g.cards[g.first];
    if (a.icon === c.icon) {
        a.done = true;
        c.done = true;
        g.first = -1;
        g.found += 1;
        tv.blip(880, 0.12, 0.2, 'triangle');
        if (g.found === 8) {
            g.score = Math.max(10, 300 - g.moves * 10 - Math.floor(g.t));
            g.end = 0.9;
        }
    } else {
        g.second = i;
        g.lock = 0.8;
    }
}

const memory = {
    id: 'memory',
    title: 'MEMORY',
    blurb: 'Find all eight pairs.',
    keys: 'Click a card · arrows + Space',
    ownsAction: true,
    theme: { panel: 'rgba(16, 10, 44, 0.92)', ink: '#ede9fe', accent: '#8b5cf6', font: MONO, btnInk: '#fff' },
    init() {
        const icons = shuffle([...MEM_ICONS.keys(), ...MEM_ICONS.keys()]);
        return { cards: icons.map((icon) => ({ icon, up: false, done: false })), first: -1, second: -1, lock: 0, moves: 0, found: 0, t: 0, end: 0, cur: 0, score: 0 };
    },
    key(tv, g, k) {
        const r = (g.cur / 4) | 0;
        const c = g.cur % 4;
        if (k === 'left') g.cur = r * 4 + Math.max(0, c - 1);
        else if (k === 'right') g.cur = r * 4 + Math.min(3, c + 1);
        else if (k === 'up') g.cur = Math.max(0, r - 1) * 4 + c;
        else if (k === 'down') g.cur = Math.min(3, r + 1) * 4 + c;
        else if (k === 'action' || k === 'enter') memFlip(tv, g, g.cur);
    },
    tick(tv, g, dt) {
        if (g.end > 0) {
            g.end -= dt;
            if (g.end <= 0) tv._over(true, 'ALL MATCHED', `${g.moves} MOVES · ${Math.floor(g.t)} S`);
            return;
        }
        g.t += dt;
        if (g.lock > 0) {
            g.lock -= dt;
            if (g.lock <= 0) {
                g.cards[g.first].up = false;
                g.cards[g.second].up = false;
                g.first = -1;
                g.second = -1;
            }
        }
    },
    render(tv, ctx, w, h, g) {
        const bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#120a32');
        bg.addColorStop(1, '#07041a');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        text(ctx, `MOVES ${g.moves}`, 24, 34, 24, '#ddd6fe');
        text(ctx, `${Math.floor(g.t)} S`, w - 24, 34, 24, '#ddd6fe', { align: 'right' });
        const cs = 96;
        const gap = 14;
        const ox = Math.round((w - (cs * 4 + gap * 3)) / 2);
        const oy = 84;
        g.cards.forEach((card, i) => {
            const x = ox + (i % 4) * (cs + gap);
            const y = oy + ((i / 4) | 0) * (cs + gap);
            const pointed = tv.mouseCtl ? tv.isHover(`mem${i}`) : g.cur === i;
            tv.roundRect(x, y, cs, cs, 12);
            ctx.fillStyle = card.up || card.done ? (card.done ? '#1f3b2a' : '#f5f3ff') : '#3b2a7a';
            ctx.fill();
            ctx.lineWidth = pointed ? 4 : 2;
            ctx.strokeStyle = pointed ? '#facc15' : card.done ? '#4ade80' : 'rgba(167,139,250,0.5)';
            ctx.stroke();
            if (card.up || card.done) {
                const [code, color] = MEM_ICONS[card.icon];
                tv.glyph(code, x + cs / 2, y + cs / 2, 44, card.done ? 'rgba(134,239,172,0.55)' : color);
            } else text(ctx, '?', x + cs / 2, y + cs / 2 + 2, 40, 'rgba(221,214,254,0.4)', { align: 'center' });
            tv.region(x, y, cs, cs, () => memFlip(tv, g, i), { id: `mem${i}` });
        });
    },
    preview(tv, ctx, x, y, w, h) {
        ctx.fillStyle = '#120a32';
        ctx.fillRect(x, y, w, h);
        const cs = 50;
        const gap = 10;
        const ox = x + (w - (cs * 4 + gap * 3)) / 2;
        for (let i = 0; i < 8; i++) {
            const cx = ox + (i % 4) * (cs + gap);
            const cy = y + 14 + ((i / 4) | 0) * (cs + gap);
            tv.roundRect(cx, cy, cs, cs, 8);
            const open = i === 1 || i === 6;
            ctx.fillStyle = open ? '#f5f3ff' : '#3b2a7a';
            ctx.fill();
            if (open) tv.glyph(MEM_ICONS[i === 1 ? 0 : 3][0], cx + cs / 2, cy + cs / 2, 24, MEM_ICONS[i === 1 ? 0 : 3][1]);
        }
    },
};

// ================= TIC-TAC-TOE (Xbox) =================
const LINES3 = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

function winner3(b) {
    for (const [a, c, d] of LINES3) if (b[a] && b[a] === b[c] && b[a] === b[d]) return { who: b[a], line: [a, c, d] };
    return null;
}

// Score from O's side: +1 O wins, -1 X wins, 0 draw.
function minimax(b, turn) {
    const w = winner3(b);
    if (w) return w.who === 'O' ? 1 : -1;
    if (b.every(Boolean)) return 0;
    let best = turn === 'O' ? -2 : 2;
    for (let i = 0; i < 9; i++) {
        if (b[i]) continue;
        b[i] = turn;
        const s = minimax(b, turn === 'O' ? 'X' : 'O');
        b[i] = '';
        best = turn === 'O' ? Math.max(best, s) : Math.min(best, s);
    }
    return best;
}

// The TV plays well but blunders one move in five, so it can be beaten.
function tvMove(b) {
    const empty = [];
    b.forEach((v, i) => { if (!v) empty.push(i); });
    if (Math.random() < 0.2) return pick(empty);
    let best = -2;
    let moves = [];
    for (const i of empty) {
        b[i] = 'O';
        const s = minimax(b, 'X');
        b[i] = '';
        if (s > best) {
            best = s;
            moves = [i];
        } else if (s === best) moves.push(i);
    }
    return pick(moves);
}

function mark3(tv, g, i, who) {
    g.b[i] = who;
    tv.blip(who === 'X' ? 620 : 420, 0.07, 0.2);
    const w = winner3(g.b);
    if (w) {
        g.line = w.line;
        g.end = 1.1;
        g.result = w.who === 'X' ? ['YOU WIN', 100] : ['TV WINS', 0];
    } else if (g.b.every(Boolean)) {
        g.end = 0.9;
        g.result = ['DRAW', 50];
    }
}

function place3(tv, g, i) {
    g.cur = i;
    if (g.turn !== 'X' || g.b[i] || g.end) return;
    mark3(tv, g, i, 'X');
    if (!g.end) {
        g.turn = 'O';
        g.wait = 0.6;
    }
}

const tictactoe = {
    id: 'tictactoe',
    title: 'TIC-TAC-TOE',
    blurb: 'You are X. Beat the TV.',
    keys: 'Click a square · arrows + Space',
    ownsAction: true,
    theme: { panel: 'rgba(6, 20, 10, 0.92)', ink: '#eaffe8', accent: '#7dff5a', font: MONO, btnInk: '#06140a' },
    init() {
        return { b: Array(9).fill(''), cur: 4, turn: 'X', wait: 0, end: 0, line: null, result: null, score: 0 };
    },
    key(tv, g, k) {
        const r = (g.cur / 3) | 0;
        const c = g.cur % 3;
        if (k === 'left') g.cur = r * 3 + Math.max(0, c - 1);
        else if (k === 'right') g.cur = r * 3 + Math.min(2, c + 1);
        else if (k === 'up') g.cur = Math.max(0, r - 1) * 3 + c;
        else if (k === 'down') g.cur = Math.min(2, r + 1) * 3 + c;
        else if (k === 'action' || k === 'enter') place3(tv, g, g.cur);
    },
    tick(tv, g, dt) {
        if (g.end > 0) {
            g.end -= dt;
            if (g.end <= 0) {
                g.score = g.result[1];
                tv._over(g.result[1] === 100, g.result[0]);
            }
        } else if (g.wait > 0) {
            g.wait -= dt;
            if (g.wait <= 0) {
                mark3(tv, g, tvMove(g.b), 'O');
                if (!g.end) g.turn = 'X';
            }
        }
    },
    render(tv, ctx, w, h, g) {
        const bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#0b2412');
        bg.addColorStop(1, '#040d07');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        text(ctx, 'YOU  X', 40, 36, 26, '#7dff5a');
        text(ctx, 'O  TV', w - 40, 36, 26, '#ff5a9e', { align: 'right' });
        text(ctx, g.turn === 'X' && !g.end ? 'YOUR MOVE' : g.end ? '' : 'TV THINKS…', w / 2, 36, 20, '#bbf7d0', { weight: 600, align: 'center' });
        const cs = 120;
        const ox = Math.round((w - cs * 3) / 2);
        const oy = 90;
        ctx.strokeStyle = 'rgba(125,255,90,0.55)';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        for (let i = 1; i < 3; i++) {
            ctx.beginPath();
            ctx.moveTo(ox + i * cs, oy + 8);
            ctx.lineTo(ox + i * cs, oy + cs * 3 - 8);
            ctx.moveTo(ox + 8, oy + i * cs);
            ctx.lineTo(ox + cs * 3 - 8, oy + i * cs);
            ctx.stroke();
        }
        for (let i = 0; i < 9; i++) {
            const x = ox + (i % 3) * cs;
            const y = oy + ((i / 3) | 0) * cs;
            const cx = x + cs / 2;
            const cy = y + cs / 2;
            const pointed = g.turn === 'X' && !g.end && !g.b[i] && (tv.mouseCtl ? tv.isHover(`ttt${i}`) : g.cur === i);
            if (pointed) {
                tv.roundRect(x + 8, y + 8, cs - 16, cs - 16, 10);
                ctx.fillStyle = 'rgba(125,255,90,0.16)';
                ctx.fill();
            }
            const lit = g.line && g.line.includes(i);
            ctx.lineWidth = lit ? 10 : 7;
            if (g.b[i] === 'X') {
                ctx.strokeStyle = lit ? '#eaffe8' : '#7dff5a';
                ctx.beginPath();
                ctx.moveTo(cx - 30, cy - 30);
                ctx.lineTo(cx + 30, cy + 30);
                ctx.moveTo(cx + 30, cy - 30);
                ctx.lineTo(cx - 30, cy + 30);
                ctx.stroke();
            } else if (g.b[i] === 'O') {
                ctx.strokeStyle = lit ? '#ffe4f0' : '#ff5a9e';
                ctx.beginPath();
                ctx.arc(cx, cy, 32, 0, TAU);
                ctx.stroke();
            }
            tv.region(x, y, cs, cs, () => place3(tv, g, i), { id: `ttt${i}` });
        }
        ctx.lineCap = 'butt';
    },
    preview(tv, ctx, x, y, w, h) {
        ctx.fillStyle = '#0b2412';
        ctx.fillRect(x, y, w, h);
        const cs = 44;
        const ox = x + (w - cs * 3) / 2;
        const oy = y + (h - cs * 3) / 2;
        ctx.strokeStyle = 'rgba(125,255,90,0.55)';
        ctx.lineWidth = 3;
        for (let i = 1; i < 3; i++) {
            ctx.beginPath();
            ctx.moveTo(ox + i * cs, oy);
            ctx.lineTo(ox + i * cs, oy + cs * 3);
            ctx.moveTo(ox, oy + i * cs);
            ctx.lineTo(ox + cs * 3, oy + i * cs);
            ctx.stroke();
        }
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#7dff5a';
        [[0, 0], [1, 1], [2, 0]].forEach(([c, r]) => {
            const cx = ox + c * cs + cs / 2;
            const cy = oy + r * cs + cs / 2;
            ctx.beginPath();
            ctx.moveTo(cx - 10, cy - 10);
            ctx.lineTo(cx + 10, cy + 10);
            ctx.moveTo(cx + 10, cy - 10);
            ctx.lineTo(cx - 10, cy + 10);
            ctx.stroke();
        });
        ctx.strokeStyle = '#ff5a9e';
        [[1, 0], [0, 1]].forEach(([c, r]) => {
            ctx.beginPath();
            ctx.arc(ox + c * cs + cs / 2, oy + r * cs + cs / 2, 11, 0, TAU);
            ctx.stroke();
        });
    },
};

// ================= BLOCKS (Xbox Series X) =================
const SHAPES = {
    I: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
    O: [[1, 1], [1, 1]],
    T: [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
    S: [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
    Z: [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
    J: [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
    L: [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
};
const SHAPE_COLOR = { I: '#22d3ee', O: '#facc15', T: '#a855f7', S: '#4ade80', Z: '#f87171', J: '#60a5fa', L: '#fb923c' };
const LINE_SCORE = [0, 100, 300, 500, 800];
const ROWS = 20;
const COLS = 10;

const rotateCw = (m) => m[0].map((_, i) => m.map((row) => row[i]).reverse());

function blockCollide(g, m, px, py) {
    for (let r = 0; r < m.length; r++) {
        for (let c = 0; c < m[r].length; c++) {
            if (!m[r][c]) continue;
            const x = px + c;
            const y = py + r;
            if (x < 0 || x >= COLS || y >= ROWS) return true;
            if (y >= 0 && g.grid[y][x]) return true;
        }
    }
    return false;
}

function blockNext(g) {
    if (!g.bag.length) g.bag = shuffle(Object.keys(SHAPES));
    return g.bag.pop();
}

function blockSpawn(tv, g) {
    const key = g.next;
    g.next = blockNext(g);
    const m = SHAPES[key].map((row) => row.slice());
    g.piece = { key, m, x: Math.floor((COLS - m[0].length) / 2), y: key === 'I' ? -1 : 0 };
    if (blockCollide(g, g.piece.m, g.piece.x, g.piece.y)) {
        tv.blip(300, 0.5, 0.24, 'square', 80);
        tv._over(false, 'STACKED OUT', `${g.lines} LINES`);
    }
}

function blockMove(g, dx, dy) {
    const p = g.piece;
    if (blockCollide(g, p.m, p.x + dx, p.y + dy)) return false;
    p.x += dx;
    p.y += dy;
    return true;
}

function blockRotate(tv, g) {
    const p = g.piece;
    const m = rotateCw(p.m);
    for (const kick of [0, -1, 1, -2, 2]) {
        if (!blockCollide(g, m, p.x + kick, p.y)) {
            p.m = m;
            p.x += kick;
            tv.blip(500, 0.03, 0.12, 'square');
            return;
        }
    }
}

function blockLock(tv, g) {
    const { m, x, y, key } = g.piece;
    let above = false;
    m.forEach((row, r) => row.forEach((v, c) => {
        if (!v) return;
        if (y + r >= 0) g.grid[y + r][x + c] = SHAPE_COLOR[key];
        else above = true;
    }));
    let cleared = 0;
    for (let r = ROWS - 1; r >= 0; r--) {
        if (g.grid[r].every(Boolean)) {
            g.grid.splice(r, 1);
            g.grid.unshift(Array(COLS).fill(''));
            cleared += 1;
            r += 1;
        }
    }
    if (cleared) {
        g.score += LINE_SCORE[cleared] * g.level;
        g.lines += cleared;
        g.level = 1 + Math.floor(g.lines / 10);
        tv.blip(660 + cleared * 90, 0.14, 0.22, 'square');
    } else tv.blip(200, 0.05, 0.2, 'square');
    if (above) {
        tv._over(false, 'STACKED OUT', `${g.lines} LINES`);
        return;
    }
    blockSpawn(tv, g);
}

function blockDrop(tv, g) {
    let d = 0;
    while (blockMove(g, 0, 1)) d += 1;
    g.score += d * 2;
    blockLock(tv, g);
}

function blockCell(ctx, x, y, s, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x + 1, y + 1, s - 2, s - 2);
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(x + 1, y + 1, s - 2, 4);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x + 1, y + s - 5, s - 2, 4);
}

const blocks = {
    id: 'blocks',
    title: 'BLOCKS',
    blurb: 'Stack and clear the lines.',
    keys: '← → move · ↑ turn · Space drops',
    ownsAction: true,
    theme: { panel: 'rgba(5, 10, 24, 0.92)', ink: '#e0f2fe', accent: '#22d3ee', font: MONO, btnInk: '#051018' },
    init(tv) {
        const g = { grid: Array.from({ length: ROWS }, () => Array(COLS).fill('')), bag: [], next: null, piece: null, score: 0, lines: 0, level: 1, acc: 0 };
        g.next = blockNext(g);
        blockSpawn(tv, g);
        return g;
    },
    key(tv, g, k, e) {
        if (k === 'left') blockMove(g, -1, 0);
        else if (k === 'right') blockMove(g, 1, 0);
        else if (k === 'up' && !e.repeat) blockRotate(tv, g);
        else if (k === 'action' && !e.repeat) blockDrop(tv, g);
    },
    swipe(tv, g, dir) {
        if (dir === 'left') blockMove(g, -1, 0);
        else if (dir === 'right') blockMove(g, 1, 0);
        else if (dir === 'up') blockRotate(tv, g);
        else blockDrop(tv, g);
    },
    tick(tv, g, dt) {
        g.acc += dt;
        const soft = tv.held.down;
        const interval = soft ? 0.04 : Math.max(0.07, 0.8 - (g.level - 1) * 0.07);
        while (g.acc >= interval) {
            g.acc -= interval;
            if (blockMove(g, 0, 1)) {
                if (soft) g.score += 1;
            } else {
                blockLock(tv, g);
                g.acc = 0;
                return;
            }
        }
    },
    render(tv, ctx, w, h, g) {
        const bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#07122a');
        bg.addColorStop(1, '#03060f');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        const s = Math.floor((h - 50) / ROWS);
        const ox = Math.round(w / 2 - (COLS * s) / 2);
        const oy = Math.round((h - ROWS * s) / 2);
        ctx.fillStyle = 'rgba(255,255,255,0.04)';
        ctx.fillRect(ox, oy, COLS * s, ROWS * s);
        ctx.strokeStyle = 'rgba(34,211,238,0.6)';
        ctx.lineWidth = 3;
        ctx.strokeRect(ox - 3, oy - 3, COLS * s + 6, ROWS * s + 6);
        g.grid.forEach((row, r) => row.forEach((color, c) => { if (color) blockCell(ctx, ox + c * s, oy + r * s, s, color); }));
        const p = g.piece;
        if (p) {
            let gy = p.y;
            while (!blockCollide(g, p.m, p.x, gy + 1)) gy += 1;
            p.m.forEach((row, r) => row.forEach((v, c) => {
                if (!v) return;
                if (gy + r >= 0) {
                    ctx.strokeStyle = `${SHAPE_COLOR[p.key]}88`;
                    ctx.lineWidth = 2;
                    ctx.strokeRect(ox + (p.x + c) * s + 2, oy + (gy + r) * s + 2, s - 4, s - 4);
                }
                if (p.y + r >= 0) blockCell(ctx, ox + (p.x + c) * s, oy + (p.y + r) * s, s, SHAPE_COLOR[p.key]);
            }));
        }
        const lx = ox - 230;
        text(ctx, 'SCORE', lx, 120, 18, '#7dd3fc', { weight: 600 });
        text(ctx, String(g.score), lx, 150, 34, '#e0f2fe');
        text(ctx, 'LINES', lx, 210, 18, '#7dd3fc', { weight: 600 });
        text(ctx, String(g.lines), lx, 240, 34, '#e0f2fe');
        text(ctx, 'LEVEL', lx, 300, 18, '#7dd3fc', { weight: 600 });
        text(ctx, String(g.level), lx, 330, 34, '#e0f2fe');
        text(ctx, `BEST ${Math.max(tv.best.blocks || 0, g.score)}`, lx, 400, 18, '#7dd3fc', { weight: 600 });
        const rx = ox + COLS * s + 40;
        text(ctx, 'NEXT', rx, 120, 18, '#7dd3fc', { weight: 600 });
        const next = SHAPES[g.next];
        next.forEach((row, r) => row.forEach((v, c) => { if (v) blockCell(ctx, rx + c * s, 146 + r * s, s, SHAPE_COLOR[g.next]); }));
    },
    preview(tv, ctx, x, y, w, h) {
        ctx.fillStyle = '#07122a';
        ctx.fillRect(x, y, w, h);
        const s = 20;
        const ox = x + (w - s * 10) / 2;
        const rows = [['', '', '', '', '', '', '', '', '', ''], ['', '', '', 'T', '', '', '', '', '', ''], ['', '', 'T', 'T', 'T', '', '', '', '', ''],
            ['I', '', '', '', '', '', '', 'O', 'O', ''], ['I', 'Z', 'Z', '', 'J', '', 'S', 'O', 'O', 'L'], ['I', 'I', 'Z', 'Z', 'J', 'J', 'S', 'S', 'L', 'L']];
        rows.forEach((row, r) => row.forEach((k, c) => { if (k) blockCell(ctx, ox + c * s, y + 16 + r * s, s, SHAPE_COLOR[k]); }));
    },
};

// ================= WHACK (Xbox Series X) =================
const holeAt = (tv, i) => ({ x: tv.w / 2 + ((i % 3) - 1) * 200, y: 200 + Math.floor(i / 3) * 108 });

function whack(tv, g, i) {
    const m = g.moles[i];
    g.cur = i;
    if (m.up > 0 && !m.hit) {
        m.hit = true;
        m.up = Math.min(m.up, 0.22);
        g.hits += 1;
        g.score = g.hits * 10;
        g.pops.push({ i, t: 0 });
        tv.blip(300, 0.12, 0.24, 'square', 120);
    } else tv.blip(170, 0.06, 0.14, 'triangle');
}

function drawMole(ctx, x, y, hit) {
    disc(ctx, x, y, 40, '#8b5a2b');
    disc(ctx, x, y + 10, 24, '#d9b08c');
    if (hit) {
        ctx.strokeStyle = '#2a1a0a';
        ctx.lineWidth = 3;
        for (const d of [-15, 15]) {
            ctx.beginPath();
            ctx.moveTo(x + d - 6, y - 18);
            ctx.lineTo(x + d + 6, y - 6);
            ctx.moveTo(x + d + 6, y - 18);
            ctx.lineTo(x + d - 6, y - 6);
            ctx.stroke();
        }
    } else {
        disc(ctx, x - 15, y - 12, 6, '#fff');
        disc(ctx, x + 15, y - 12, 6, '#fff');
        disc(ctx, x - 15, y - 11, 3, '#111');
        disc(ctx, x + 15, y - 11, 3, '#111');
    }
    disc(ctx, x, y + 2, 9, '#f08a9c');
    ctx.fillStyle = '#fff';
    ctx.fillRect(x - 7, y + 14, 6, 9);
    ctx.fillRect(x + 1, y + 14, 6, 9);
}

const whackGame = {
    id: 'whack',
    title: 'WHACK',
    blurb: 'Bop the moles in 30 seconds.',
    keys: 'Click a mole · arrows + Space',
    ownsAction: true,
    theme: { panel: 'rgba(16, 48, 20, 0.92)', ink: '#f0fdf4', accent: '#facc15', font: MONO, btnInk: '#14301a' },
    init() {
        return { moles: Array.from({ length: 9 }, () => ({ up: 0, age: 0, hit: false })), time: 30, t: 0, spawn: 0.5, score: 0, hits: 0, cur: 4, pops: [] };
    },
    key(tv, g, k) {
        const r = (g.cur / 3) | 0;
        const c = g.cur % 3;
        if (k === 'left') g.cur = r * 3 + Math.max(0, c - 1);
        else if (k === 'right') g.cur = r * 3 + Math.min(2, c + 1);
        else if (k === 'up') g.cur = Math.max(0, r - 1) * 3 + c;
        else if (k === 'down') g.cur = Math.min(2, r + 1) * 3 + c;
        else if (k === 'action' || k === 'enter') whack(tv, g, g.cur);
    },
    tick(tv, g, dt) {
        g.t += dt;
        g.time -= dt;
        if (g.time <= 0) {
            tv.blip(523, 0.3, 0.22, 'triangle');
            tv._over(true, "TIME'S UP", `${g.hits} WHACKED`);
            return;
        }
        const hard = clamp(g.t / 30, 0, 1);
        g.spawn -= dt;
        if (g.spawn <= 0) {
            g.spawn = rand(0.35, 0.65) * (1 - 0.45 * hard);
            const free = [];
            g.moles.forEach((m, i) => { if (m.up <= 0) free.push(i); });
            if (free.length && g.moles.filter((m) => m.up > 0).length < 3) {
                const m = g.moles[pick(free)];
                m.up = rand(0.8, 1.2) * (1 - 0.4 * hard);
                m.age = 0;
                m.hit = false;
            }
        }
        for (const m of g.moles) {
            if (m.up > 0) {
                m.up -= dt;
                m.age += dt;
            }
        }
        g.pops = g.pops.filter((p) => (p.t += dt) < 0.7);
    },
    render(tv, ctx, w, h, g) {
        const bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#5fb85a');
        bg.addColorStop(1, '#2e7d32');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        hud(tv, ctx, w, 'whack', g.score, '#0f2a12');
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(w / 2 - 150, 22, 300, 14);
        ctx.fillStyle = g.time < 6 ? '#ef4444' : '#facc15';
        ctx.fillRect(w / 2 - 150, 22, 300 * clamp(g.time / 30, 0, 1), 14);
        for (let i = 0; i < 9; i++) {
            const { x, y } = holeAt(tv, i);
            const m = g.moles[i];
            ctx.fillStyle = '#1b1208';
            ctx.beginPath();
            ctx.ellipse(x, y, 74, 26, 0, 0, TAU);
            ctx.fill();
            if (m.up > 0) {
                const rise = clamp(Math.min(m.age / 0.12, m.up / 0.12), 0, 1);
                ctx.save();
                ctx.beginPath();
                ctx.rect(x - 90, y - 120, 180, 120);
                ctx.clip();
                drawMole(ctx, x, y - 22 + (1 - rise) * 90, m.hit);
                ctx.restore();
            }
            ctx.strokeStyle = '#5a3b1e';
            ctx.lineWidth = 6;
            ctx.beginPath();
            ctx.ellipse(x, y, 74, 26, 0, 0, Math.PI);
            ctx.stroke();
            const pointed = tv.mouseCtl ? tv.isHover(`hole${i}`) : g.cur === i;
            if (pointed) {
                ctx.strokeStyle = '#facc15';
                ctx.lineWidth = 3;
                tv.roundRect(x - 84, y - 92, 168, 128, 14);
                ctx.stroke();
            }
            tv.region(x - 84, y - 92, 168, 128, () => whack(tv, g, i), { id: `hole${i}` });
        }
        for (const p of g.pops) {
            const { x, y } = holeAt(tv, p.i);
            ctx.globalAlpha = 1 - p.t / 0.7;
            text(ctx, '+10', x, y - 90 - p.t * 50, 26, '#fff', { align: 'center' });
            ctx.globalAlpha = 1;
        }
    },
    preview(tv, ctx, x, y, w, h) {
        const bg = ctx.createLinearGradient(0, y, 0, y + h);
        bg.addColorStop(0, '#5fb85a');
        bg.addColorStop(1, '#2e7d32');
        ctx.fillStyle = bg;
        ctx.fillRect(x, y, w, h);
        [[0.2, 0.62], [0.5, 0.82], [0.8, 0.62]].forEach(([fx, fy], i) => {
            const hx = x + w * fx;
            const hy = y + h * fy;
            ctx.fillStyle = '#1b1208';
            ctx.beginPath();
            ctx.ellipse(hx, hy, 36, 13, 0, 0, TAU);
            ctx.fill();
            if (i === 1) {
                ctx.save();
                ctx.beginPath();
                ctx.rect(hx - 50, hy - 90, 100, 90);
                ctx.clip();
                ctx.translate(hx, hy - 12);
                ctx.scale(0.6, 0.6);
                drawMole(ctx, 0, 0, false);
                ctx.restore();
            }
        });
    },
};

// ================= ECHO (Xbox Series X) =================
const PADS = [
    { dx: 0, dy: -1, color: '#16a34a', lit: '#86efac', freq: 392 },
    { dx: 1, dy: 0, color: '#dc2626', lit: '#fca5a5', freq: 330 },
    { dx: 0, dy: 1, color: '#ca8a04', lit: '#fde68a', freq: 262 },
    { dx: -1, dy: 0, color: '#2563eb', lit: '#93c5fd', freq: 220 },
];
const PAD_KEY = { up: 0, right: 1, down: 2, left: 3 };

function padBeep(tv, p) {
    tv.blip(PADS[p].freq, 0.3, 0.22, 'triangle');
}

function echoPress(tv, g, p) {
    if (g.ph !== 'input') return;
    g.flash = p;
    g.flashT = 0.25;
    padBeep(tv, p);
    if (p === g.seq[g.idx]) {
        g.idx += 1;
        if (g.idx >= g.seq.length) {
            g.score = g.seq.length * 10;
            g.seq.push((Math.random() * 4) | 0);
            g.ph = 'wait';
            g.timer = 0.9;
            g.idx = 0;
        }
    } else {
        g.ph = 'fail';
        g.timer = 0.6;
        tv.blip(140, 0.5, 0.24, 'sawtooth');
    }
}

const echo = {
    id: 'echo',
    title: 'ECHO',
    blurb: 'Repeat the growing pattern.',
    keys: 'Click a pad or use the arrows',
    theme: { panel: 'rgba(12, 14, 24, 0.92)', ink: '#f1f5f9', accent: '#38bdf8', font: MONO, btnInk: '#0c0e18' },
    init() {
        return { seq: [(Math.random() * 4) | 0], ph: 'wait', timer: 0.9, idx: 0, lit: -1, flash: -1, flashT: 0, score: 0 };
    },
    key(tv, g, k, e) {
        if (!e.repeat && k in PAD_KEY) echoPress(tv, g, PAD_KEY[k]);
    },
    tick(tv, g, dt) {
        g.flashT = Math.max(0, g.flashT - dt);
        g.timer -= dt;
        if (g.timer > 0) return;
        const on = Math.max(0.2, 0.5 - g.seq.length * 0.02);
        if (g.ph === 'wait') {
            g.ph = 'on';
            g.idx = 0;
            g.lit = g.seq[0];
            g.timer = on;
            padBeep(tv, g.lit);
        } else if (g.ph === 'on') {
            g.lit = -1;
            g.ph = 'off';
            g.timer = on * 0.4;
        } else if (g.ph === 'off') {
            g.idx += 1;
            if (g.idx < g.seq.length) {
                g.ph = 'on';
                g.lit = g.seq[g.idx];
                g.timer = on;
                padBeep(tv, g.lit);
            } else {
                g.ph = 'input';
                g.idx = 0;
            }
        } else if (g.ph === 'fail') {
            tv._over(false, 'WRONG PAD', `${g.seq.length - 1} ROUNDS`);
        }
    },
    render(tv, ctx, w, h, g) {
        ctx.fillStyle = '#0c0e18';
        ctx.fillRect(0, 0, w, h);
        const cx = w / 2;
        const cy = h / 2 + 24;
        const s = 124;
        const d = 132;
        PADS.forEach((pad, i) => {
            const x = cx + pad.dx * d - s / 2;
            const y = cy + pad.dy * d - s / 2;
            const lit = g.lit === i || (g.flashT > 0 && g.flash === i);
            const pointed = g.ph === 'input' && tv.mouseCtl && tv.isHover(`pad${i}`);
            tv.roundRect(x, y, s, s, 22);
            ctx.fillStyle = lit ? pad.lit : pad.color;
            if (lit) {
                ctx.shadowColor = pad.lit;
                ctx.shadowBlur = 28;
            }
            ctx.fill();
            ctx.shadowBlur = 0;
            if (pointed) {
                ctx.lineWidth = 4;
                ctx.strokeStyle = '#fff';
                ctx.stroke();
            }
            tv.region(x, y, s, s, () => echoPress(tv, g, i), { id: `pad${i}` });
        });
        disc(ctx, cx, cy, 46, '#161a2c');
        text(ctx, String(g.seq.length), cx, cy + 2, 40, '#e2e8f0', { align: 'center' });
        hud(tv, ctx, w, 'echo', g.score, '#7dd3fc');
        const hint = g.ph === 'input' ? 'YOUR TURN' : g.ph === 'fail' ? 'WRONG!' : 'WATCH…';
        text(ctx, hint, cx, 64, 24, g.ph === 'input' ? '#86efac' : '#94a3b8', { align: 'center' });
    },
    preview(tv, ctx, x, y, w, h) {
        ctx.fillStyle = '#0c0e18';
        ctx.fillRect(x, y, w, h);
        const cx = x + w / 2;
        const cy = y + h / 2;
        PADS.forEach((pad, i) => {
            tv.roundRect(cx + pad.dx * 50 - 24, cy + pad.dy * 46 - 24, 48, 48, 10);
            ctx.fillStyle = i === 1 ? pad.lit : pad.color;
            ctx.fill();
        });
    },
};

export const EXT = Object.fromEntries([skyhop, invaders, meteors, n2048, memory, tictactoe, blocks, whackGame, echo].map((game) => [game.id, game]));

export const SOURCES = {
    tv: { label: 'TV', title: 'ARCADE', tagline: 'Built-in classics — scores here are just for fun', games: ['snake', 'breakout', 'pong'] },
    playstation: { label: 'PS5', title: 'PLAYSTATION 5', tagline: 'Action games on the PlayStation', games: ['skyhop', 'invaders', 'meteors'] },
    xbox: { label: 'XBOX', title: 'XBOX', tagline: 'Puzzle games on the Xbox', games: ['n2048', 'memory', 'tictactoe'] },
    xboxSeries: { label: 'SERIES X', title: 'XBOX SERIES X', tagline: 'Skill games on the Xbox Series X', games: ['blocks', 'whack', 'echo'] },
};
