// Snake — the classic, kept pure, drawn as a monochrome phone LCD.
(function () {
    'use strict';

    const COLS = 20;
    const ROWS = 20;
    const CELL = 20;
    const W = COLS * CELL;
    const H = ROWS * CELL;
    const POINTS = 10;
    const START_MS = 140;
    const MIN_MS = 70;
    const STEP_MS = 2;
    const DX = [0, 1, 0, -1];
    const DY = [-1, 0, 1, 0];
    const DIR_KEYS = {
        ArrowUp: 0, KeyW: 0, w: 0, W: 0,
        ArrowRight: 1, KeyD: 1, d: 1, D: 1,
        ArrowDown: 2, KeyS: 2, s: 2, S: 2,
        ArrowLeft: 3, KeyA: 3, a: 3, A: 3
    };
    const SWIPE_DIRS = { up: 0, right: 1, down: 2, left: 3 };
    // LCD layout: everything sits on a 4px dot grid (a cell is 5×5 dots); a status bar holds the digits.
    const DOT = 4;
    const INSET = DOT;
    const PAD = 8;
    const BAR = 44;
    const FX = PAD;
    const FY = BAR;
    const CW = W + PAD * 2;
    const CH = BAR + H + PAD;

    // ---------- Pure rules (no DOM) ----------
    // The body is a ring buffer of cell indices (tail .. head) plus an occupancy grid,
    // so a step is O(1) and nothing is allocated while playing.
    const Logic = {
        COLS, ROWS, POINTS,

        interval(eaten) {
            return Math.max(MIN_MS, START_MS - STEP_MS * eaten);
        },

        create(cols = COLS, rows = ROWS, rand = Math.random) {
            const n = cols * rows;
            const s = {
                cols, rows, n,
                body: new Int16Array(n),
                occ: new Uint8Array(n),
                tail: 0,
                len: 0,
                dir: 1,
                queue: new Int8Array(2),
                qLen: 0,
                food: -1,
                alive: true,
                won: false,
                eaten: 0,
                score: 0
            };
            const y = rows >> 1;
            const x0 = (cols >> 1) - 2;
            for (let i = 0; i < 3; i++) {
                const c = y * cols + x0 + i;
                s.body[i] = c;
                s.occ[c] = 1;
            }
            s.len = 3;
            Logic.placeFood(s, rand);
            return s;
        },

        head(s) {
            return s.body[(s.tail + s.len - 1) % s.n];
        },

        placeFood(s, rand) {
            const free = s.n - s.len;
            s.food = -1;
            if (free <= 0) return -1;
            let k = Math.floor(rand() * free);
            for (let c = 0; c < s.n; c++) {
                if (s.occ[c]) continue;
                if (k-- === 0) {
                    s.food = c;
                    break;
                }
            }
            return s.food;
        },

        // Queue up to two turns so quick double-taps register; never reverse into yourself.
        turn(s, d) {
            const last = s.qLen ? s.queue[s.qLen - 1] : s.dir;
            if (!s.alive || s.qLen >= 2 || d === last || d === (last + 2) % 4) return false;
            s.queue[s.qLen++] = d;
            return true;
        },

        // Returns 'move' | 'eat' | 'win' | 'wall' | 'self' | 'dead'.
        step(s, rand = Math.random) {
            if (!s.alive) return 'dead';
            if (s.qLen) {
                s.dir = s.queue[0];
                s.queue[0] = s.queue[1];
                s.qLen--;
            }
            const head = Logic.head(s);
            const x = (head % s.cols) + DX[s.dir];
            const y = ((head / s.cols) | 0) + DY[s.dir];
            if (x < 0 || y < 0 || x >= s.cols || y >= s.rows) {
                s.alive = false;
                return 'wall';
            }
            const next = y * s.cols + x;
            const eating = next === s.food;
            const tailCell = s.body[s.tail];
            // Moving into the cell the tail is leaving is fine, unless the snake grows this step.
            if (s.occ[next] && (eating || next !== tailCell)) {
                s.alive = false;
                return 'self';
            }
            if (!eating) {
                s.occ[tailCell] = 0;
                s.tail = (s.tail + 1) % s.n;
                s.len--;
            }
            s.body[(s.tail + s.len) % s.n] = next;
            s.len++;
            s.occ[next] = 1;
            if (!eating) return 'move';
            s.eaten++;
            s.score += POINTS;
            if (s.len === s.n) {
                s.won = true;
                s.alive = false;
                s.food = -1;
                return 'win';
            }
            Logic.placeFood(s, rand);
            return 'eat';
        }
    };

    // panel = LCD glass, on = lit pixel, off = unlit-pixel tint, gap = pixel separation, ghost = slow-LCD trail.
    const LCD = { panel: '#c5d1a4', on: '#1f2a14', off: 'rgba(31,42,20,0.08)', gap: 'rgba(197,209,164,0.6)', ghost: 'rgba(31,42,20,0.3)' };
    const GHOST_S = 0.12;
    const EYE_X = [0, 2, 2, 0];
    const EYE_Y = [0, 0, 2, 2];
    const MSG_FONT = 'bold 15px "Share Tech Mono", ui-monospace, monospace';
    // 3×5 pixel font, rows top to bottom.
    const GLYPHS = [
        '111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001',
        '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111'
    ];
    const GLYPH_H = '101101111101101';
    const GLYPH_I = '111010010010111';

    function drawGlyph(ctx, bits, x, y) {
        for (let i = 0; i < 15; i++) {
            if (bits.charCodeAt(i) === 49) ctx.rect(x + (i % 3) * DOT, y + ((i / 3) | 0) * DOT, DOT, DOT);
        }
    }

    function drawNumber(ctx, value, x, y) {
        let v = Math.min(9999, Math.max(0, value | 0));
        for (let k = 3; k >= 0; k--) {
            drawGlyph(ctx, GLYPHS[v % 10], x + k * DOT * 4, y);
            v = (v / 10) | 0;
        }
    }

    // One-dot gaps between LCD pixels, built once and reused every frame.
    let gridPath = null;
    function lcdGrid() {
        if (gridPath) return gridPath;
        gridPath = new Path2D();
        for (let x = DOT - 1; x < CW; x += DOT) gridPath.rect(x, 0, 1, CH);
        for (let y = DOT - 1; y < CH; y += DOT) gridPath.rect(0, y, CW, 1);
        return gridPath;
    }

    class Snake {
        constructor(hub) {
            this.hub = hub;
            this.maxScore = 10000;
            this.scoreManager = new HighScoreManager('snake', 'higher');
        }

        async start() {
            const root = await GameKit.startScreen(this, {
                title: 'Snake',
                icon: 'worm',
                description: 'The original, untouched: eat, grow, and don\'t run into the walls or yourself.',
                howTo: [
                    'Steer with the <kbd>arrow keys</kbd> or <kbd>WASD</kbd>. On touch screens, swipe on the board or use the pad.',
                    `Every snack is worth ${POINTS} points and makes the snake a little faster.`,
                    '<kbd>P</kbd> or <kbd>Space</kbd> pauses. Switching tabs pauses too.'
                ]
            });
            if (!root) return;
            root.querySelector('#gkStart').addEventListener('click', () => this.play());
        }

        play() {
            this.state = Logic.create();
            this.phase = 'ready';
            this.acc = 0;
            this.elapsed = 0;
            this.ghost = -1;
            this.ghostAge = GHOST_S;
            this.swiped = false;
            this.downX = 0;
            this.downY = 0;
            const local = this.scoreManager.getLocalHighScore();
            this.best = local ? local.score : 0;
            this.coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
            this.readyText = this.coarse ? 'Swipe or use the pad to start' : 'Press an arrow key to start';
            this.pausedText = this.coarse ? 'Paused · tap to resume' : 'Paused · press P to resume';
            this.readyLabel = this.readyText.toUpperCase();
            this.pausedLabel = this.pausedText.toUpperCase();

            const st = GameKit.stage(this, {
                title: 'Snake',
                icon: 'worm',
                width: CW,
                height: CH,
                hudHTML: `
                    <span class="gk-stat"><i class="fas fa-star"></i> <b data-sn="score">0</b></span>
                    <span class="gk-stat"><i class="fas fa-trophy"></i> Best <b data-sn="best">${this.best}</b></span>
                    <span class="gk-stat"><i class="fas fa-ruler-horizontal"></i> Length <b data-sn="len">3</b></span>`,
                hint: this.coarse
                    ? 'Swipe on the board or use the pad. Tap the board to pause or resume.'
                    : 'Arrow keys / WASD to steer · P or Space to pause'
            });
            this.ctx = st.ctx;
            // Phone body around the LCD; the kit keeps sizing the canvas from .gk-stage.
            const phone = document.createElement('div');
            phone.className = 'sn-phone';
            phone.innerHTML = `
                <span class="sn-speaker" aria-hidden="true"></span>
                <div class="sn-screen"></div>
                <div class="snake-pad" role="group" aria-label="Direction pad">
                    <button type="button" data-dir="0" aria-label="Up"><i class="fas fa-chevron-up"></i></button>
                    <button type="button" data-dir="3" aria-label="Left"><i class="fas fa-chevron-left"></i></button>
                    <button type="button" data-dir="1" aria-label="Right"><i class="fas fa-chevron-right"></i></button>
                    <button type="button" data-dir="2" aria-label="Down"><i class="fas fa-chevron-down"></i></button>
                </div>`;
            st.body.appendChild(phone);
            phone.querySelector('.sn-screen').appendChild(st.canvas);
            const pad = phone.querySelector('.snake-pad');
            const onPad = event => {
                const btn = event.target.closest('[data-dir]');
                if (!btn) return;
                event.preventDefault();
                this.steer(Number(btn.dataset.dir));
            };
            pad.addEventListener('pointerdown', onPad);
            pad.addEventListener('click', onPad);
            this.hud = {
                score: st.hud.querySelector('[data-sn="score"]'),
                best: st.hud.querySelector('[data-sn="best"]'),
                len: st.hud.querySelector('[data-sn="len"]')
            };

            GameKit.input(this, st.canvas, {
                onKey: (e, down) => { if (down) this.onKey(e); },
                onPointer: (type, x, y) => {
                    if (type === 'down') {
                        this.swiped = false;
                        this.downX = x;
                        this.downY = y;
                    } else if (type === 'up' && !this.swiped && Math.abs(x - this.downX) + Math.abs(y - this.downY) < 10) {
                        this.onTap();
                    }
                },
                onSwipe: dir => {
                    this.swiped = true;
                    this.steer(SWIPE_DIRS[dir]);
                }
            });
            st.onResize = () => this.render(0);
            GameKit.loop(this, dt => this.update(dt), t => this.render(t));
            st.canvas.focus({ preventScroll: true });
        }

        onKey(e) {
            const d = DIR_KEYS[e.code] ?? DIR_KEYS[e.key];
            if (d !== undefined) {
                e.preventDefault();
                this.steer(d);
            } else if (e.key === ' ' || e.key === 'p' || e.key === 'P') {
                this.togglePause();
            }
        }

        onTap() {
            if (this.phase === 'ready' || this.phase === 'paused') this.phase = 'playing';
            else if (this.phase === 'playing' && this.coarse) this.phase = 'paused';
        }

        togglePause() {
            if (this.phase === 'playing') this.phase = 'paused';
            else if (this.phase === 'paused' || this.phase === 'ready') this.phase = 'playing';
        }

        steer(d) {
            if (this.phase === 'dead') return;
            if (this.phase !== 'playing') this.phase = 'playing';
            Logic.turn(this.state, d);
        }

        update(dt) {
            if (this.phase !== 'playing') return;
            this.elapsed += dt;
            this.ghostAge += dt;
            this.acc += dt * 1000;
            const interval = Logic.interval(this.state.eaten);
            if (this.acc < interval) return;
            this.acc -= interval;
            const vacated = this.state.body[this.state.tail];
            const result = Logic.step(this.state);
            if (result === 'move') {
                this.ghost = vacated;
                this.ghostAge = 0;
            } else if (result === 'eat') {
                GameKit.sfx('eat');
                this.updateHud();
            } else if (result === 'win') this.end(true);
            else if (result === 'wall' || result === 'self') this.end(false);
        }

        updateHud() {
            const s = this.state;
            this.hud.score.textContent = s.score;
            this.hud.len.textContent = s.len;
            if (s.score > this.best) this.hud.best.textContent = s.score;
        }

        end(won) {
            this.phase = 'dead';
            this.updateHud();
            const s = this.state;
            const seconds = Math.round(this.elapsed);
            GameKit.after(this, won ? 400 : 750, () => {
                GameKit.finish(this, {
                    score: s.score,
                    won,
                    title: won ? 'Board cleared!' : 'Game over',
                    stats: [
                        { icon: 'apple-whole', label: 'Snacks', value: s.eaten },
                        { icon: 'ruler-horizontal', label: 'Length', value: s.len },
                        { icon: 'clock', label: 'Time', value: `${seconds}s` }
                    ],
                    rating: won ? 'Every cell filled. Flawless.'
                        : s.score >= 500 ? 'Serpent senior engineer.'
                            : s.score >= 200 ? 'Solid run!'
                                : 'Warm-up done. Go again?'
                });
            });
        }

        render(t) {
            const ctx = this.ctx;
            const s = this.state;
            if (!ctx || !s) return;
            const skin = LCD;

            ctx.fillStyle = skin.panel;
            ctx.fillRect(0, 0, CW, CH);
            ctx.fillStyle = skin.off;
            ctx.fillRect(0, 0, CW, CH);

            ctx.fillStyle = skin.on;
            ctx.beginPath();
            // Field frame (one dot thick, outside the playable area) and the status-bar digits.
            ctx.rect(FX - DOT, FY - DOT, W + DOT * 2, DOT);
            ctx.rect(FX - DOT, FY + H, W + DOT * 2, DOT);
            ctx.rect(FX - DOT, FY, DOT, H);
            ctx.rect(FX + W, FY, DOT, H);
            drawNumber(ctx, s.score, 12, 12);
            drawGlyph(ctx, GLYPH_H, 308, 12);
            drawGlyph(ctx, GLYPH_I, 324, 12);
            drawNumber(ctx, s.score > this.best ? s.score : this.best, 344, 12);
            if (s.food >= 0) {
                const fx = FX + (s.food % COLS) * CELL;
                const fy = FY + ((s.food / COLS) | 0) * CELL;
                ctx.rect(fx + DOT * 2, fy + DOT, DOT, DOT * 3);
                ctx.rect(fx + DOT, fy + DOT * 2, DOT * 3, DOT);
            }
            ctx.fill();

            if (this.ghost >= 0 && this.ghostAge < GHOST_S) {
                ctx.globalAlpha = 1 - this.ghostAge / GHOST_S;
                ctx.fillStyle = skin.ghost;
                ctx.fillRect(FX + (this.ghost % COLS) * CELL + INSET, FY + ((this.ghost / COLS) | 0) * CELL + INSET, CELL - 2 * INSET, CELL - 2 * INSET);
                ctx.globalAlpha = 1;
            }
            const crashed = this.phase === 'dead' && !s.won;
            const blinkOff = crashed && !GameKit.reducedMotion() && ((t * 4) | 0) % 2 === 1;
            if (!blinkOff) this.drawSnake(ctx, skin, crashed);

            ctx.fillStyle = skin.gap;
            ctx.fill(lcdGrid());

            if (this.phase === 'ready' || this.phase === 'paused') {
                const bx = FX + DOT * 4;
                const by = FY + H / 2 - DOT * 6;
                const bw = W - DOT * 8;
                const bh = DOT * 12;
                ctx.fillStyle = skin.panel;
                ctx.fillRect(bx, by, bw, bh);
                ctx.fillStyle = skin.on;
                ctx.beginPath();
                ctx.rect(bx, by, bw, DOT);
                ctx.rect(bx, by + bh - DOT, bw, DOT);
                ctx.rect(bx, by, DOT, bh);
                ctx.rect(bx + bw - DOT, by, DOT, bh);
                ctx.fill();
                ctx.font = MSG_FONT;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(this.phase === 'ready' ? this.readyLabel : this.pausedLabel, FX + W / 2, by + bh / 2);
            }
        }

        drawSnake(ctx, skin, crashed) {
            const s = this.state;
            const size = CELL - 2 * INSET;
            let px = -1;
            let py = 0;
            ctx.fillStyle = skin.on;
            ctx.beginPath();
            for (let i = 0; i < s.len; i++) {
                const c = s.body[(s.tail + i) % s.n];
                const x = FX + (c % COLS) * CELL;
                const y = FY + ((c / COLS) | 0) * CELL;
                if (px < 0) {
                    ctx.rect(x + INSET, y + INSET, size, size);
                } else {
                    // Bridge to the previous segment so the body reads as one continuous band of pixels.
                    ctx.rect((x < px ? x : px) + INSET, (y < py ? y : py) + INSET,
                        (x > px ? x - px : px - x) + size, (y > py ? y - py : py - y) + size);
                }
                px = x;
                py = y;
            }
            ctx.fill();
            const head = Logic.head(s);
            const hx = FX + (head % COLS) * CELL + INSET;
            const hy = FY + ((head / COLS) | 0) * CELL + INSET;
            ctx.fillStyle = skin.panel;
            if (crashed) {
                // Unlit edge dots turn the 3×3 head into an X.
                ctx.fillRect(hx + DOT, hy, DOT, DOT);
                ctx.fillRect(hx, hy + DOT, DOT, DOT);
                ctx.fillRect(hx + DOT * 2, hy + DOT, DOT, DOT);
                ctx.fillRect(hx + DOT, hy + DOT * 2, DOT, DOT);
            } else {
                ctx.fillRect(hx + EYE_X[s.dir] * DOT, hy + EYE_Y[s.dir] * DOT, DOT, DOT);
            }
        }

        cleanup() {
            this.phase = 'dead';
            GameKit.dispose(this);
        }
    }

    Snake.Logic = Logic;

    GameKit.style('snake', `
        #typingGame .gk-snake {
            --sn-mono: 'Share Tech Mono', ui-monospace, 'Cascadia Mono', Consolas, monospace;
            --sn-lcd: #c5d1a4; --sn-lcd-ink: #1f2a14; --sn-lcd-edge: #8e9c6c; --sn-frame: #23272d;
            --sn-body: linear-gradient(160deg, #3d424a 0%, #262a30 55%, #1b1e23 100%); --sn-body-edge: #4b525c;
            --sn-key: #31363d; --sn-key-text: #eef1f5; --sn-key-edge: #555c66; --sn-title: #b5dc7f; --sn-focus: #9fe870;
            --sn-bezel: 14px;
        }
        body.light-theme #typingGame .gk-snake {
            --sn-body: linear-gradient(160deg, #f6f7f9 0%, #dde1e6 60%, #c6cbd3 100%); --sn-body-edge: #a3aab4;
            --sn-key: #ffffff; --sn-key-text: #1f242b; --sn-key-edge: #98a0ab; --sn-title: #3f5f1c; --sn-focus: #1f5fd1;
        }
        #typingGame .gk-snake .game-header h3, #typingGame .gk-snake .game-start-screen h4, #typingGame .gk-snake.gk-over h2 {
            font-family: var(--sn-mono); letter-spacing: 2px; text-transform: uppercase;
        }
        #typingGame .gk-snake .game-header h3, #typingGame .gk-snake .game-header h3 i { color: var(--sn-title); }
        #typingGame .gk-snake .game-icon-large {
            display: inline-flex; align-items: center; justify-content: center; width: 6rem; height: 6rem; font-size: 3rem;
            border-radius: 14px; color: var(--sn-lcd-ink); background: var(--sn-lcd); border: 6px solid var(--sn-frame);
            box-shadow: inset 0 0 0 2px var(--sn-lcd-edge), 0 6px 16px rgba(0, 0, 0, 0.3); animation: none;
        }
        #typingGame .gk-snake .highscore-preview {
            background: var(--sn-lcd); border: 6px solid var(--sn-frame); border-radius: 12px; box-shadow: inset 0 3px 10px rgba(0, 0, 0, 0.25);
        }
        #typingGame .gk-snake .score-preview-item { background: transparent; border: 2px solid rgba(31, 42, 20, 0.45); border-radius: 6px; }
        #typingGame .gk-snake .score-preview-icon, #typingGame .gk-snake .score-preview-label, #typingGame .gk-snake .score-preview-value,
        #typingGame .gk-snake .score-preview-name, #typingGame .gk-snake .score-preview-empty { color: var(--sn-lcd-ink); opacity: 1; }
        #typingGame .gk-snake .score-preview-value, #typingGame .gk-snake .score-preview-empty p { font-family: var(--sn-mono); }
        #typingGame .gk-snake .score-preview-empty p { text-transform: uppercase; letter-spacing: 1px; }
        #typingGame .gk-snake .score-preview-empty i { opacity: 0.55; }
        #typingGame .gk-snake .btn-view-leaderboard {
            background: var(--sn-key); color: var(--sn-key-text); border: 1px solid var(--sn-key-edge); border-radius: 14px;
            font-family: var(--sn-mono); min-height: 44px; box-shadow: 0 2px 0 rgba(0, 0, 0, 0.3);
        }
        #typingGame .gk-snake .btn-view-leaderboard:hover {
            background: var(--sn-key); color: var(--sn-key-text); border-color: var(--sn-focus); box-shadow: 0 2px 0 rgba(0, 0, 0, 0.3);
        }
        #typingGame .gk-snake .btn-game-start, #typingGame .gk-snake .play-again-btn {
            background: var(--sn-lcd); color: var(--sn-lcd-ink); border: 3px solid var(--sn-frame); border-radius: 14px;
            font-family: var(--sn-mono); letter-spacing: 1px; min-height: 44px; box-shadow: 0 4px 0 var(--sn-frame);
        }
        #typingGame .gk-snake .btn-secondary {
            background: var(--sn-key); color: var(--sn-key-text); border: 1px solid var(--sn-key-edge); border-radius: 14px; min-height: 44px;
        }
        #typingGame .gk-snake button:focus-visible, #typingGame .gk-snake .gk-canvas:focus-visible {
            outline: 3px solid var(--sn-focus); outline-offset: 3px;
        }
        #typingGame .gk-snake .gk-hud {
            position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; border: 0;
            overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap;
        }
        #typingGame .gk-snake .gk-stage { width: auto; margin: 0 calc(var(--sn-bezel) + 1px); }
        #typingGame .gk-snake .sn-phone {
            position: relative; flex: none; display: flex; flex-direction: column; align-items: center;
            padding: 30px var(--sn-bezel) var(--sn-bezel); border-radius: 26px 26px 34px 34px;
            background: var(--sn-body); border: 1px solid var(--sn-body-edge);
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), inset 0 -3px 8px rgba(0, 0, 0, 0.3), 0 12px 28px rgba(0, 0, 0, 0.35);
        }
        #typingGame .gk-snake .sn-speaker {
            position: absolute; top: 12px; left: 50%; width: 64px; height: 6px; margin-left: -32px; border-radius: 3px;
            background: repeating-linear-gradient(90deg, #0d0f12 0 4px, transparent 4px 7px); opacity: 0.75;
        }
        #typingGame .gk-snake .sn-screen {
            position: relative; line-height: 0; border-radius: 6px;
            box-shadow: 0 0 0 3px #101215, 0 0 0 4px rgba(255, 255, 255, 0.1);
        }
        #typingGame .gk-snake .sn-screen::after {
            content: ''; position: absolute; inset: 0; border-radius: 6px; pointer-events: none;
            background: linear-gradient(125deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0) 38%);
            box-shadow: inset 0 3px 10px rgba(0, 0, 0, 0.28);
        }
        #typingGame .gk-snake .gk-canvas { border: 0; border-radius: 6px; }
        #typingGame .gk-snake .snake-pad {
            display: none; grid-template-columns: repeat(3, 3.4rem); grid-template-rows: repeat(2, 3.1rem);
            gap: 0.45rem; justify-content: center; margin: 14px auto 2px; touch-action: manipulation;
        }
        #typingGame .gk-snake .snake-pad button {
            border-radius: 14px 14px 18px 18px; border: 1px solid var(--sn-key-edge); background: var(--sn-key); color: var(--sn-key-text);
            font-size: 1.15rem; cursor: pointer; -webkit-tap-highlight-color: transparent;
            box-shadow: 0 3px 0 rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.12);
        }
        #typingGame .gk-snake .snake-pad button:active { transform: translateY(2px); box-shadow: 0 1px 0 rgba(0, 0, 0, 0.35); }
        #typingGame .gk-snake .snake-pad [data-dir="0"] { grid-column: 2; grid-row: 1; }
        #typingGame .gk-snake .snake-pad [data-dir="3"] { grid-column: 1; grid-row: 2; }
        #typingGame .gk-snake .snake-pad [data-dir="2"] { grid-column: 2; grid-row: 2; }
        #typingGame .gk-snake .snake-pad [data-dir="1"] { grid-column: 3; grid-row: 2; }
        #typingGame .gk-snake .final-stats {
            display: flex; flex-wrap: wrap; justify-content: center; gap: 0.5rem; max-width: 560px; margin: 1rem auto; padding: 0.9rem;
            border-radius: 12px; background: var(--sn-lcd); border: 8px solid var(--sn-frame); box-shadow: inset 0 3px 10px rgba(0, 0, 0, 0.25);
        }
        #typingGame .gk-snake .stat-item {
            display: flex; align-items: center; gap: 0.6rem; min-width: 120px; padding: 0.5rem 0.8rem; text-align: left;
            background: transparent; border: 2px solid rgba(31, 42, 20, 0.4); border-radius: 6px; color: var(--sn-lcd-ink);
        }
        #typingGame .gk-snake .stat-item i, #typingGame .gk-snake .stat-label, #typingGame .gk-snake .stat-value { color: var(--sn-lcd-ink); opacity: 1; }
        #typingGame .gk-snake .stat-value { font-family: var(--sn-mono); font-size: 1.5rem; }
        @media (pointer: coarse) {
            #typingGame .gk-snake .snake-pad { display: grid; }
        }
        @media (max-width: 520px) {
            #typingGame .gk-snake { --sn-bezel: 10px; }
            #typingGame .gk-snake .sn-phone { padding-top: 26px; border-radius: 20px 20px 26px 26px; }
            #typingGame .gk-snake .sn-speaker { top: 10px; }
        }
        @media (prefers-reduced-motion: reduce) {
            #typingGame .gk-snake .snake-pad button:active, #typingGame .gk-snake .btn-game-start:hover,
            #typingGame .gk-snake .btn-view-leaderboard:hover, #typingGame .gk-snake .score-preview-item:hover { transform: none; }
        }
    `);

    GameKit.register('snake', Snake);
})();
