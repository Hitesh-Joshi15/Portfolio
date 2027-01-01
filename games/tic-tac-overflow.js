// Tic-Tac-Overflow — Three Men's Morris style tic-tac-toe with only three pieces each, played in
// the squares of a hand-drawn "#" grid. Overflow: placing a 4th piece removes your oldest.
// Slide: after three placements you move a piece into a neighbouring empty square. 30 moves
// without a line is a draw. Round 1's first mover is random and it alternates after that; the
// starter can't take the centre with their first two pieces, so that both variants are a draw
// with perfect play (the Hard AI plays a solved table and cannot be beaten).
(function () {
    'use strict';

    const MAX_PLY = 30;
    const ROUNDS = 3;
    const PIECES = ['</>', '{ }'];
    const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
    const LINE_MASKS = LINES.map(line => line.reduce((mask, c) => mask | (1 << c), 0));
    // Slide moves keep the Three Men's Morris neighbours: next square along a row or column, or
    // diagonally between a corner and the centre.
    const ADJ = (() => {
        const adj = Array.from({ length: 9 }, () => []);
        LINES.forEach(([a, b, c]) => {
            adj[a].push(b); adj[b].push(a, c); adj[c].push(b);
        });
        return adj.map(list => Array.from(new Set(list)).sort((x, y) => x - y));
    })();

    // ---------- Pure rules (no DOM) ----------
    const Rules = {
        MAX_PLY, LINES, ADJ,

        initial(starter = 0) {
            return { p: [[], []], turn: starter, ply: 0 };
        },

        mask(cells) {
            let m = 0;
            for (let i = 0; i < cells.length; i++) m |= 1 << cells[i];
            return m;
        },

        lineOf(cells) {
            if (cells.length < 3) return null;
            const m = Rules.mask(cells);
            for (let i = 0; i < LINE_MASKS.length; i++) {
                if ((m & LINE_MASKS[i]) === LINE_MASKS[i]) return LINES[i];
            }
            return null;
        },

        // The player who just moved is the only one who can have completed a line.
        winner(s) {
            const last = 1 - s.turn;
            return Rules.lineOf(s.p[last]) ? last : -1;
        },

        isPlacing(s, variant) {
            return variant === 'overflow' || s.p[s.turn].length < 3;
        },

        // Opening rule: the round's starter can't take the centre with their first two pieces.
        // Without it the first player has a forced win in both variants; with it, perfect play draws.
        centreLocked(s) {
            const mine = s.p[s.turn].length;
            const theirs = s.p[1 - s.turn].length;
            return mine === theirs && mine + theirs < 3;
        },

        moves(s, variant) {
            const occ = Rules.mask(s.p[0]) | Rules.mask(s.p[1]);
            const out = [];
            if (Rules.isPlacing(s, variant)) {
                const locked = Rules.centreLocked(s);
                for (let c = 0; c < 9; c++) {
                    if (!(occ & (1 << c)) && !(locked && c === 4)) out.push({ from: -1, to: c });
                }
                return out;
            }
            for (const from of s.p[s.turn]) {
                for (const to of ADJ[from]) if (!(occ & (1 << to))) out.push({ from, to });
            }
            return out;
        },

        apply(s, m, variant) {
            const mine = s.p[s.turn].slice();
            if (m.from === -1) {
                if (variant === 'overflow' && mine.length === 3) mine.shift();
                mine.push(m.to);
            } else {
                mine[mine.indexOf(m.from)] = m.to;
            }
            return {
                p: s.turn === 0 ? [mine, s.p[1]] : [s.p[0], mine],
                turn: 1 - s.turn,
                ply: s.ply + 1
            };
        },

        // Canonical key from the mover's point of view (mover pieces first).
        key(s, variant) {
            const me = s.p[s.turn];
            const them = s.p[1 - s.turn];
            if (variant === 'overflow') {
                let a = 0;
                let b = 0;
                for (const c of me) a = a * 10 + c + 1;
                for (const c of them) b = b * 10 + c + 1;
                return a * 1000 + b;
            }
            return Rules.mask(me) * 512 + Rules.mask(them);
        },

        // Retrograde minimax over every reachable position (ignoring the move cap): exact
        // win/loss/draw for the player to move, plus distance to the end with perfect play.
        solve(variant) {
            const index = new Map();
            const states = [];
            const childStart = [0];
            const children = [];
            const add = s => {
                const k = Rules.key(s, variant);
                let i = index.get(k);
                if (i === undefined) {
                    i = states.length;
                    index.set(k, i);
                    states.push(s);
                }
                return i;
            };
            add(Rules.initial(0));
            const terminal = [];
            for (let i = 0; i < states.length; i++) {
                const s = states[i];
                const done = Rules.winner(s) !== -1;
                terminal.push(done);
                if (!done) {
                    for (const m of Rules.moves(s, variant)) children.push(add(Rules.apply(s, m, variant)));
                }
                childStart.push(children.length);
            }
            const n = states.length;
            const parentCount = new Int32Array(n + 1);
            for (let e = 0; e < children.length; e++) parentCount[children[e] + 1]++;
            for (let i = 0; i < n; i++) parentCount[i + 1] += parentCount[i];
            const parents = new Int32Array(children.length);
            const fill = parentCount.slice(0, n);
            for (let p = 0; p < n; p++) {
                for (let e = childStart[p]; e < childStart[p + 1]; e++) parents[fill[children[e]]++] = p;
            }
            const value = new Int8Array(n);
            const dist = new Int16Array(n);
            const resolved = new Uint8Array(n);
            const remaining = new Int32Array(n);
            const queue = new Int32Array(n);
            let head = 0;
            let tail = 0;
            for (let i = 0; i < n; i++) {
                remaining[i] = childStart[i + 1] - childStart[i];
                if (terminal[i] || remaining[i] === 0) {
                    value[i] = -1;
                    resolved[i] = 1;
                    queue[tail++] = i;
                }
            }
            while (head < tail) {
                const c = queue[head++];
                for (let e = parentCount[c]; e < parentCount[c + 1]; e++) {
                    const p = parents[e];
                    if (resolved[p]) continue;
                    if (value[c] === -1) {
                        value[p] = 1;
                    } else if (--remaining[p] > 0) {
                        continue;
                    } else {
                        value[p] = -1;
                    }
                    dist[p] = dist[c] + 1;
                    resolved[p] = 1;
                    queue[tail++] = p;
                }
            }
            return { index, value, dist, size: n };
        },

        // Rank a move for the mover using the solved table: higher is better.
        rank(table, s, m, variant) {
            const child = Rules.apply(s, m, variant);
            const i = table.index.get(Rules.key(child, variant));
            if (i === undefined) return 0;
            const v = -table.value[i];
            const d = table.dist[i] + 1;
            return v > 0 ? 1000 - d : v < 0 ? -1000 + d : 0;
        },

        negamax(s, variant, depth) {
            if (Rules.winner(s) !== -1) return -100 - depth;
            if (depth === 0) return Rules.heuristic(s);
            const list = Rules.moves(s, variant);
            if (!list.length) return -100 - depth;
            let best = -Infinity;
            for (const m of list) {
                const v = -Rules.negamax(Rules.apply(s, m, variant), variant, depth - 1);
                if (v > best) best = v;
            }
            return best;
        },

        // Small positional nudge for the shallow search: open lines and the centre.
        heuristic(s) {
            const me = Rules.mask(s.p[s.turn]);
            const them = Rules.mask(s.p[1 - s.turn]);
            let score = ((me >> 4) & 1) - ((them >> 4) & 1);
            for (const line of LINE_MASKS) {
                if (!(line & them)) score += bitCount(line & me);
                if (!(line & me)) score -= bitCount(line & them);
            }
            return score * 0.1;
        },

        choose(s, variant, difficulty, table, rand = Math.random) {
            const list = Rules.moves(s, variant);
            if (!list.length) return null;
            const pick = arr => arr[Math.floor(rand() * arr.length)];
            const bestBy = score => {
                let best = -Infinity;
                let top = [];
                for (const m of list) {
                    const v = score(m);
                    if (v > best + 1e-9) { best = v; top = [m]; } else if (Math.abs(v - best) <= 1e-9) top.push(m);
                }
                return pick(top);
            };
            if (difficulty === 'easy') {
                if (rand() < 0.5) {
                    const win = list.find(m => Rules.winner(Rules.apply(s, m, variant)) !== -1);
                    if (win) return win;
                }
                return pick(list);
            }
            if (difficulty === 'medium' || !table) {
                if (difficulty === 'medium' && rand() < 0.2) return pick(list);
                const depth = difficulty === 'medium' ? 2 : 4;
                return bestBy(m => -Rules.negamax(Rules.apply(s, m, variant), variant, depth - 1));
            }
            return bestBy(m => Rules.rank(table, s, m, variant));
        },

        // Deterministic round points (vs computer only).
        roundPoints(result, difficulty, ply) {
            const t = SCORING[difficulty];
            if (result === 'win') return t.win + t.speed * Math.max(0, MAX_PLY - ply);
            return result === 'draw' ? t.draw : 0;
        }
    };

    const SCORING = {
        easy: { win: 50, speed: 1, draw: 10, sweep: 5 },
        medium: { win: 150, speed: 2, draw: 40, sweep: 15 },
        hard: { win: 250, speed: 3, draw: 100, sweep: 25 }
    };
    Rules.SCORING = SCORING;

    function bitCount(n) {
        let c = 0;
        while (n) { n &= n - 1; c++; }
        return c;
    }

    const VARIANT_NAMES = { overflow: 'Overflow', slide: 'Slide' };
    const DIFFICULTY_NAMES = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
    const LEADERBOARD_VARIANTS = [];
    for (const v of ['overflow', 'slide']) {
        for (const d of ['easy', 'medium', 'hard']) LEADERBOARD_VARIANTS.push(`${VARIANT_NAMES[v]} · ${DIFFICULTY_NAMES[d]}`);
    }
    const PREFS_KEY = 'ticTacOverflowPrefs';
    const tables = {};
    const CENTRES = [50, 150, 250];
    // The "#": two vertical and two horizontal strokes between the squares, no outer border.
    const GRID = [[100, 8, 100, 292], [200, 8, 200, 292], [8, 100, 292, 100], [8, 200, 292, 200]];

    // Deterministic jitter in [-0.5, 0.5) so the "hand-drawn" board looks the same every time.
    function wobble(seed) {
        const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
        return x - Math.floor(x) - 0.5;
    }

    // Slightly bent, overshooting stroke between two board points (SVG units, 300×300 board).
    function sketchPath(x1, y1, x2, y2, seed, overshoot, bendAmount) {
        const len = Math.hypot(x2 - x1, y2 - y1) || 1;
        const ux = (x2 - x1) / len;
        const uy = (y2 - y1) / len;
        const a = overshoot + wobble(seed) * 6;
        const b = overshoot + wobble(seed + 1) * 6;
        const sx = x1 - ux * a - uy * wobble(seed + 2) * 4;
        const sy = y1 - uy * a + ux * wobble(seed + 2) * 4;
        const ex = x2 + ux * b - uy * wobble(seed + 3) * 4;
        const ey = y2 + uy * b + ux * wobble(seed + 3) * 4;
        const bend = bendAmount * (wobble(seed + 4) + (wobble(seed + 4) < 0 ? -0.5 : 0.5));
        const cx = (x1 + x2) / 2 - uy * bend;
        const cy = (y1 + y2) / 2 + ux * bend;
        const r = n => n.toFixed(1);
        return `M${r(sx)} ${r(sy)}Q${r(cx)} ${r(cy)} ${r(ex)} ${r(ey)}`;
    }

    function cellPoint(i) {
        return [CENTRES[i % 3], CENTRES[Math.floor(i / 3)]];
    }

    class TicTacOverflow {
        constructor(hub) {
            this.hub = hub;
            this.maxScore = 1000;
            this.scoreManager = new HighScoreManager('ticTacOverflow', 'higher', { variants: LEADERBOARD_VARIANTS });
            const saved = GameKit.store.get(PREFS_KEY, {}) || {};
            this.prefs = {
                mode: saved.mode === 'pvp' ? 'pvp' : 'cpu',
                variant: saved.variant === 'slide' ? 'slide' : 'overflow',
                difficulty: DIFFICULTY_NAMES[saved.difficulty] ? saved.difficulty : 'medium'
            };
        }

        async start() {
            const p = this.prefs;
            const root = await GameKit.startScreen(this, {
                title: 'Tic-Tac-Overflow',
                icon: 'border-all',
                description: 'Tic-tac-toe where each side only ever has three pieces on the board, so the game never fills up.',
                howTo: [
                    '<strong>Overflow:</strong> keep placing. Your 4th piece makes your oldest one (shown faded) disappear.',
                    '<strong>Slide:</strong> place three pieces each, then move one of yours into a neighbouring empty square: up, down, sideways, or diagonally to or from the centre.',
                    'Three in a row wins the round. 30 moves without a line is a draw. A match is 3 rounds: who moves first in round 1 is random, then it alternates every round.',
                    'Opening rule: whoever moves first can\'t use the centre square for their first two pieces (it shows a lock).',
                    'Only matches against the computer reach the leaderboard: wins score more on harder levels and in fewer moves.'
                ],
                optionsHTML:
                    GameKit.choice('mode', 'Opponent', [
                        { value: 'cpu', label: '<i class="fas fa-robot"></i> Computer' },
                        { value: 'pvp', label: '<i class="fas fa-user-group"></i> 2 players' }
                    ], p.mode) +
                    GameKit.choice('variant', 'Rules', [
                        { value: 'overflow', label: 'Overflow' },
                        { value: 'slide', label: 'Slide' }
                    ], p.variant) +
                    GameKit.choice('difficulty', 'Difficulty', [
                        { value: 'easy', label: 'Easy' },
                        { value: 'medium', label: 'Medium' },
                        { value: 'hard', label: 'Hard' }
                    ], p.difficulty)
            });
            if (!root) return;
            const difficultyRow = root.querySelector('[data-choice="difficulty"]');
            const sync = () => { difficultyRow.hidden = GameKit.choiceValue(root, 'mode') === 'pvp'; };
            root.addEventListener('click', event => {
                if (event.target.closest('[data-choice="mode"]')) sync();
            });
            sync();
            root.querySelector('#gkStart').addEventListener('click', () => {
                this.prefs = {
                    mode: GameKit.choiceValue(root, 'mode') || 'cpu',
                    variant: GameKit.choiceValue(root, 'variant') || 'overflow',
                    difficulty: GameKit.choiceValue(root, 'difficulty') || 'medium'
                };
                GameKit.store.set(PREFS_KEY, this.prefs);
                this.beginMatch();
            });
        }

        get vsCpu() {
            return this.prefs.mode === 'cpu';
        }

        name(player) {
            if (this.vsCpu) return player === 0 ? 'You' : 'Computer';
            return `Player ${player + 1}`;
        }

        beginMatch() {
            const { variant, difficulty } = this.prefs;
            if (this.vsCpu && difficulty === 'hard' && !tables[variant]) tables[variant] = Rules.solve(variant);
            this.round = 0;
            this.firstStarter = Math.random() < 0.5 ? 0 : 1;
            this.wins = [0, 0];
            this.draws = 0;
            this.points = 0;
            this.startedAt = performance.now();
            this.buildStage();
            this.startRound();
        }

        buildStage() {
            const vs = this.vsCpu;
            const st = GameKit.stage(this, {
                title: 'Tic-Tac-Overflow',
                icon: 'border-all',
                hudHTML: `
                    <span class="gk-stat"><i class="fas fa-flag"></i> Round <b data-tto="round">1</b>/${ROUNDS}</span>
                    <span class="gk-stat" title="Rounds won"><span class="tto-mini is-x">&lt;/&gt;</span> <b data-tto="w0">0</b> : <b data-tto="w1">0</b> <span class="tto-mini is-o">{ }</span></span>
                    <span class="gk-stat"><i class="fas fa-shoe-prints"></i> Move <b data-tto="ply">0</b>/${MAX_PLY}</span>
                    ${vs ? '<span class="gk-stat"><i class="fas fa-star"></i> <b data-tto="points">0</b> pts</span>' : ''}`,
                hint: 'Tap a square to play. Keyboard: arrow keys + Enter, or keys 1–9.'
            });
            const lineSvg = GRID.map(([x1, y1, x2, y2], k) =>
                `<path class="tto-ink" d="${sketchPath(x1, y1, x2, y2, k * 11 + 1, 2, 5)}"/>` +
                `<path class="tto-ink tto-ink-2" d="${sketchPath(x1, y1, x2, y2, k * 11 + 6, 0, 4)}"/>`
            ).join('');
            st.body.innerHTML = `
                <div class="tto-wrap">
                    <p class="tto-status" aria-live="polite"></p>
                    <div class="tto-board" role="group" aria-label="Game board">
                        <svg class="tto-lines" viewBox="0 0 300 300" preserveAspectRatio="none" aria-hidden="true">
                            <defs><filter id="tto-rough" x="-5%" y="-5%" width="110%" height="110%">
                                <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="7" result="n"/>
                                <feDisplacementMap in="SourceGraphic" in2="n" scale="3"/>
                            </filter></defs>
                            <g filter="url(#tto-rough)">${lineSvg}</g>
                        </svg>
                        ${Array.from({ length: 9 }, (_, i) => `<button type="button" class="tto-cell" data-cell="${i}" tabindex="${i === 4 ? 0 : -1}" style="--tilt:${(wobble(i * 5 + 3) * 9).toFixed(1)}deg"></button>`).join('')}
                        <svg class="tto-strike" viewBox="0 0 300 300" preserveAspectRatio="none" aria-hidden="true">
                            <path class="tto-strike-a" pathLength="1"/><path class="tto-strike-b" pathLength="1"/>
                        </svg>
                    </div>
                    <div class="tto-banner" hidden>
                        <p class="tto-banner-text"></p>
                        <button type="button" class="btn btn-primary tto-next"></button>
                    </div>
                </div>`;
            this.ui = {
                status: st.body.querySelector('.tto-status'),
                board: st.body.querySelector('.tto-board'),
                cells: Array.from(st.body.querySelectorAll('.tto-cell')),
                strike: st.body.querySelector('.tto-strike'),
                cellKeys: new Array(9).fill(''),
                strikeKey: '',
                banner: st.body.querySelector('.tto-banner'),
                bannerText: st.body.querySelector('.tto-banner-text'),
                next: st.body.querySelector('.tto-next'),
                hud: {
                    round: st.hud.querySelector('[data-tto="round"]'),
                    w0: st.hud.querySelector('[data-tto="w0"]'),
                    w1: st.hud.querySelector('[data-tto="w1"]'),
                    ply: st.hud.querySelector('[data-tto="ply"]'),
                    points: st.hud.querySelector('[data-tto="points"]')
                }
            };
            this.ui.board.addEventListener('click', event => {
                const cell = event.target.closest('.tto-cell');
                if (cell) this.onCell(Number(cell.dataset.cell));
            });
            this.ui.next.addEventListener('click', () => {
                if (this.round >= ROUNDS) this.finishMatch();
                else this.startRound();
            });
            GameKit.input(this, null, { onKey: (e, down) => down && this.onKey(e) });
        }

        onKey(e) {
            const cells = this.ui.cells;
            const focused = cells.indexOf(document.activeElement);
            if (/^[1-9]$/.test(e.key)) {
                this.focusCell(Number(e.key) - 1);
                this.onCell(Number(e.key) - 1);
                return;
            }
            if (focused === -1) {
                if (e.key.startsWith('Arrow')) this.focusCell(4);
                return;
            }
            const row = Math.floor(focused / 3);
            const col = focused % 3;
            const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
            if (moves[e.key]) {
                const r = (row + moves[e.key][0] + 3) % 3;
                const c = (col + moves[e.key][1] + 3) % 3;
                this.focusCell(r * 3 + c);
            } else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                this.onCell(focused);
            }
        }

        focusCell(i) {
            this.ui.cells.forEach((cell, j) => { cell.tabIndex = j === i ? 0 : -1; });
            this.ui.cells[i].focus({ preventScroll: true });
        }

        startRound() {
            this.round++;
            this.starter = (this.firstStarter + this.round - 1) % 2;
            this.state = Rules.initial(this.starter);
            this.selected = -1;
            this.over = false;
            this.busy = false;
            this.lastTo = -1;
            this.winLine = null;
            this.smudges = [-1, -1];
            this.freshSmudge = -1;
            this.ui.banner.hidden = true;
            this.render();
            if (this.isCpuTurn()) this.scheduleCpu();
            else this.focusCell(4);
        }

        isCpuTurn() {
            return this.vsCpu && !this.over && this.state.turn === 1;
        }

        onCell(i) {
            if (this.over || this.busy || this.isCpuTurn()) return;
            const { variant } = this.prefs;
            const s = this.state;
            const mine = s.p[s.turn];
            const occupied = s.p[0].includes(i) || s.p[1].includes(i);
            if (Rules.isPlacing(s, variant)) {
                if (i === 4 && Rules.centreLocked(s)) {
                    this.flashStatus(this.vsCpu
                        ? 'The centre is locked: you moved first this round, so you can\'t use it for your first two pieces.'
                        : `The centre is locked: ${this.name(s.turn)} moved first this round, so it can't be used for their first two pieces.`);
                } else if (!occupied) this.play({ from: -1, to: i });
                return;
            }
            if (mine.includes(i)) {
                const picking = this.selected !== i;
                this.selected = picking ? i : -1;
                GameKit.sfx('select', { pitch: picking ? 1 : 0.8 });
                this.render();
                return;
            }
            if (this.selected !== -1 && !occupied && ADJ[this.selected].includes(i)) {
                this.play({ from: this.selected, to: i });
                return;
            }
            this.flashStatus(this.selected === -1 ? 'Pick one of your pieces first.' : 'Slide to a highlighted square next to the selected piece.');
        }

        flashStatus(text) {
            this.ui.status.textContent = text;
        }

        play(move) {
            const { variant } = this.prefs;
            const mover = this.state.turn;
            const before = this.state.p[mover];
            const pan = ((move.to % 3) - 1) * 0.3;
            this.freshSmudge = -1;
            GameKit.sfx('place', { pitch: mover === 0 ? 1 : 0.8, pan });
            if (variant === 'overflow' && move.from === -1 && before.length === 3) {
                this.smudges[mover] = this.freshSmudge = before[0];
                const outPan = ((before[0] % 3) - 1) * 0.3;
                GameKit.after(this, 110, () => GameKit.sfx('flip', { pitch: 0.9, pan: outPan }));
            }
            this.state = Rules.apply(this.state, move, variant);
            this.selected = -1;
            this.lastTo = move.to;
            const winner = Rules.winner(this.state);
            if (winner !== -1) {
                this.winLine = Rules.lineOf(this.state.p[winner]);
                this.endRound(winner, 'line');
            } else if (!Rules.moves(this.state, variant).length) {
                this.endRound(1 - this.state.turn, 'blocked');
            } else if (this.state.ply >= MAX_PLY) {
                this.endRound(-1, 'cap');
            } else {
                this.render();
                if (this.isCpuTurn()) this.scheduleCpu();
            }
        }

        scheduleCpu() {
            this.busy = true;
            this.render();
            GameKit.after(this, 450, () => {
                const { variant, difficulty } = this.prefs;
                const move = Rules.choose(this.state, variant, difficulty, tables[variant]);
                this.busy = false;
                if (move) this.play(move);
            });
        }

        endRound(winner, reason) {
            this.over = true;
            const { difficulty } = this.prefs;
            let gained = 0;
            if (winner === -1) this.draws++;
            else {
                this.wins[winner]++;
                // Round jingle after the placement click; draws stay silent and the match-end sound is finish()'s.
                const cheer = !this.vsCpu || winner === 0;
                GameKit.after(this, 180, () => GameKit.sfx(cheer ? 'correct' : 'wrong'));
            }
            if (this.vsCpu) {
                // Speed bonus counts from your first move, so starting second costs nothing.
                gained = Rules.roundPoints(winner === 0 ? 'win' : winner === -1 ? 'draw' : 'loss', difficulty, this.state.ply - this.starter);
                this.points += gained;
            }
            const loser = 1 - winner;
            const winnerText = winner === -1 ? '' : this.vsCpu
                ? (winner === 0 ? 'You win the round!' : 'The computer wins the round.')
                : `${this.name(winner)} (${PIECES[winner]}) wins the round!`;
            let text;
            if (winner === -1) text = `Draw: ${MAX_PLY} moves without a line.`;
            else if (reason === 'blocked') text = `${PIECES[loser]} has no legal slide. ${winnerText}`;
            else text = winnerText;
            if (gained) text += ` +${gained} pts`;
            this.ui.bannerText.textContent = text;
            this.ui.next.innerHTML = this.round >= ROUNDS
                ? '<span>See results</span> <i class="fas fa-flag-checkered"></i>'
                : '<span>Next round</span> <i class="fas fa-arrow-right"></i>';
            this.ui.banner.hidden = false;
            this.render();
            this.ui.next.focus({ preventScroll: true });
        }

        finishMatch() {
            const { variant, difficulty } = this.prefs;
            const seconds = Math.round((performance.now() - this.startedAt) / 1000);
            const ruleName = VARIANT_NAMES[variant];
            const [a, b] = this.wins;
            if (!this.vsCpu) {
                GameKit.finish(this, {
                    won: a !== b,
                    submit: false,
                    title: a === b ? 'Match drawn' : `Player ${a > b ? 1 : 2} wins the match!`,
                    stats: [
                        { icon: 'code', label: 'Player 1 </>', value: a },
                        { icon: 'code', label: 'Player 2 { }', value: b },
                        { icon: 'handshake', label: 'Draws', value: this.draws },
                        { icon: 'scroll', label: 'Rules', value: ruleName }
                    ],
                    rating: 'Two-player matches are just for fun: no leaderboard.'
                });
                return;
            }
            const sweep = a === ROUNDS ? SCORING[difficulty].sweep : 0;
            const score = Math.min(this.maxScore, this.points + sweep);
            const won = a > b;
            GameKit.finish(this, {
                score,
                won,
                variant: `${ruleName} · ${DIFFICULTY_NAMES[difficulty]}`,
                title: won ? 'Match won!' : a === b ? 'Match drawn' : 'Match lost',
                stats: [
                    { icon: 'flag', label: 'Rounds (you : cpu)', value: `${a} : ${b}` },
                    { icon: 'handshake', label: 'Draws', value: this.draws },
                    { icon: 'robot', label: 'Mode', value: `${ruleName} · ${DIFFICULTY_NAMES[difficulty]}` },
                    { icon: 'clock', label: 'Time', value: `${seconds}s` }
                ],
                rating: sweep ? `Clean sweep! +${sweep} bonus` : (won ? 'Stack overflowed... in your favour.' : 'Refactor and try again.')
            });
        }

        render() {
            const { variant } = this.prefs;
            const s = this.state;
            const ui = this.ui;
            const placing = Rules.isPlacing(s, variant);
            const mover = s.turn;
            const oldest = [-1, -1];
            if (variant === 'overflow') {
                for (let p = 0; p < 2; p++) if (s.p[p].length === 3) oldest[p] = s.p[p][0];
            }
            const targets = this.selected === -1 ? [] : ADJ[this.selected];
            const myTurn = !this.over && !this.busy && !this.isCpuTurn();
            const locked = !this.over && placing && Rules.centreLocked(s);
            const motion = !GameKit.reducedMotion();
            for (let i = 0; i < 9; i++) {
                const cell = ui.cells[i];
                const owner = s.p[0].includes(i) ? 0 : s.p[1].includes(i) ? 1 : -1;
                const isLocked = locked && i === 4 && owner === -1;
                const empty = owner === -1 && !isLocked;
                cell.className = 'tto-cell';
                if (empty) cell.classList.add('is-empty');
                if (isLocked) cell.classList.add('is-locked');
                if (owner === 0) cell.classList.add('is-x');
                if (owner === 1) cell.classList.add('is-o');
                if (owner !== -1 && oldest[owner] === i) cell.classList.add('is-oldest', owner === mover ? 'is-next-out' : 'is-later-out');
                if (i === this.selected) cell.classList.add('is-selected');
                if (empty && targets.includes(i)) cell.classList.add('is-target');
                if (this.winLine && this.winLine.includes(i)) cell.classList.add('is-win');
                if (i === this.lastTo) cell.classList.add('is-last');
                const playable = myTurn && (placing ? empty : (owner === mover || (empty && targets.includes(i))));
                cell.classList.toggle('is-playable', playable);
                let html = '';
                for (let p = 0; p < 2; p++) {
                    if (this.smudges[p] !== i) continue;
                    const rubbing = motion && this.freshSmudge === i ? ' is-rubbing' : '';
                    html = `<span class="tto-smudge${rubbing}" data-ghost="${GameKit.escape(PIECES[p])}" aria-hidden="true"></span>`;
                }
                if (owner !== -1) {
                    const fresh = motion && i === this.lastTo ? ' is-new' : '';
                    html += `<span class="tto-piece${fresh}">${GameKit.escape(PIECES[owner])}</span>`;
                } else if (isLocked) {
                    html += '<i class="fas fa-lock tto-lock" aria-hidden="true"></i>';
                }
                // Only touch the DOM when a cell's content changes so the ink/eraser animations play once.
                if (ui.cellKeys[i] !== html) {
                    ui.cellKeys[i] = html;
                    cell.innerHTML = html;
                }
                const row = Math.floor(i / 3) + 1;
                const col = (i % 3) + 1;
                const what = isLocked ? 'empty, locked for the opening'
                    : owner === -1 ? 'empty' : `${PIECES[owner]}${oldest[owner] === i ? ', oldest' : ''}`;
                cell.setAttribute('aria-label', `Row ${row}, column ${col}: ${what}`);
            }
            this.renderStrike(motion);
            ui.hud.round.textContent = this.round;
            ui.hud.w0.textContent = this.wins[0];
            ui.hud.w1.textContent = this.wins[1];
            ui.hud.ply.textContent = s.ply;
            if (ui.hud.points) ui.hud.points.textContent = this.points;
            ui.board.classList.toggle('is-waiting', !myTurn);
            if (this.over) {
                ui.status.textContent = '';
                return;
            }
            const opening = s.ply === 0;
            const who = this.vsCpu
                ? (mover === 0 ? 'Your move' : opening ? 'The computer starts this round…' : 'Computer is thinking…')
                : `${this.name(mover)} (${PIECES[mover]})`;
            if (this.isCpuTurn()) {
                ui.status.textContent = who;
            } else if (placing) {
                const vanish = variant === 'overflow' && s.p[mover].length === 3 ? ' Your faded piece vanishes when you place.' : '';
                const first = opening ? (this.vsCpu ? ' You start this round.' : ' Starts this round.') : '';
                ui.status.textContent = `${who}: place ${PIECES[mover]}.${vanish}${first}`;
            } else {
                ui.status.textContent = this.selected === -1
                    ? `${who}: pick a piece to slide.`
                    : `${who}: slide it to a highlighted square.`;
            }
        }

        renderStrike(motion) {
            const ui = this.ui;
            const key = this.winLine ? this.winLine.join() : '';
            if (key === ui.strikeKey) return;
            ui.strikeKey = key;
            const paths = ui.strike.querySelectorAll('path');
            ui.strike.classList.remove('is-x', 'is-o', 'is-anim');
            if (!this.winLine) {
                paths.forEach(path => path.removeAttribute('d'));
                return;
            }
            const [a, , c] = this.winLine;
            const [x1, y1] = cellPoint(a);
            const [x2, y2] = cellPoint(c);
            const seed = this.round * 17 + a * 3 + c;
            paths[0].setAttribute('d', sketchPath(x1, y1, x2, y2, seed, 30, 7));
            paths[1].setAttribute('d', sketchPath(x2, y2, x1, y1, seed + 9, 22, 6));
            ui.strike.classList.add(this.state.p[0].includes(a) ? 'is-x' : 'is-o');
            if (motion) ui.strike.classList.add('is-anim');
        }

        cleanup() {
            this.over = true;
            GameKit.dispose(this);
        }
    }

    TicTacOverflow.Rules = Rules;

    // Notebook paper in Formal (light) mode, classroom chalkboard in Creative (dark) mode.
    GameKit.style('tictac', `
        #typingGame .gk-tictac {
            --tto-hand: 'Segoe Print', 'Bradley Hand', 'Chalkboard SE', 'Comic Sans MS', cursive;
            --tto-paper: #1f2d27; --tto-card: rgba(255, 255, 255, 0.05);
            --tto-ink: #eeeee4; --tto-soft: #c9ccc0; --tto-line: rgba(238, 238, 228, 0.82); --tto-faint: rgba(238, 238, 228, 0.38);
            --tto-x: #a8dcff; --tto-o: #ffb3d1; --tto-ok: #b8f5a0; --tto-note: #ffe27a; --tto-focus: #ffe27a;
            --tto-btn: #ffe27a; --tto-btn-text: #1c2722; --tto-mark: rgba(255, 226, 122, 0.2); --tto-rub: rgba(238, 238, 228, 0.22);
            --tto-wobble: 255px 15px 225px 15px / 15px 225px 15px 255px;
            --tto-round: 52% 46% 50% 48% / 46% 52% 48% 50%;
            --tto-box: 12px 18px 10px 16px / 16px 10px 18px 12px;
            --tto-hover: rgba(238, 238, 228, 0.08); --tto-target: rgba(184, 245, 160, 0.16);
            color: var(--tto-ink);
            background-color: var(--tto-paper);
            background-image:
                radial-gradient(ellipse 55% 38% at 16% 10%, rgba(255, 255, 255, 0.07), transparent 70%),
                radial-gradient(ellipse 45% 32% at 86% 76%, rgba(255, 255, 255, 0.05), transparent 70%),
                radial-gradient(ellipse 90% 26% at 50% 100%, rgba(255, 255, 255, 0.06), transparent 70%);
            border: 10px solid #6b4a2f; border-radius: 14px;
            box-shadow: inset 0 0 0 2px #3d2a1a, inset 0 0 48px rgba(0, 0, 0, 0.45), 0 0 0 1px #2c1e12, 0 14px 34px rgba(0, 0, 0, 0.45);
            backdrop-filter: none; -webkit-backdrop-filter: none;
        }
        body.light-theme #typingGame .gk-tictac {
            --tto-paper: #fffdf5; --tto-card: rgba(255, 255, 255, 0.8); --tto-margin: 34px;
            --tto-ink: #1f2a44; --tto-soft: #3f4a63; --tto-line: #4b505c; --tto-faint: rgba(75, 80, 92, 0.4);
            --tto-x: #1d3fa6; --tto-o: #b3261e; --tto-ok: #2e7d32; --tto-note: #b3261e; --tto-focus: #1d3fa6;
            --tto-btn: #1d3fa6; --tto-btn-text: #ffffff; --tto-mark: rgba(255, 228, 64, 0.55); --tto-rub: rgba(110, 110, 120, 0.22);
            --tto-hover: rgba(29, 63, 166, 0.07); --tto-target: rgba(46, 125, 50, 0.13);
            background-image:
                linear-gradient(90deg, transparent calc(var(--tto-margin) - 2px), rgba(214, 48, 49, 0.55) calc(var(--tto-margin) - 2px),
                    rgba(214, 48, 49, 0.55) var(--tto-margin), transparent var(--tto-margin)),
                repeating-linear-gradient(180deg, transparent 0 27px, rgba(70, 130, 200, 0.3) 27px 28px);
            border: 1px solid #e2dac2; border-radius: 6px;
            box-shadow: 0 3px 0 -1px #fffdf5, 0 4px 0 -1px #e2dac2, 0 7px 0 -2px #fffdf5, 0 8px 0 -2px #e2dac2, 0 14px 28px rgba(60, 50, 20, 0.16);
            padding-left: calc(var(--tto-margin) + 0.9rem);
        }
        #typingGame .gk-tictac.gk-over { padding: 1.5rem 1.25rem 1.75rem; width: calc(100% - 2rem); max-width: 860px; margin: 1rem auto; }
        #typingGame .gk-tictac .game-header { border-bottom: 2px dashed var(--tto-faint); }
        #typingGame .gk-tictac .game-header h3, #typingGame .gk-tictac .game-start-screen h4, #typingGame .gk-tictac.gk-over h2 {
            font-family: var(--tto-hand); font-weight: 700; color: var(--tto-ink); letter-spacing: 0;
        }
        #typingGame .gk-tictac .game-header h3 i, #typingGame .gk-tictac .game-icon-large { color: var(--tto-x); }
        #typingGame .gk-tictac .game-icon-large { animation: none; }
        #typingGame .gk-tictac .btn-back, #typingGame .gk-tictac .game-close, #typingGame .gk-tictac .btn-player-name {
            background: transparent; border: 2px solid var(--tto-line); color: var(--tto-ink); border-radius: var(--tto-round);
        }
        #typingGame .gk-tictac .btn-player-name { border-radius: var(--tto-wobble); font-family: var(--tto-hand); min-height: 40px; }
        #typingGame .gk-tictac .btn-back:hover, #typingGame .gk-tictac .btn-player-name:hover { background: var(--tto-mark); color: var(--tto-ink); }
        #typingGame .gk-tictac .game-close:hover { background: rgba(214, 48, 49, 0.18); border-color: #d63031; }
        #typingGame .gk-tictac .game-start-screen, #typingGame .gk-tictac .gk-howto strong { color: var(--tto-ink); }
        #typingGame .gk-tictac .game-description, #typingGame .gk-tictac .gk-howto, #typingGame .gk-tictac .gk-hint,
        #typingGame .gk-tictac .gk-choice-label, #typingGame .gk-tictac .stat-label,
        #typingGame .gk-tictac .score-preview-label, #typingGame .gk-tictac .score-preview-name { color: var(--tto-soft); opacity: 1; }
        #typingGame .gk-tictac .highscore-preview { background: transparent; border: 2px dashed var(--tto-faint); border-radius: var(--tto-wobble); }
        #typingGame .gk-tictac .score-preview-empty { color: var(--tto-soft); opacity: 1; }
        #typingGame .gk-tictac .score-preview-empty p { font-family: var(--tto-hand); font-size: 1rem; }
        #typingGame .gk-tictac .score-preview-empty i { color: var(--tto-soft); opacity: 0.45; }
        #typingGame .gk-tictac .btn-view-leaderboard {
            background: transparent; color: var(--tto-ink); border: 2px solid var(--tto-line); border-radius: var(--tto-wobble);
            font-family: var(--tto-hand); font-weight: 700; min-height: 44px;
        }
        #typingGame .gk-tictac .btn-view-leaderboard:hover { background: var(--tto-mark); color: var(--tto-ink); border-color: var(--tto-line); box-shadow: none; }
        #typingGame .gk-tictac .btn-view-leaderboard i { color: var(--tto-note); }
        #typingGame .gk-tictac .score-preview-item { background: var(--tto-card); border: 2px solid var(--tto-line); border-radius: var(--tto-wobble); }
        #typingGame .gk-tictac .score-preview-item .score-preview-icon,
        #typingGame .gk-tictac .score-preview-item .score-preview-value { color: var(--tto-x); font-family: var(--tto-hand); }
        #typingGame .gk-tictac .score-preview-item.global .score-preview-icon,
        #typingGame .gk-tictac .score-preview-item.global .score-preview-value { color: var(--tto-o); }
        #typingGame .gk-tictac .gk-chip {
            background: transparent; border: 2px solid var(--tto-line); color: var(--tto-ink); border-radius: var(--tto-wobble);
            font-family: var(--tto-hand); min-height: 40px;
        }
        #typingGame .gk-tictac .gk-chip:hover:not(:disabled) { background: var(--tto-mark); }
        #typingGame .gk-tictac .gk-chip[aria-pressed="true"] { background: var(--tto-btn); border-color: var(--tto-btn); color: var(--tto-btn-text); }
        #typingGame .gk-tictac .btn-game-start, #typingGame .gk-tictac .tto-next, #typingGame .gk-tictac .play-again-btn {
            background: var(--tto-btn); color: var(--tto-btn-text); border: 2px solid var(--tto-btn); border-radius: var(--tto-wobble);
            font-family: var(--tto-hand); font-weight: 700; min-height: 44px; box-shadow: 3px 4px 0 var(--tto-faint);
        }
        #typingGame .gk-tictac .btn-secondary {
            background: transparent; color: var(--tto-ink); border: 2px solid var(--tto-line); border-radius: var(--tto-wobble);
            font-family: var(--tto-hand); font-weight: 700; min-height: 44px;
        }
        #typingGame .gk-tictac .btn-secondary:hover { background: var(--tto-mark); color: var(--tto-ink); }
        #typingGame .gk-tictac button:focus-visible, #typingGame .gk-tictac .gk-chip:focus-visible { outline: 3px solid var(--tto-focus); outline-offset: 3px; }
        #typingGame .gk-tictac .gk-stat {
            background: var(--tto-card); border: 2px solid var(--tto-faint); border-radius: var(--tto-wobble);
            color: var(--tto-ink); font-family: var(--tto-hand); font-size: 0.92rem;
        }
        #typingGame .gk-tictac .gk-stat i { color: var(--tto-soft); }
        #typingGame .gk-tictac .tto-mini { font-family: var(--tto-hand); font-weight: 700; }
        #typingGame .gk-tictac .tto-mini.is-x { color: var(--tto-x); }
        #typingGame .gk-tictac .tto-mini.is-o { color: var(--tto-o); }

        #typingGame .gk-tictac .tto-wrap { display: flex; flex-direction: column; align-items: center; gap: 0.85rem; width: 100%; }
        #typingGame .gk-tictac .tto-status { min-height: 1.6em; margin: 0; text-align: center; font-family: var(--tto-hand); font-weight: 700; color: var(--tto-ink); }
        #typingGame .gk-tictac .tto-board {
            position: relative; width: min(84vw, 360px); aspect-ratio: 1; display: grid;
            grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(3, 1fr);
        }
        #typingGame .gk-tictac .tto-lines, #typingGame .gk-tictac .tto-strike {
            position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible;
        }
        #typingGame .gk-tictac .tto-strike { z-index: 2; }
        #typingGame .gk-tictac .tto-ink { fill: none; stroke: var(--tto-line); stroke-width: 3; stroke-linecap: round; vector-effect: non-scaling-stroke; }
        #typingGame .gk-tictac .tto-ink-2 { stroke-width: 1.5; opacity: 0.55; stroke-dasharray: 26 5 40 4; }
        body.light-theme #typingGame .gk-tictac .tto-ink { stroke-width: 2.4; }
        body.light-theme #typingGame .gk-tictac .tto-ink-2 { stroke-dasharray: none; opacity: 0.4; }
        #typingGame .gk-tictac .tto-cell {
            position: relative; z-index: 1; margin: 7%; padding: 0; display: flex; align-items: center; justify-content: center;
            background: transparent; border: 2.5px solid transparent; border-radius: var(--tto-box); color: var(--tto-ink);
            font-family: var(--tto-hand); font-size: clamp(1.4rem, 8vw, 2.6rem); font-weight: 700; line-height: 1;
            cursor: pointer; transition: border-color 0.15s ease, background-color 0.15s ease;
        }
        #typingGame .gk-tictac .tto-cell.is-playable:hover { border-color: var(--tto-faint); background-color: var(--tto-hover); }
        #typingGame .gk-tictac .tto-board.is-waiting .tto-cell { cursor: default; }
        #typingGame .gk-tictac .tto-cell.is-x { color: var(--tto-x); }
        #typingGame .gk-tictac .tto-cell.is-o { color: var(--tto-o); }
        #typingGame .gk-tictac .tto-cell.is-last {
            background-image: linear-gradient(174deg, transparent 30%, var(--tto-mark) 32%, var(--tto-mark) 70%, transparent 72%);
        }
        #typingGame .gk-tictac .tto-piece {
            position: relative; z-index: 1; display: inline-block; white-space: nowrap; transform: rotate(var(--tilt, 0deg));
            text-shadow: 0 0 1px currentColor, 0 0 7px rgba(255, 255, 255, 0.16);
        }
        body.light-theme #typingGame .gk-tictac .tto-piece { text-shadow: 0.4px 0.5px 0 currentColor; }
        #typingGame .gk-tictac .tto-piece.is-new { animation: tto-write 0.38s ease-out backwards; }
        #typingGame .gk-tictac .tto-cell.is-oldest { border: 2px dashed var(--tto-faint); }
        #typingGame .gk-tictac .tto-cell.is-next-out .tto-piece { opacity: 0.42; }
        #typingGame .gk-tictac .tto-cell.is-later-out .tto-piece { opacity: 0.68; }
        #typingGame .gk-tictac .tto-cell.is-selected, #typingGame .gk-tictac .tto-cell.is-selected:hover {
            border: 2.5px solid currentColor; background-color: var(--tto-mark);
        }
        #typingGame .gk-tictac .tto-cell.is-target { border: 2.5px dashed var(--tto-ok); background-color: var(--tto-target); }
        #typingGame .gk-tictac .tto-cell.is-target.is-playable:hover { border: 2.5px solid var(--tto-ok); background-color: var(--tto-target); }
        #typingGame .gk-tictac .tto-cell.is-locked { cursor: not-allowed; }
        #typingGame .gk-tictac .tto-lock { font-size: 0.5em; color: var(--tto-soft); }
        #typingGame .gk-tictac .tto-smudge {
            position: absolute; inset: 6%; display: flex; align-items: center; justify-content: center; pointer-events: none;
            border-radius: 46% 54% 42% 58% / 55% 45% 55% 45%; background: radial-gradient(closest-side, var(--tto-rub), transparent);
            transform: rotate(-12deg);
        }
        #typingGame .gk-tictac .tto-smudge::before {
            content: attr(data-ghost); display: inline-block; color: var(--tto-soft); opacity: 0.16; filter: blur(0.6px);
            transform: translate(3px, 2px) rotate(9deg);
        }
        #typingGame .gk-tictac .tto-smudge.is-rubbing { animation: tto-rub 0.6s ease-out both; }
        #typingGame .gk-tictac .tto-smudge.is-rubbing::before { animation: tto-erase 0.6s ease-out both; }
        #typingGame .gk-tictac .tto-strike path { fill: none; stroke-width: 7; stroke-linecap: round; opacity: 0.85; }
        #typingGame .gk-tictac .tto-strike .tto-strike-b { stroke-width: 4; opacity: 0.7; }
        #typingGame .gk-tictac .tto-strike.is-x path { stroke: var(--tto-x); }
        #typingGame .gk-tictac .tto-strike.is-o path { stroke: var(--tto-o); }
        #typingGame .gk-tictac .tto-strike.is-anim path { stroke-dasharray: 1 1; animation: tto-draw 0.4s ease-out both; }
        #typingGame .gk-tictac .tto-strike.is-anim .tto-strike-b { animation-delay: 0.32s; }
        #typingGame .gk-tictac .tto-banner { text-align: center; }
        #typingGame .gk-tictac .tto-banner-text { margin: 0 0 0.7rem; font-family: var(--tto-hand); font-size: 1.12rem; font-weight: 700; color: var(--tto-note); }

        #typingGame .gk-tictac.gk-over h2 { font-size: clamp(1.4rem, 5vw, 2rem); margin: 0 0 1rem; }
        #typingGame .gk-tictac.gk-over h2 i { color: var(--tto-note); }
        #typingGame .gk-tictac .gk-record { color: var(--tto-ink); background: var(--tto-mark); border: 2px dashed var(--tto-note); }
        #typingGame .gk-tictac .final-stats { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.75rem; margin: 1rem 0; }
        #typingGame .gk-tictac .stat-item {
            display: flex; align-items: center; gap: 0.75rem; min-width: 150px; padding: 0.75rem 1rem; text-align: left;
            background: var(--tto-card); border: 2px solid var(--tto-faint); border-radius: var(--tto-wobble);
        }
        #typingGame .gk-tictac .stat-item i { color: var(--tto-x); font-size: 1.15rem; }
        #typingGame .gk-tictac .stat-value { color: var(--tto-ink); font-family: var(--tto-hand); font-size: 1.3rem; }
        #typingGame .gk-tictac .rating { color: var(--tto-note); font-family: var(--tto-hand); font-size: 1.1rem; font-weight: 700; margin-top: 0.5rem; }

        @keyframes tto-write { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
        @keyframes tto-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
        @keyframes tto-rub {
            0% { opacity: 0; transform: rotate(-12deg) scale(0.6); }
            30% { opacity: 1; transform: rotate(-4deg) translateX(-7%) scale(0.9); }
            60% { transform: rotate(-18deg) translateX(7%) scale(1); }
            100% { opacity: 1; transform: rotate(-12deg) scale(1); }
        }
        @keyframes tto-erase { from { opacity: 0.95; filter: none; } to { opacity: 0.16; filter: blur(0.6px); } }
        @media (max-width: 520px) {
            #typingGame .gk-tictac { border-width: 6px; }
            body.light-theme #typingGame .gk-tictac { --tto-margin: 20px; border-width: 1px; }
            #typingGame .gk-tictac.gk-over { width: 100%; margin: 0; padding: 1rem 0.75rem; }
            #typingGame .gk-tictac .stat-item { min-width: 0; flex: 1 1 40%; }
        }
        @media (prefers-reduced-motion: reduce) {
            #typingGame .gk-tictac .tto-cell { transition: none; }
            #typingGame .gk-tictac .tto-piece.is-new, #typingGame .gk-tictac .tto-smudge.is-rubbing,
            #typingGame .gk-tictac .tto-smudge.is-rubbing::before, #typingGame .gk-tictac .tto-strike.is-anim path { animation: none; }
            #typingGame .gk-tictac .btn-game-start:hover, #typingGame .gk-tictac .btn-player-name:hover,
            #typingGame .gk-tictac .game-close:hover, #typingGame .gk-tictac .btn-view-leaderboard:hover,
            #typingGame .gk-tictac .score-preview-item:hover { transform: none; }
        }
    `);

    GameKit.register('tictac', TicTacOverflow);
})();
