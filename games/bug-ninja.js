/* Bug Ninja — swipe to slice bugs, never slice prod.db.
   Physics runs on matter.js, loaded on demand through GameKit.loadMatter(). */
(function (root) {
    'use strict';

    const ID = 'bugninja';
    const SCORE_CAP = 5000;
    const LIVES = 3;
    const STEP_MS = 1000 / 60;
    const MAX_STEPS = 3;
    const MAX_BUGS = 12;
    const MAX_HALVES = 24;
    const COMBO_WINDOW = 0.32;
    const COMBO_MAX = 8;
    const MIN_CUT = 3;
    const SWOOSH_SPEED = 900;
    const SWOOSH_REARM = 300;
    const SWOOSH_GAP = 200;
    const TRAIL = 16;
    const TRAIL_LIFE = 0.18;
    const MAX_PARTICLES = 160;
    const MAX_POPUPS = 8;
    const MAX_SPLATS = 10;
    const TAU = Math.PI * 2;

    const KINDS = {
        bug: { r: 26, points: 10, body: '#4fd66b', dark: '#1d5e2a', goo: '#a6f04a' },
        beetle: { r: 22, points: 10, body: '#a274ff', dark: '#47238f', goo: '#c88dff' },
        critical: { r: 19, points: 25, body: '#ffa23d', dark: '#8f4508', goo: '#ffd04d' },
        prod: { r: 30, points: 0, body: '#d4202f', dark: '#5e0a12', goo: '#ff6a4d' }
    };
    const SPLAT_DROPS = 7;
    const SPLAT_LIFE = 2.5;
    const POPUP_LIFE = 1.1;
    const FUSE_X = 0.45, FUSE_Y = -1.15;
    const FONT = '"Arial Rounded MT Bold", ui-rounded, "Trebuchet MS", system-ui, sans-serif';
    const DOJO = { text: '#fff3df', ink: 'rgba(30, 14, 4, 0.9)', gold: '#ffd166', danger: '#ff5a3d', dangerSoft: '#ffc2b5', idle: 'rgba(255, 243, 223, 0.35)', edge: '#2a170b', flash: '#fff6e6' };
    const F_SCORE = `900 40px ${FONT}`;
    const F_POP_BIG = `900 30px ${FONT}`;
    const F_POP = `800 20px ${FONT}`;
    const F_LABEL = `800 14px ${FONT}`;
    const F_INTRO = `800 18px ${FONT}`;
    const INTRO = 'Swipe across the bugs · never slice prod.db';
    const SCORE_POP = 0.22;

    function cross(c, x, y, s) {
        c.beginPath();
        c.moveTo(x - s, y - s); c.lineTo(x + s, y + s);
        c.moveTo(x + s, y - s); c.lineTo(x - s, y + s);
        c.stroke();
    }

    // ---------- pure rules (unit-tested) ----------
    function segmentHitsCircle(ax, ay, bx, by, cx, cy, r) {
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 > 0 ? ((cx - ax) * dx + (cy - ay) * dy) / len2 : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const ex = ax + t * dx - cx, ey = ay + t * dy - cy;
        return ex * ex + ey * ey <= r * r;
    }

    // Bonus for n bugs cut in one chained swipe: 2→10, 3→30, 4→60 … capped at 8.
    function comboBonus(n) {
        const k = Math.min(n, COMBO_MAX);
        return k >= 2 ? 5 * k * (k - 1) : 0;
    }

    function clampScore(s) {
        s = Math.floor(Number(s) || 0);
        return s < 0 ? 0 : s > SCORE_CAP ? SCORE_CAP : s;
    }

    function difficulty(t) {
        return {
            interval: Math.max(0.95, 2.1 - t * 0.014),
            count: Math.min(5, 1 + Math.floor(t / 15)),
            stagger: Math.max(0.12, 0.26 - t * 0.001),
            prodChance: t < 5 ? 0 : Math.min(0.45, 0.16 + t * 0.004),
            critChance: t < 12 ? 0 : 0.1
        };
    }

    // Positions are fractions of the playfield so any stage size works.
    function toss(kind, delay, rng) {
        const x0 = 0.15 + rng() * 0.7;
        const x1 = Math.min(0.9, Math.max(0.1, x0 + (rng() - 0.5) * 0.6));
        return { kind, delay, x0, x1, peak: 0.1 + rng() * 0.33, spin: (rng() - 0.5) * 0.12 };
    }

    function planWave(t, rng) {
        const d = difficulty(t);
        const n = Math.max(1, d.count - (rng() < 0.3 ? 1 : 0));
        const wave = [];
        for (let i = 0; i < n; i++) {
            const roll = rng();
            wave.push(toss(roll < d.critChance ? 'critical' : roll < 0.55 ? 'bug' : 'beetle', i * d.stagger, rng));
        }
        if (rng() < d.prodChance) wave.push(toss('prod', rng() * n * d.stagger, rng));
        return wave;
    }

    // Launch velocity (px per 60 Hz step) peaking at peakY and falling back to y0 at x1.
    function tossVelocity(x0, y0, x1, peakY, accel) {
        const vy = -Math.sqrt(2 * accel * Math.max(1, y0 - peakY));
        return { vx: (x1 - x0) / (2 * -vy / accel), vy };
    }

    // ---------- matter.js wrapper (fixed 60 Hz steps, no Runner) ----------
    class PhysicsWorld {
        constructor(Matter, gravityY) {
            this.M = Matter;
            this.engine = Matter.Engine.create({ enableSleeping: false });
            this.engine.gravity.x = 0;
            this.engine.gravity.y = gravityY;
            this.engine.gravity.scale = 0.001;
            this.acc = 0;
        }

        get stepAccel() {
            const g = this.engine.gravity;
            return g.y * g.scale * STEP_MS * STEP_MS;
        }

        circle(x, y, r, options) {
            const body = this.M.Bodies.circle(x, y, r, options);
            this.M.Composite.add(this.engine.world, body);
            return body;
        }

        remove(body) {
            this.M.Composite.remove(this.engine.world, body);
        }

        // Push with an impulse expressed as a velocity change in px/step.
        kick(body, dvx, dvy) {
            const k = body.mass / (STEP_MS * STEP_MS);
            this.M.Body.applyForce(body, body.position, { x: dvx * k, y: dvy * k });
        }

        step(dt) {
            this.acc += dt * 1000;
            let n = 0;
            while (this.acc >= STEP_MS && n < MAX_STEPS) {
                this.M.Engine.update(this.engine, STEP_MS);
                this.acc -= STEP_MS;
                n++;
            }
            if (n === MAX_STEPS) this.acc = 0;
        }

        destroy() {
            if (!this.engine) return;
            this.M.Events.off(this.engine);
            this.M.Composite.clear(this.engine.world, false, true);
            this.M.Engine.clear(this.engine);
            this.engine = null;
        }
    }

    // ---------- sprites (pre-rendered once per run) ----------
    function paintBug(c, k, r) {
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.strokeStyle = k.dark;
        c.lineWidth = Math.max(2, r * 0.1);
        for (let i = -1; i <= 1; i++) {
            const y = i * r * 0.32;
            const tip = y - r * 0.12 + i * r * 0.14;
            c.beginPath(); c.moveTo(-r * 0.4, y); c.lineTo(-r * 0.9, tip); c.stroke();
            c.beginPath(); c.moveTo(r * 0.4, y); c.lineTo(r * 0.9, tip); c.stroke();
        }
        c.beginPath(); c.moveTo(-r * 0.12, -r * 0.72); c.quadraticCurveTo(-r * 0.2, -r, -r * 0.5, -r * 0.98); c.stroke();
        c.beginPath(); c.moveTo(r * 0.12, -r * 0.72); c.quadraticCurveTo(r * 0.2, -r, r * 0.5, -r * 0.98); c.stroke();
        c.fillStyle = k.body;
        c.beginPath(); c.ellipse(0, r * 0.12, r * 0.56, r * 0.72, 0, 0, TAU); c.fill(); c.stroke();
        c.fillStyle = k.dark;
        c.beginPath(); c.arc(0, -r * 0.58, r * 0.3, 0, TAU); c.fill();
        c.beginPath(); c.moveTo(0, -r * 0.28); c.lineTo(0, r * 0.82); c.stroke();
        c.beginPath(); c.arc(-r * 0.25, r * 0.05, r * 0.1, 0, TAU); c.arc(r * 0.28, r * 0.35, r * 0.09, 0, TAU); c.fill();
        c.fillStyle = '#ffffff';
        c.beginPath(); c.arc(-r * 0.12, -r * 0.62, r * 0.09, 0, TAU); c.arc(r * 0.12, -r * 0.62, r * 0.09, 0, TAU); c.fill();
        c.fillStyle = '#111';
        c.beginPath(); c.arc(-r * 0.12, -r * 0.64, r * 0.045, 0, TAU); c.arc(r * 0.12, -r * 0.64, r * 0.045, 0, TAU); c.fill();
    }

    // prod.db is the "bomb": a glowing red database drum with a lit fuse and a warning sign.
    function paintDb(c, k, r) {
        const glow = c.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 1.35);
        glow.addColorStop(0, 'rgba(255, 60, 40, 0.55)');
        glow.addColorStop(1, 'rgba(255, 60, 40, 0)');
        c.fillStyle = glow;
        c.beginPath(); c.arc(0, 0, r * 1.35, 0, TAU); c.fill();
        const w = r * 0.78, h = r * 0.9, e = r * 0.26;
        const drum = c.createLinearGradient(-w, 0, w, 0);
        drum.addColorStop(0, k.dark);
        drum.addColorStop(0.35, k.body);
        drum.addColorStop(0.55, '#ff5a5f');
        drum.addColorStop(1, k.dark);
        c.lineWidth = Math.max(2, r * 0.08);
        c.lineJoin = 'round';
        c.lineCap = 'round';
        c.strokeStyle = '#3d050b';
        c.fillStyle = drum;
        c.beginPath();
        c.moveTo(-w, -h + e);
        c.lineTo(-w, h - e);
        c.ellipse(0, h - e, w, e, 0, Math.PI, 0, true);
        c.lineTo(w, -h + e);
        c.closePath();
        c.fill(); c.stroke();
        c.strokeStyle = 'rgba(61, 5, 11, 0.75)';
        c.beginPath(); c.ellipse(0, -h / 3 + e * 0.6, w, e, 0, 0, Math.PI); c.stroke();
        c.beginPath(); c.ellipse(0, h / 3 - e * 0.2, w, e, 0, 0, Math.PI); c.stroke();
        c.fillStyle = 'rgba(255, 255, 255, 0.22)';
        c.fillRect(-w * 0.62, -h + e * 1.4, w * 0.14, h * 1.3);
        c.strokeStyle = '#3d050b';
        c.fillStyle = '#ff7b7f';
        c.beginPath(); c.ellipse(0, -h + e, w, e, 0, 0, TAU); c.fill(); c.stroke();
        c.strokeStyle = '#3a2412';
        c.lineWidth = Math.max(2.5, r * 0.1);
        c.beginPath(); c.moveTo(0, -h + e); c.quadraticCurveTo(r * 0.04, -r * 1.2, r * FUSE_X, r * FUSE_Y); c.stroke();
        const cy = r * 0.2, t = r * 0.42;
        c.fillStyle = '#ffd23f';
        c.strokeStyle = '#2a0a04';
        c.lineWidth = Math.max(1.5, r * 0.06);
        c.beginPath(); c.moveTo(0, cy - t); c.lineTo(t, cy + t * 0.75); c.lineTo(-t, cy + t * 0.75); c.closePath(); c.fill(); c.stroke();
        c.fillStyle = '#2a0a04';
        c.font = `900 ${Math.round(r * 0.5)}px ${FONT}`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('!', 0, cy + t * 0.18);
    }

    function makeSprite(kind, dpr) {
        const k = KINDS[kind];
        const size = Math.ceil(k.r * (kind === 'prod' ? 2.8 : 2.3));
        const cv = document.createElement('canvas');
        cv.width = cv.height = Math.ceil(size * dpr);
        const c = cv.getContext('2d');
        c.scale(dpr, dpr);
        c.translate(size / 2, size / 2);
        (kind === 'prod' ? paintDb : paintBug)(c, k, k.r);
        return { canvas: cv, size };
    }

    const BLADE_STEPS = 12;
    const BLADE_GLOW = [], BLADE_CORE = [];
    for (let i = 0; i <= BLADE_STEPS; i++) {
        const a = i / BLADE_STEPS;
        BLADE_GLOW.push(`rgba(140, 225, 255, ${(a * 0.5).toFixed(3)})`);
        BLADE_CORE.push(`rgba(255, 255, 255, ${a.toFixed(3)})`);
    }

    function seeded(seed) {
        return function () {
            seed = (seed + 0x6d2b79f5) | 0;
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    const PLANKS = ['#8a5631', '#7b4a29', '#94603a', '#71431f', '#855232'];

    // Dojo backdrop (wooden planks, grain, knots, bamboo rail, vignette), painted once per stage.
    function paintDojo(W, H, dpr) {
        const cv = document.createElement('canvas');
        cv.width = Math.ceil(W * dpr);
        cv.height = Math.ceil(H * dpr);
        const c = cv.getContext('2d');
        c.scale(dpr, dpr);
        const rnd = seeded(5150);
        const n = Math.max(4, Math.round(W / 120));
        const pw = W / n;
        for (let i = 0; i < n; i++) {
            const x = i * pw;
            c.fillStyle = PLANKS[Math.floor(rnd() * PLANKS.length)];
            c.fillRect(x, 0, pw, H);
            const shade = c.createLinearGradient(x, 0, x + pw, 0);
            shade.addColorStop(0, 'rgba(255, 226, 180, 0.12)');
            shade.addColorStop(0.5, 'rgba(255, 226, 180, 0)');
            shade.addColorStop(1, 'rgba(40, 18, 4, 0.24)');
            c.fillStyle = shade;
            c.fillRect(x, 0, pw, H);
            c.lineWidth = 1;
            for (let g = 0; g < 10; g++) {
                const gx = x + 6 + rnd() * (pw - 12);
                const amp = 2 + rnd() * 5, freq = 0.008 + rnd() * 0.012, ph = rnd() * TAU;
                c.strokeStyle = rnd() < 0.55 ? 'rgba(50, 22, 6, 0.22)' : 'rgba(255, 214, 160, 0.10)';
                c.beginPath();
                for (let y = 0; y <= H; y += 12) {
                    const px = gx + Math.sin(y * freq + ph) * amp;
                    if (y === 0) c.moveTo(px, y); else c.lineTo(px, y);
                }
                c.stroke();
            }
            const knots = Math.floor(rnd() * 2.4);
            for (let k = 0; k < knots; k++) {
                const kx = x + pw * (0.25 + rnd() * 0.5), ky = rnd() * H, kr = 4 + rnd() * 5;
                for (let ring = 3; ring >= 1; ring--) {
                    c.strokeStyle = `rgba(50, 22, 6, ${0.16 + ring * 0.05})`;
                    c.beginPath(); c.ellipse(kx, ky, kr * ring * 0.6, kr * ring * 1.7, 0, 0, TAU); c.stroke();
                }
                c.fillStyle = 'rgba(45, 20, 5, 0.55)';
                c.beginPath(); c.ellipse(kx, ky, kr * 0.45, kr * 0.95, 0, 0, TAU); c.fill();
            }
            const joint = H * (0.25 + rnd() * 0.55);
            c.fillStyle = 'rgba(28, 12, 3, 0.6)';
            c.fillRect(x, joint, pw, 2);
            c.fillStyle = 'rgba(255, 214, 160, 0.12)';
            c.fillRect(x, joint + 2, pw, 1);
            c.fillStyle = 'rgba(35, 15, 4, 0.7)';
            c.beginPath();
            c.arc(x + pw / 2, joint - 12, 2.5, 0, TAU);
            c.arc(x + pw / 2, joint + 14, 2.5, 0, TAU);
            c.fill();
            if (i > 0) {
                c.fillStyle = 'rgba(28, 12, 3, 0.75)';
                c.fillRect(x - 1.5, 0, 3, H);
                c.fillStyle = 'rgba(255, 214, 160, 0.14)';
                c.fillRect(x + 1.5, 0, 1, H);
            }
        }
        const rail = c.createLinearGradient(0, 0, 0, 12);
        rail.addColorStop(0, '#e2cf7a');
        rail.addColorStop(0.5, '#b8a048');
        rail.addColorStop(1, '#7d6a24');
        c.fillStyle = rail;
        c.fillRect(0, 0, W, 12);
        c.fillStyle = 'rgba(60, 45, 10, 0.6)';
        for (let x = 60 + rnd() * 40; x < W; x += 110 + rnd() * 50) c.fillRect(x, 0, 3, 12);
        c.fillStyle = 'rgba(30, 14, 4, 0.35)';
        c.fillRect(0, 12, W, 3);
        const vignette = c.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.25, W / 2, H * 0.5, Math.max(W, H) * 0.75);
        vignette.addColorStop(0, 'rgba(255, 190, 110, 0.10)');
        vignette.addColorStop(1, 'rgba(20, 8, 0, 0.6)');
        c.fillStyle = vignette;
        c.fillRect(0, 0, W, H);
        return cv;
    }

    const S = `#typingGame[data-game="${ID}"]`;
    const WOOD = 'repeating-linear-gradient(90deg, transparent 0 117px, rgba(24, 10, 2, 0.55) 117px 120px, rgba(255, 214, 160, 0.1) 120px 121px, transparent 121px 122px), '
        + 'repeating-linear-gradient(90deg, rgba(255, 230, 190, 0.035) 0 2px, transparent 2px 7px, rgba(40, 18, 4, 0.07) 7px 9px, transparent 9px 13px), '
        + 'linear-gradient(180deg, #5c381d 0%, #48291a 55%, #3a2114 100%)';
    const CSS = `
${S} .gk-bugninja {
    --primary-color: #ffc861; --text-primary: #fff3df; --text-secondary: #efd9b4; --glass-border: rgba(255, 200, 120, 0.35);
    background: ${WOOD}; color: #fff3df; font-family: ${FONT};
    border: 3px solid #23130a; border-radius: 18px; backdrop-filter: none; -webkit-backdrop-filter: none;
    box-shadow: inset 0 0 0 2px rgba(255, 200, 120, 0.16), inset 0 0 60px rgba(18, 8, 2, 0.55), 0 14px 40px rgba(0, 0, 0, 0.35);
}
${S} .gk-over.gk-bugninja { width: calc(100% - 2rem); max-width: 640px; margin: 1rem auto; padding: clamp(1.25rem, 4vw, 2rem); }
${S} .gk-bugninja .game-header { border-bottom: 2px solid rgba(255, 200, 120, 0.25); }
${S} .gk-bugninja .game-header h3, ${S} .gk-bugninja h2, ${S} .gk-bugninja .game-start-screen h4 { font-family: ${FONT}; font-weight: 900; color: #ffc861; letter-spacing: 0.5px; text-shadow: 0 2px 0 #1e0f05; }
${S} .gk-bugninja .game-start-screen h4 { font-size: clamp(2rem, 8vw, 2.8rem); text-shadow: 0 3px 0 #8a3f0c, 0 6px 0 #1e0f05; }
${S} .gk-bugninja h2 i, ${S} .gk-bugninja .game-header h3 i { color: inherit; }
${S} .gk-bugninja .btn-back, ${S} .gk-bugninja .game-close, ${S} .gk-bugninja .btn-player-name { min-width: 44px; min-height: 44px; background: rgba(24, 10, 2, 0.5); border: 2px solid rgba(255, 200, 120, 0.5); color: #fff3df; }
${S} .gk-bugninja .btn-player-name { color: #ffd98f; font-family: inherit; font-weight: 800; border-radius: 999px; }
${S} .gk-bugninja .btn-back:hover, ${S} .gk-bugninja .game-close:hover, ${S} .gk-bugninja .btn-player-name:hover { background: #ffc861; border-color: #ffc861; color: #2a1608; }
${S} .gk-bugninja .game-start-screen { background: rgba(24, 10, 2, 0.4); border: 2px solid rgba(255, 200, 120, 0.18); border-radius: 16px; padding: 1.25rem 1rem; color: #fff3df; }
${S} .gk-bugninja .game-icon-large { color: #a6f04a; text-shadow: 0 4px 0 #1e3d0c, 0 0 26px rgba(166, 240, 74, 0.45); }
${S} .gk-bugninja .game-description { color: #fff3df; }
${S} .gk-bugninja .gk-howto { color: #efd9b4; background: rgba(24, 10, 2, 0.4); border-radius: 12px; padding: 0.85rem 1rem 0.85rem 2rem; }
${S} .gk-bugninja .gk-howto strong { color: #ffc861; }
${S} .gk-bugninja code { background: #8f1620; color: #fff; padding: 0.05em 0.4em; border-radius: 6px; font-family: var(--font-mono); }
${S} .gk-bugninja kbd { background: #fff3df; color: #2a1608; border-color: #c48a4a; }
${S} .gk-bugninja .highscore-preview { background: rgba(24, 10, 2, 0.45); border: 2px dashed rgba(255, 200, 120, 0.35); }
${S} .gk-bugninja .score-preview-item { background: rgba(255, 236, 205, 0.07); border-color: rgba(255, 200, 120, 0.55); color: #fff3df; }
${S} .gk-bugninja .score-preview-item.global { border-color: rgba(166, 240, 74, 0.6); }
${S} .gk-bugninja .score-preview-label, ${S} .gk-bugninja .score-preview-name, ${S} .gk-bugninja .score-preview-empty { opacity: 1; color: #efd9b4; }
${S} .gk-bugninja .score-preview-icon, ${S} .gk-bugninja .score-preview-value { opacity: 1; color: #ffc861; }
${S} .gk-bugninja .score-preview-item.global .score-preview-icon, ${S} .gk-bugninja .score-preview-item.global .score-preview-value { color: #b6f07a; }
${S} .gk-bugninja .btn-view-leaderboard { min-height: 44px; border-radius: 999px; background: rgba(24, 10, 2, 0.5); border-color: #ffc861; color: #ffd98f; font-family: inherit; font-weight: 800; }
${S} .gk-bugninja .btn-view-leaderboard:hover { background: rgba(255, 200, 97, 0.2); box-shadow: none; }
${S} .gk-bugninja .btn-game-start, ${S} .gk-bugninja .btn.btn-primary {
    min-height: 48px; padding: 0.8rem 2.2rem; border: 2px solid #2a1608; border-radius: 999px;
    background: linear-gradient(180deg, #ffd47e 0%, #f5a03f 100%); color: #2a1608;
    font-family: ${FONT}; font-weight: 900; letter-spacing: 0.5px; text-transform: uppercase;
    box-shadow: 0 5px 0 #7a3b0c, 0 10px 22px rgba(0, 0, 0, 0.35);
}
${S} .gk-bugninja .btn-game-start:hover, ${S} .gk-bugninja .btn.btn-primary:hover { transform: translateY(-2px); box-shadow: 0 7px 0 #7a3b0c, 0 12px 26px rgba(0, 0, 0, 0.4); }
${S} .gk-bugninja .btn-game-start:active, ${S} .gk-bugninja .btn.btn-primary:active { transform: translateY(3px); box-shadow: 0 2px 0 #7a3b0c; }
${S} .gk-bugninja .btn.btn-secondary { min-height: 44px; padding: 0.7rem 1.4rem; border: 2px solid rgba(255, 200, 120, 0.6); border-radius: 999px; background: rgba(24, 10, 2, 0.5); color: #ffd98f; font-family: inherit; font-weight: 800; }
${S} .gk-bugninja .btn.btn-secondary:hover { background: rgba(255, 200, 97, 0.2); border-color: #ffc861; box-shadow: none; }
${S} .gk-bugninja .btn::before { display: none; }
${S} .gk-bugninja button:focus-visible, ${S} .gk-bugninja .gk-canvas:focus-visible { outline: 3px solid #ffe7a8; outline-offset: 3px; }
${S} .gk-bugninja .gk-stat { background: rgba(24, 10, 2, 0.6); border: 2px solid rgba(255, 200, 120, 0.45); color: #fff3df; font-family: ${FONT}; font-weight: 800; font-size: 1rem; }
${S} .gk-bugninja .gk-stat i { color: #ffc861; }
${S} .gk-bugninja .gk-stat b { font-variant-numeric: tabular-nums; }
${S} .gk-bugninja .bn-lives i { color: #a6f04a; transition: opacity 0.2s; }
${S} .gk-bugninja .bn-lives i.lost { color: #ff6a4d; opacity: 0.4; }
${S} .gk-bugninja .gk-canvas { cursor: crosshair !important; border: 3px solid #23130a; border-radius: 14px; box-shadow: 0 0 0 2px rgba(255, 200, 120, 0.22), 0 10px 26px rgba(0, 0, 0, 0.4); }
${S} .gk-bugninja .gk-hint { color: #efd9b4; }
${S} .gk-bugninja .gk-record { background: rgba(166, 240, 74, 0.14); border-color: #a6f04a; color: #d6ffa3; }
${S} .gk-bugninja .final-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.75rem; margin: 1.25rem 0; color: #fff3df; }
${S} .gk-bugninja .stat-item { display: flex; align-items: center; gap: 0.75rem; text-align: left; padding: 0.9rem 1rem; background: rgba(24, 10, 2, 0.5); border: 2px solid rgba(255, 200, 120, 0.35); border-radius: 14px; }
${S} .gk-bugninja .stat-item i { color: #ffc861; font-size: 1.3rem; }
${S} .gk-bugninja .stat-label { color: #efd9b4; opacity: 1; }
${S} .gk-bugninja .stat-value { color: #fff3df; font-family: ${FONT}; font-weight: 900; font-size: 1.5rem; }
${S} .gk-bugninja .rating { color: #b6f07a; font-family: ${FONT}; font-weight: 800; }
${S} .bn-overlay { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 1rem; pointer-events: none; }
${S} .bn-overlay[hidden] { display: none; }
${S} .bn-card { pointer-events: auto; display: flex; flex-direction: column; align-items: center; gap: 0.75rem; max-width: 340px; padding: 1.25rem 1.5rem; text-align: center; border-radius: 16px; color: #fff3df; background: linear-gradient(180deg, #5c381d, #3a2114); border: 3px solid #23130a; box-shadow: inset 0 0 0 2px rgba(255, 200, 120, 0.2), 0 10px 30px rgba(0, 0, 0, 0.45); }
${S} .bn-card > i { font-size: 1.8rem; color: #ffc861; }
${S} .bn-actions { display: flex; gap: 0.5rem; flex-wrap: wrap; justify-content: center; }
@media (max-width: 520px) {
    ${S} .gk-bugninja .game-start-screen { padding: 1rem 0.6rem; }
    ${S} .gk-over.gk-bugninja { width: 100%; margin: 0; }
    ${S} .gk-bugninja .btn-game-start { padding: 0.8rem 1.6rem; }
}
@media (prefers-reduced-motion: reduce) {
    ${S} .gk-bugninja button:hover, ${S} .gk-bugninja button:active { transform: none !important; }
}
`;

    class BugNinja {
        constructor(hub) {
            this.hub = hub;
            this.scoreManager = new HighScoreManager('bugNinja', 'higher');
            this.maxScore = SCORE_CAP;
            this.physics = null;
            this.sprites = null;
            this.token = null;
        }

        async start() {
            const K = root.GameKit;
            K.style(ID, CSS);
            this.matterPromise = K.loadMatter();
            this.matterPromise.catch(() => {});
            const screen = await K.startScreen(this, {
                title: 'Bug Ninja',
                icon: 'bug',
                description: 'Bugs are flying out of the backlog. Slice them before they reach production — but never touch <code>prod.db</code>.',
                howTo: [
                    '<strong>Slice:</strong> hold the mouse button and drag, or swipe with your finger.',
                    'Cut several bugs in one swipe for a combo bonus (2× +10, 3× +30, 4× +60…).',
                    'Bugs are worth 10, the small orange critical bugs 25.',
                    'Let 3 bugs escape and the release is over.',
                    'Slicing the red <code>prod.db</code> drops production — instant game over.'
                ]
            });
            if (!screen || this.hub.currentGame !== this) return;
            screen.querySelector('#gkStart').addEventListener('click', () => this.begin());
        }

        begin() {
            const K = root.GameKit;
            const token = this.token = {};
            const narrow = (root.innerWidth || 800) < 640;
            this.W = narrow ? 480 : 800;
            this.H = narrow ? 640 : 520;
            const st = K.stage(this, {
                title: 'Bug Ninja',
                icon: 'bug',
                width: this.W,
                height: this.H,
                hint: 'Hold the mouse button and drag, or swipe, to slice · never slice <code>prod.db</code>',
                hudHTML: `
                    <span class="gk-stat"><i class="fas fa-star"></i> <b data-bn="score">0</b></span>
                    <span class="gk-stat bn-lives" role="img" aria-label="${LIVES} lives">${'<i class="fas fa-bug"></i>'.repeat(LIVES)}</span>
                    <span class="gk-stat"><i class="fas fa-bolt"></i> Combo <b data-bn="combo">0</b></span>`
            });
            this.ctx = st.ctx;
            this.canvas = st.canvas;
            this.hudScore = st.hud.querySelector('[data-bn="score"]');
            this.hudCombo = st.hud.querySelector('[data-bn="combo"]');
            this.hudLivesBox = st.hud.querySelector('.bn-lives');
            this.hudLives = this.hudLivesBox.querySelectorAll('i');
            this.overlay = document.createElement('div');
            this.overlay.className = 'bn-overlay';
            st.body.appendChild(this.overlay);
            this.reduceMotion = K.reducedMotion();
            this.dpr = Math.min(2, root.devicePixelRatio || 1);
            this.dojo = paintDojo(this.W, this.H, this.dpr);
            this.resetRun();
            this.state = 'loading';
            K.track(this, () => this.destroyPhysics());
            K.input(this, this.canvas, { onPointer: (type, x, y, e) => this.onPointer(type, x, y, e) });
            K.loop(this, dt => this.update(dt), () => this.render());
            this.canvas.focus({ preventScroll: true });
            this.loadPhysics(token);
        }

        async loadPhysics(token) {
            this.showOverlay('<i class="fas fa-spinner fa-spin"></i><div>Loading physics engine…</div>');
            let Matter;
            try {
                Matter = await this.matterPromise;
            } catch (err) {
                if (this.token !== token) return;
                this.state = 'error';
                this.showOverlay(`
                    <i class="fas fa-plug"></i>
                    <div>Couldn't load the physics engine. Check your connection and try again.</div>
                    <div class="bn-actions">
                        <button type="button" class="btn btn-primary" data-bn="retry"><i class="fas fa-redo"></i> Retry</button>
                        <button type="button" class="btn btn-secondary" data-bn="back"><i class="fas fa-arrow-left"></i> Back to games</button>
                    </div>`);
                const retry = this.overlay.querySelector('[data-bn="retry"]');
                retry.addEventListener('click', () => {
                    this.matterPromise = root.GameKit.loadMatter();
                    this.matterPromise.catch(() => {});
                    this.state = 'loading';
                    this.loadPhysics(token);
                });
                this.overlay.querySelector('[data-bn="back"]').addEventListener('click', () => this.hub.backToMenu());
                retry.focus({ preventScroll: true });
                return;
            }
            if (this.token !== token) return;
            this.physics = new PhysicsWorld(Matter, 0.6 * this.H / 520);
            this.sprites = {};
            for (const kind of Object.keys(KINDS)) this.sprites[kind] = makeSprite(kind, this.dpr);
            this.overlay.hidden = true;
            this.state = 'playing';
        }

        destroyPhysics() {
            if (this.physics) this.physics.destroy();
            this.physics = null;
        }

        showOverlay(html) {
            this.overlay.innerHTML = `<div class="bn-card" role="status">${html}</div>`;
            this.overlay.hidden = false;
        }

        resetRun() {
            this.items = [];
            this.pending = [];
            this.score = 0;
            this.lives = LIVES;
            this.sliced = 0;
            this.bestCombo = 0;
            this.chain = 0;
            this.chainTimer = 0;
            this.chainX = 0;
            this.chainY = 0;
            this.time = 0;
            this.clock = 0;
            this.waveTimer = 0.8;
            this.bugCount = 0;
            this.halfCount = 0;
            this.flash = 0;
            this.shake = 0;
            this.endTimer = 0;
            this.reason = '';
            this.blade = false;
            this.pointerId = null;
            this.lastX = 0;
            this.lastY = 0;
            this.moveAt = 0;
            this.swooshAt = 0;
            this.swooshReady = true;
            this.trailX = new Float32Array(TRAIL);
            this.trailY = new Float32Array(TRAIL);
            this.trailT = new Float32Array(TRAIL).fill(-1);
            this.trailHead = 0;
            this.particles = [];
            for (let i = 0; i < MAX_PARTICLES; i++) this.particles.push({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, color: '#fff' });
            this.popups = [];
            for (let i = 0; i < MAX_POPUPS; i++) this.popups.push({ x: 0, y: 0, text: '', life: 0, color: '#fff', big: false });
            this.splats = [];
            for (let i = 0; i < MAX_SPLATS; i++) this.splats.push({ x: 0, y: 0, r: 0, life: 0, color: '#fff', drops: new Float32Array(SPLAT_DROPS * 3) });
            this.misses = [];
            for (let i = 0; i < LIVES; i++) this.misses.push({ x: 0, life: 0 });
            this.shown = { score: -1, combo: -1, lives: -1 };
            this.drawnScore = 0;
            this.scoreText = '0';
            this.scorePop = 0;
        }

        // ---------- input ----------
        // One finger (or the mouse) is the blade; other touches are ignored so the cut never jumps between fingers.
        onPointer(type, x, y, e) {
            const id = e ? e.pointerId : 0;
            if (type === 'down') {
                if (this.blade && id !== this.pointerId) return;
                this.blade = true;
                this.pointerId = id;
                this.lastX = x;
                this.lastY = y;
                this.moveAt = performance.now();
                this.swooshReady = true;
                this.pushTrail(x, y);
            } else if (type === 'move') {
                if (!this.blade || id !== this.pointerId) return;
                const dx = x - this.lastX, dy = y - this.lastY;
                const d2 = dx * dx + dy * dy;
                if (d2 < MIN_CUT * MIN_CUT) return;
                this.pushTrail(x, y);
                if (this.state === 'playing') {
                    this.swoosh(Math.sqrt(d2), x);
                    this.cut(this.lastX, this.lastY, x, y);
                }
                this.lastX = x;
                this.lastY = y;
            } else {
                if (id !== this.pointerId) return;
                this.blade = false;
                this.pointerId = null;
                this.endChain();
            }
        }

        // Fruit Ninja style: one swoosh each time the blade picks up speed, not on every move.
        swoosh(dist, x) {
            const now = performance.now();
            const speed = dist * 1000 / Math.max(8, now - this.moveAt);
            this.moveAt = now;
            if (speed < SWOOSH_REARM) {
                this.swooshReady = true;
            } else if (speed >= SWOOSH_SPEED && this.swooshReady && now - this.swooshAt >= SWOOSH_GAP) {
                this.swooshReady = false;
                this.swooshAt = now;
                root.GameKit.sfx('slice', { pitch: 0.9 + Math.random() * 0.2, pan: this.pan(x) });
            }
        }

        pan(x) {
            return Math.max(-1, Math.min(1, x / this.W * 2 - 1));
        }

        pushTrail(x, y) {
            this.trailHead = (this.trailHead + 1) % TRAIL;
            this.trailX[this.trailHead] = x;
            this.trailY[this.trailHead] = y;
            this.trailT[this.trailHead] = this.clock;
        }

        cut(ax, ay, bx, by) {
            for (let i = this.items.length - 1; i >= 0; i--) {
                const it = this.items[i];
                if (it.half) continue;
                const p = it.body.position;
                if (!segmentHitsCircle(ax, ay, bx, by, p.x, p.y, it.r * 0.9)) continue;
                this.split(it, i, ax, ay, bx, by);
                if (it.kind === 'prod') {
                    this.dropProd(p.x, p.y);
                    return;
                }
                this.score += KINDS[it.kind].points;
                this.sliced++;
                this.chain++;
                this.chainTimer = COMBO_WINDOW;
                this.chainX = p.x;
                this.chainY = p.y;
                root.GameKit.sfx('splat', { pitch: 0.9 + Math.random() * 0.2, pan: this.pan(p.x) });
            }
        }

        // Replace a whole body with two half bodies that fly apart along the cut normal.
        split(it, index, ax, ay, bx, by) {
            const M = this.physics.M;
            const body = it.body;
            const len = Math.hypot(bx - ax, by - ay) || 1;
            const dx = (bx - ax) / len, dy = (by - ay) / len;
            const nx = -dy, ny = dx;
            const cutAngle = Math.atan2(dy, dx) - body.angle;
            const k = KINDS[it.kind];
            const { x, y } = body.position;
            const vx = body.velocity.x, vy = body.velocity.y;
            this.physics.remove(body);
            this.items.splice(index, 1);
            this.bugCount--;
            for (let side = -1; side <= 1; side += 2) {
                while (this.halfCount >= MAX_HALVES) this.removeOldestHalf();
                const half = this.physics.circle(x, y, it.r * 0.5, BODY_OPTS);
                M.Body.setAngle(half, body.angle);
                M.Body.setVelocity(half, { x: vx * 0.6, y: Math.min(vy, 0) * 0.5 });
                M.Body.setAngularVelocity(half, side * (0.06 + Math.abs(body.angularVelocity)));
                this.physics.kick(half, nx * side * 2.4 + dx * 1.6, ny * side * 2.4 + dy * 1.6 - 1);
                this.items.push({ body: half, kind: it.kind, r: it.r, half: side, cut: cutAngle });
                this.halfCount++;
            }
            this.burst(x, y, k.goo, it.kind === 'prod' ? 28 : 12, it.kind === 'prod' ? 420 : 260);
            this.splat(x, y, it.r, k.goo);
        }

        removeOldestHalf() {
            for (let i = 0; i < this.items.length; i++) {
                if (this.items[i].half) {
                    this.physics.remove(this.items[i].body);
                    this.items.splice(i, 1);
                    this.halfCount--;
                    return;
                }
            }
            this.halfCount = 0;
        }

        dropProd(x, y) {
            for (let i = 0; i < this.items.length; i++) {
                const b = this.items[i].body;
                const dx = b.position.x - x, dy = b.position.y - y;
                const d = Math.max(30, Math.hypot(dx, dy));
                const f = Math.min(9, 1600 / d);
                this.physics.kick(b, dx / d * f, dy / d * f - 2);
            }
            root.GameKit.sfx('explode', { pan: this.pan(x) });
            this.endChain(true);
            this.popup(x, y - 20, 'You dropped prod', DOJO.danger, true);
            if (!this.reduceMotion) {
                this.flash = 1;
                this.shake = 0.45;
            }
            this.endRun('prod', 1.5);
        }

        endChain(quiet) {
            if (this.chain >= 2) {
                const bonus = comboBonus(this.chain);
                this.score += bonus;
                this.popup(this.chainX, this.chainY - 30, `${Math.min(this.chain, COMBO_MAX)}× COMBO +${bonus}`, '#ffd166', true);
                if (!quiet) root.GameKit.sfx(this.chain >= 4 ? 'levelUp' : 'coin', { pan: this.pan(this.chainX) });
            }
            if (this.chain > this.bestCombo) this.bestCombo = this.chain;
            this.chain = 0;
            this.chainTimer = 0;
        }

        endRun(reason, delay) {
            if (this.state !== 'playing') return;
            this.endChain();
            this.state = 'ending';
            this.reason = reason;
            this.endTimer = delay;
            this.blade = false;
        }

        finish() {
            this.state = 'done';
            const score = clampScore(this.score);
            const prod = this.reason === 'prod';
            root.GameKit.finish(this, {
                score,
                won: !prod && score >= 1000,
                title: prod ? 'You dropped prod' : 'Bugs reached production',
                stats: [
                    { icon: 'bug', label: 'Bugs sliced', value: this.sliced },
                    { icon: 'bolt', label: 'Best combo', value: this.bestCombo },
                    { icon: 'clock', label: 'Survived', value: `${Math.floor(this.time)}s` }
                ],
                rating: score >= 2000 ? '🥷 Principal Exterminator' : score >= 900 ? '🗡️ Senior Bug Hunter' : score >= 300 ? '🔍 QA Specialist' : '🐛 Junior Debugger'
            });
        }

        // ---------- simulation ----------
        update(dt) {
            this.clock += dt;
            this.updateFx(dt);
            if (!this.physics || this.state === 'done') return;
            if (this.state === 'playing') {
                this.time += dt;
                this.schedule(dt);
                if (this.chain && (this.chainTimer -= dt) <= 0) this.endChain();
            }
            this.physics.step(dt);
            this.sweep();
            if (this.state === 'ending' && (this.endTimer -= dt) <= 0) this.finish();
        }

        schedule(dt) {
            if ((this.waveTimer -= dt) <= 0) {
                const wave = planWave(this.time, Math.random);
                for (let i = 0; i < wave.length; i++) {
                    wave[i].delay += this.time;
                    this.pending.push(wave[i]);
                }
                this.waveTimer = difficulty(this.time).interval;
            }
            for (let i = this.pending.length - 1; i >= 0; i--) {
                const p = this.pending[i];
                if (p.delay > this.time) continue;
                this.pending[i] = this.pending[this.pending.length - 1];
                this.pending.pop();
                if (this.bugCount < MAX_BUGS) this.spawn(p);
            }
        }

        spawn(p) {
            const M = this.physics.M;
            const k = KINDS[p.kind];
            const x0 = p.x0 * this.W, y0 = this.H + k.r + 8;
            const v = tossVelocity(x0, y0, p.x1 * this.W, p.peak * this.H, this.physics.stepAccel);
            const body = this.physics.circle(x0, y0, k.r, BODY_OPTS);
            M.Body.setAngle(body, (Math.random() - 0.5) * 0.8);
            M.Body.setVelocity(body, { x: v.vx, y: v.vy });
            M.Body.setAngularVelocity(body, p.kind === 'prod' ? p.spin * 0.3 : p.spin);
            this.items.push({ body, kind: p.kind, r: k.r, half: 0, cut: 0 });
            this.bugCount++;
        }

        sweep() {
            for (let i = this.items.length - 1; i >= 0; i--) {
                const it = this.items[i];
                const p = it.body.position;
                const falling = it.body.velocity.y > 0;
                if (!((p.y - it.r > this.H + 20 && falling) || p.x < -120 || p.x > this.W + 120)) continue;
                this.physics.remove(it.body);
                this.items.splice(i, 1);
                if (it.half) {
                    this.halfCount--;
                    continue;
                }
                this.bugCount--;
                if (it.kind !== 'prod' && this.state === 'playing') this.miss(Math.max(16, Math.min(this.W - 16, p.x)));
            }
        }

        miss(x) {
            this.lives--;
            const m = this.misses[Math.max(0, this.lives)];
            m.x = x;
            m.life = 1.2;
            if (this.lives <= 0) this.endRun('missed', 1);
            else root.GameKit.sfx('lose', { pan: this.pan(x) });
        }

        // ---------- effects (pooled, no per-frame allocation) ----------
        burst(x, y, color, n, speed) {
            for (let i = 0; i < this.particles.length && n > 0; i++) {
                const p = this.particles[i];
                if (p.life > 0) continue;
                const a = Math.random() * TAU, s = speed * (0.35 + Math.random() * 0.65);
                p.x = x; p.y = y;
                p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s - 80;
                p.life = p.max = 0.5 + Math.random() * 0.4;
                p.size = 2 + Math.random() * 3;
                p.color = color;
                n--;
            }
        }

        splat(x, y, r, color) {
            let slot = this.splats[0];
            for (let i = 0; i < this.splats.length; i++) {
                if (this.splats[i].life < slot.life) slot = this.splats[i];
            }
            slot.x = x; slot.y = y; slot.r = r * 0.9; slot.life = SPLAT_LIFE; slot.color = color;
            for (let i = 0; i < SPLAT_DROPS * 3; i += 3) {
                const a = Math.random() * TAU, d = slot.r * (0.75 + Math.random() * 0.9);
                slot.drops[i] = Math.cos(a) * d;
                slot.drops[i + 1] = Math.sin(a) * d;
                slot.drops[i + 2] = slot.r * (0.1 + Math.random() * 0.22);
            }
        }

        popup(x, y, text, color, big) {
            let slot = this.popups[0];
            for (let i = 0; i < this.popups.length; i++) {
                if (this.popups[i].life < slot.life) slot = this.popups[i];
            }
            slot.x = Math.max(130, Math.min(this.W - 130, x));
            slot.y = Math.max(70, y);
            slot.text = text; slot.color = color; slot.big = big; slot.life = POPUP_LIFE;
        }

        updateFx(dt) {
            for (let i = 0; i < this.particles.length; i++) {
                const p = this.particles[i];
                if (p.life <= 0) continue;
                p.life -= dt;
                p.vy += 900 * dt;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
            }
            for (let i = 0; i < this.popups.length; i++) {
                const p = this.popups[i];
                if (p.life > 0) { p.life -= dt; p.y -= 28 * dt; }
            }
            for (let i = 0; i < this.splats.length; i++) if (this.splats[i].life > 0) this.splats[i].life -= dt;
            for (let i = 0; i < this.misses.length; i++) if (this.misses[i].life > 0) this.misses[i].life -= dt;
            if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.5);
            if (this.shake > 0) this.shake = Math.max(0, this.shake - dt);
            if (this.scorePop > 0) this.scorePop = Math.max(0, this.scorePop - dt);
        }

        // ---------- rendering ----------
        render() {
            const ctx = this.ctx;
            if (!ctx) return;
            const W = this.W, H = this.H;
            ctx.save();
            if (this.shake > 0) {
                ctx.translate((Math.random() - 0.5) * 16 * this.shake, (Math.random() - 0.5) * 16 * this.shake);
                ctx.fillStyle = DOJO.edge;
                ctx.fillRect(-20, -20, W + 40, H + 40);
            }
            ctx.drawImage(this.dojo, 0, 0, W, H);
            this.drawSplats(ctx);
            if (this.sprites) this.drawItems(ctx);
            this.drawParticles(ctx);
            this.drawTrail(ctx);
            this.drawPopups(ctx);
            this.drawMisses(ctx);

            if (this.state === 'playing' && this.time < 4) {
                ctx.globalAlpha = Math.min(1, 4 - this.time);
                ctx.font = F_INTRO;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.lineJoin = 'round';
                ctx.lineWidth = 5;
                ctx.strokeStyle = DOJO.ink;
                ctx.strokeText(INTRO, W / 2, H * 0.3);
                ctx.fillStyle = DOJO.text;
                ctx.fillText(INTRO, W / 2, H * 0.3);
                ctx.globalAlpha = 1;
            }
            ctx.restore();
            this.drawScore(ctx);
            if (this.flash > 0) {
                ctx.globalAlpha = this.flash * 0.7;
                ctx.fillStyle = DOJO.flash;
                ctx.fillRect(0, 0, W, H);
                ctx.globalAlpha = 1;
            }
            this.syncHud();
        }

        // Goo splats: a blob, streaks and droplets that pop in and fade on the planks.
        drawSplats(ctx) {
            for (let i = 0; i < this.splats.length; i++) {
                const s = this.splats[i];
                if (s.life <= 0) continue;
                const grow = this.reduceMotion ? 1 : Math.min(1, (SPLAT_LIFE - s.life) / 0.12);
                const k = 0.55 + 0.45 * grow;
                const r = s.r * 0.8 * k;
                const drops = s.drops;
                ctx.globalAlpha = Math.min(0.75, s.life * 0.45);
                ctx.strokeStyle = ctx.fillStyle = s.color;
                ctx.lineWidth = s.r * 0.14;
                ctx.lineCap = 'round';
                ctx.beginPath();
                for (let d = 0; d < SPLAT_DROPS * 3; d += 3) {
                    ctx.moveTo(s.x, s.y);
                    ctx.lineTo(s.x + drops[d] * k * 0.85, s.y + drops[d + 1] * k * 0.85);
                }
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(s.x + r, s.y);
                ctx.arc(s.x, s.y, r, 0, TAU);
                for (let d = 0; d < SPLAT_DROPS * 3; d += 3) {
                    const dx = s.x + drops[d] * k, dy = s.y + drops[d + 1] * k, dr = drops[d + 2];
                    ctx.moveTo(dx + dr, dy);
                    ctx.arc(dx, dy, dr, 0, TAU);
                }
                ctx.fill();
                ctx.globalAlpha *= 0.4;
                ctx.fillStyle = '#ffffff';
                ctx.beginPath();
                ctx.arc(s.x - r * 0.3, s.y - r * 0.3, r * 0.26, 0, TAU);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
        }

        drawItems(ctx) {
            for (let i = 0; i < this.items.length; i++) {
                const it = this.items[i];
                const b = it.body;
                const sp = this.sprites[it.kind];
                const s = sp.size;
                const live = !it.half && it.kind === 'prod';
                ctx.save();
                ctx.translate(b.position.x, b.position.y);
                if (live) {
                    ctx.strokeStyle = DOJO.danger;
                    ctx.globalAlpha = this.reduceMotion ? 0.6 : 0.45 + 0.3 * Math.sin(this.clock * 8);
                    ctx.lineWidth = 3;
                    ctx.beginPath();
                    ctx.arc(0, 0, it.r * 1.3, 0, TAU);
                    ctx.stroke();
                    ctx.globalAlpha = 1;
                    ctx.font = F_LABEL;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'top';
                    ctx.lineJoin = 'round';
                    ctx.lineWidth = 4;
                    ctx.strokeStyle = DOJO.ink;
                    ctx.strokeText('prod.db', 0, it.r * 1.38);
                    ctx.fillStyle = DOJO.dangerSoft;
                    ctx.fillText('prod.db', 0, it.r * 1.38);
                }
                ctx.rotate(b.angle);
                if (it.half) {
                    ctx.rotate(it.cut);
                    ctx.beginPath();
                    ctx.rect(-s, it.half > 0 ? 0 : -s, s * 2, s);
                    ctx.clip();
                    ctx.fillStyle = KINDS[it.kind].goo;
                    ctx.fillRect(-it.r * 0.6, -1.5, it.r * 1.2, 3);
                    ctx.rotate(-it.cut);
                }
                ctx.drawImage(sp.canvas, -s / 2, -s / 2, s, s);
                if (live) this.drawSpark(ctx, it.r);
                ctx.restore();
            }
        }

        // Lit fuse on prod.db (body-local coordinates); steady glow when motion is reduced.
        drawSpark(ctx, r) {
            const still = this.reduceMotion;
            const t = this.clock;
            const x = r * FUSE_X, y = r * FUSE_Y;
            const s = r * 0.15 * (still ? 1 : 0.8 + 0.2 * Math.sin(t * 37) + 0.12 * Math.sin(t * 23));
            ctx.fillStyle = 'rgba(255, 150, 40, 0.45)';
            ctx.beginPath(); ctx.arc(x, y, s * 2, 0, TAU); ctx.fill();
            ctx.fillStyle = '#ffd84d';
            ctx.beginPath(); ctx.arc(x, y, s, 0, TAU); ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.arc(x, y, s * 0.45, 0, TAU); ctx.fill();
            if (still) return;
            ctx.strokeStyle = '#ffe9a0';
            ctx.lineWidth = 1.5;
            ctx.lineCap = 'round';
            ctx.beginPath();
            for (let k = 0; k < 4; k++) {
                const a = t * 9 + k * TAU / 4;
                const c = Math.cos(a), sn = Math.sin(a);
                ctx.moveTo(x + c * s * 1.3, y + sn * s * 1.3);
                ctx.lineTo(x + c * s * 2.7, y + sn * s * 2.7);
            }
            ctx.stroke();
        }

        drawParticles(ctx) {
            for (let i = 0; i < this.particles.length; i++) {
                const p = this.particles[i];
                if (p.life <= 0) continue;
                ctx.globalAlpha = p.life / p.max;
                ctx.fillStyle = p.color;
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.size * 0.6, 0, TAU);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
        }

        // Blade: additive cyan glow under a white core, both tapering with age.
        drawTrail(ctx) {
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            for (let pass = 0; pass < 2; pass++) {
                const styles = pass ? BLADE_CORE : BLADE_GLOW;
                ctx.globalCompositeOperation = pass ? 'source-over' : 'lighter';
                let prev = -1;
                for (let n = 1; n <= TRAIL; n++) {
                    const i = (this.trailHead + n) % TRAIL;
                    const age = this.clock - this.trailT[i];
                    if (this.trailT[i] < 0 || age > TRAIL_LIFE) { prev = -1; continue; }
                    if (prev >= 0) {
                        const f = 1 - age / TRAIL_LIFE;
                        ctx.strokeStyle = styles[Math.round(f * BLADE_STEPS)];
                        ctx.lineWidth = pass ? 0.5 + f * 5 : 3 + f * 16;
                        ctx.beginPath();
                        ctx.moveTo(this.trailX[prev], this.trailY[prev]);
                        ctx.lineTo(this.trailX[i], this.trailY[i]);
                        ctx.stroke();
                    }
                    prev = i;
                }
            }
            ctx.globalCompositeOperation = 'source-over';
        }

        drawPopups(ctx) {
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineJoin = 'round';
            ctx.strokeStyle = DOJO.ink;
            for (let i = 0; i < this.popups.length; i++) {
                const p = this.popups[i];
                if (p.life <= 0) continue;
                const age = POPUP_LIFE - p.life;
                const pop = p.big && !this.reduceMotion && age < 0.18 ? 1 + (0.18 - age) * 3 : 1;
                ctx.globalAlpha = Math.min(1, p.life * 2);
                ctx.font = p.big ? F_POP_BIG : F_POP;
                ctx.lineWidth = p.big ? 7 : 5;
                ctx.save();
                ctx.translate(p.x, p.y);
                if (pop !== 1) ctx.scale(pop, pop);
                ctx.strokeText(p.text, 0, 0);
                ctx.fillStyle = p.color;
                ctx.fillText(p.text, 0, 0);
                ctx.restore();
            }
            ctx.globalAlpha = 1;
        }

        drawMisses(ctx) {
            const y = this.H - 26;
            ctx.lineCap = 'round';
            for (let pass = 0; pass < 2; pass++) {
                ctx.strokeStyle = pass ? DOJO.danger : DOJO.ink;
                ctx.lineWidth = pass ? 4 : 8;
                for (let i = 0; i < this.misses.length; i++) {
                    const m = this.misses[i];
                    if (m.life <= 0) continue;
                    ctx.globalAlpha = Math.min(1, m.life);
                    cross(ctx, m.x, y, 10);
                }
            }
            ctx.globalAlpha = 1;
        }

        // Big rounded score (top-left, pops on change) and strike marks for escaped bugs (top-right).
        drawScore(ctx) {
            const score = clampScore(this.score);
            if (score !== this.drawnScore) {
                this.drawnScore = score;
                this.scoreText = String(score);
                this.scorePop = SCORE_POP;
            }
            const icon = this.sprites && this.sprites.bug;
            if (icon) ctx.drawImage(icon.canvas, 12, 26, 40, 40);
            ctx.save();
            ctx.translate(icon ? 58 : 20, 48);
            const pop = this.reduceMotion ? 0 : this.scorePop / SCORE_POP;
            if (pop > 0) ctx.scale(1 + pop * 0.3, 1 + pop * 0.3);
            ctx.font = F_SCORE;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 8;
            ctx.strokeStyle = DOJO.ink;
            ctx.strokeText(this.scoreText, 0, 0);
            ctx.fillStyle = DOJO.gold;
            ctx.fillText(this.scoreText, 0, 0);
            ctx.restore();
            const lost = LIVES - Math.max(0, this.lives);
            ctx.lineCap = 'round';
            for (let pass = 0; pass < 2; pass++) {
                ctx.lineWidth = pass ? 5 : 10;
                for (let i = 0; i < LIVES; i++) {
                    ctx.strokeStyle = pass ? (i < lost ? DOJO.danger : DOJO.idle) : DOJO.ink;
                    cross(ctx, this.W - 26 - (LIVES - 1 - i) * 36, 46, 8 + i * 2);
                }
            }
        }

        syncHud() {
            const score = clampScore(this.score);
            if (this.shown.score !== score && this.hudScore) this.hudScore.textContent = this.shown.score = score;
            const combo = Math.max(this.bestCombo, this.chain);
            if (this.shown.combo !== combo && this.hudCombo) this.hudCombo.textContent = this.shown.combo = combo;
            if (this.shown.lives !== this.lives && this.hudLives) {
                this.shown.lives = this.lives;
                for (let i = 0; i < this.hudLives.length; i++) this.hudLives[i].classList.toggle('lost', i >= this.lives);
                this.hudLivesBox.setAttribute('aria-label', `${Math.max(0, this.lives)} lives`);
            }
        }

        cleanup() {
            this.token = null;
            this.state = 'done';
            if (root.GameKit) root.GameKit.dispose(this);
            this.destroyPhysics();
            this.sprites = null;
            this.dojo = null;
            this.items = [];
            this.pending = [];
            this.overlay = null;
            this.ctx = null;
        }
    }

    const BODY_OPTS = { frictionAir: 0, collisionFilter: { group: 0, category: 0x0001, mask: 0 } };

    const api = { segmentHitsCircle, comboBonus, clampScore, difficulty, planWave, tossVelocity, PhysicsWorld, SCORE_CAP, KINDS };
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root.GameKit) root.GameKit.register(ID, BugNinja);
})(typeof window !== 'undefined' ? window : globalThis);
