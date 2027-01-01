/* Friday Deploy — a rage platformer about shipping at 16:59 on a Friday.
   Five short levels of hidden troll traps. Every trap slot has a few variants and the one
   that just got you is swapped for a different one on the next attempt; fewest deaths wins.
   Fixed-step AABB tile physics (no matter.js); a seeded RNG picks the variants so runs can be replayed. */
(function (root) {
    'use strict';

    const ID = 'fridaydeploy';
    const MAX_DEATHS = 1000;
    const T = 32, COLS = 25, ROWS = 14, W = COLS * T, H = ROWS * T;
    const PW = 20, PH = 26;
    const STEP = 1 / 120;
    const EPS = 0.001;
    const GRAVITY = 1700, JUMP_V = 560, JUMP_CUT = 200, MAX_FALL = 820;
    const RUN = 200, ACCEL = 2400, AIR_ACCEL = 1600, FRICTION = 2600, AIR_DRAG = 900;
    const COYOTE = 0.08, JUMP_BUFFER = 0.1;
    const FLEE_RADIUS = 96, FLEE_TIME = 0.25;
    const DROP_GRAVITY = 2200, DROP_MAX = 900, SLIDE_SPEED = 640;
    const BLAME_TIME = 2;
    const CLEAR_PAUSE = 1;
    const MAX_MARKS = 40;

    const EMPTY = 0, SOLID = 1, SPIKE = 2, CEIL = 3;
    // # wall · ^ spikes · v ceiling spikes · P spawn · D deploy button · K checkpoint.
    // Everything nasty lives in the level's trap slots and stays invisible until it fires.
    const LEGEND = { '.': EMPTY, '#': SOLID, '^': SPIKE, v: CEIL, P: EMPTY, D: EMPTY, K: EMPTY };

    // Trap variants in tile coordinates; `near`, `up` and `lead` are trigger distances in px.
    const drop = (c, r, w = 1, h = 1, near = 4) => ({ k: 'drop', c, r, w, h, near });           // floor falls away under you
    const slide = (c, r, w = 1, h = 1, near = 40) => ({ k: 'slide', c, r, w, h, near });        // floor slides off as you come
    const crumble = (c, r, w = 1, h = 1, delay = 0.15) => ({ k: 'crumble', c, r, w, h, delay }); // gives way once stood on
    const fake = (c, r, w = 1, h = 1) => ({ k: 'fake', c, r, w, h });                             // looks solid, is not
    const pop = (c, r, w = 1, near = 16, up = 2 * T) => ({ k: 'pop', c, r, w, h: 1, near, up }); // spikes hidden in the floor
    const block = (c, r, w = 1) => ({ k: 'block', c, r, w, h: 1 });                               // invisible until headbutted
    const crush = (c, r, lead = 40) => ({ k: 'crush', c, r, w: 1, h: 1, lead });                 // drops as you pass under
    const spring = (c, r, vy = 1100) => ({ k: 'spring', c, r, w: 1, h: 1, vy });                 // floor that launches you
    const flag = (c, r) => ({ k: 'flag', c, r, w: 1, h: 1 });                                     // checkpoint that bites
    const flee = (...to) => ({ k: 'flee', to });                                                  // deploy button runs away
    const FLOOR_TRAPS = { drop: 1, slide: 1, crumble: 1, fake: 1, spring: 1 };

    const LEVELS = [
        {
            name: 'Hotfix', clock: '16:40',
            map: [
                '#########################',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.P........^..........D.#',
                '#########################',
                '#########################'
            ],
            slots: [
                [drop(5, 12, 2, 2), pop(5, 11, 2), fake(5, 12, 2, 2)],
                [block(10, 9), pop(12, 11, 1, 0, 8), drop(12, 12, 2, 2, 0)],
                [slide(17, 12, 2, 2), pop(17, 11, 2), crush(18, 8)],
                [flee([15, 11]), pop(21, 11, 1, 24), drop(21, 12, 2, 2)]
            ]
        },
        {
            name: 'Code Review', clock: '16:45',
            map: [
                '#########################',
                '#vvvvvvvvvvvvvvvvvvvvvvv#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.D.........^...........#',
                '####################....#',
                '#.....................###',
                '#.......................#',
                '#...................##..#',
                '#.P......^........K.....#',
                '#########################',
                '#########################'
            ],
            slots: [
                [fake(5, 12, 2, 2), crush(6, 8), pop(5, 11, 2)],
                [block(9, 9), pop(10, 11, 1, 0, 8), crush(13, 8)],
                [spring(21, 10), spring(20, 10), pop(21, 9)],
                [block(12, 4), pop(11, 6, 1, 0, 8), flag(9, 6)],
                [flee([13, 6]), pop(3, 6, 1, 24), crush(3, 3)]
            ]
        },
        {
            name: 'Merge Conflict', clock: '16:50',
            map: [
                '#########################',
                '#vvvvvvvvvvvvvvvvvvvvvvv#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.P...................D.#',
                '#####..##..##..##..######',
                '#####..##..##..##..######'
            ],
            slots: [
                [block(5, 9), crumble(7, 12, 2, 2), spring(8, 12)],
                [crumble(11, 12, 2, 2), pop(12, 11, 1, 0, 8), crush(12, 8, 8)],
                [block(13, 9), spring(16, 12), pop(16, 11, 1, 0, 8)],
                [block(17, 9), pop(20, 11, 1, 16), drop(20, 12, 2, 2, 0)],
                [crush(21, 8), flee([15, 11])]
            ]
        },
        {
            name: 'Rollback', clock: '16:55',
            map: [
                '#########################',
                '#vvvvvvvvvvvvvvvvvvvvvvv#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.P......^..............#',
                '####################....#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.D......^^.......K.....#',
                '#########################',
                '#########################'
            ],
            slots: [
                [spring(6, 7), pop(5, 6, 2), crush(6, 3)],
                [block(9, 4), pop(10, 6, 1, 0, 8), crush(12, 3)],
                [fake(21, 12, 3, 2), pop(20, 11, 2, 0, 8), crush(21, 8)],
                [drop(14, 12, 2, 2), flag(15, 11), crush(14, 8)],
                [block(10, 9), pop(7, 11, 1, 0, 8), flag(7, 11)],
                [drop(4, 12, 2, 2), pop(4, 11, 2), fake(4, 12, 2, 2)],
                [flee([12, 11]), crush(3, 8)]
            ]
        },
        {
            name: 'Prod Push', clock: '16:59',
            map: [
                '#########################',
                '#vvvvvvvvvvvvvvvvvvvvvvv#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.......................#',
                '#.D.........^...........#',
                '####################....#',
                '#.....................###',
                '#.......................#',
                '#...................##..#',
                '#.P..............K......#',
                '####..##..##..###########',
                '####..##..##..###########'
            ],
            slots: [
                [block(4, 9), crumble(6, 12, 2, 2), pop(7, 11, 1, 0, 8)],
                [block(8, 9), crush(11, 8), fake(11, 12, 1, 2)],
                [block(12, 9), pop(15, 11, 1, 16), drop(15, 12, 2, 2)],
                [spring(21, 10), spring(20, 10), pop(21, 9)],
                [spring(15, 7), crush(15, 3), flag(16, 6)],
                [block(12, 4), pop(11, 6, 1, 0, 8), drop(8, 7, 2, 1)],
                [flee([13, 6]), pop(3, 6, 1, 24), crush(3, 3)]
            ]
        }
    ];

    const JOKES = [
        'Works on my machine.',
        'Who deploys on a Friday?',
        'Rolled back. Again.',
        'It passed in staging.',
        'LGTM, said nobody who looked.',
        'Hotfix for the hotfix.',
        'Pager 1 · Weekend 0.',
        'Skipped the tests to save time.',
        'Have you tried clearing the cache?',
        'git blame says it was you.',
        'Turns out prod is not staging.',
        'Merged on red. Bold move.',
        'The rollback needs a rollback.',
        '"Just a one-line change."',
        'Somebody please check the logs.',
        'It is fine. Everything is fine.'
    ];

    // ---------- pure rules (unit-tested) ----------
    function overlap(ax, ay, aw, ah, bx, by, bw, bh) {
        return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
    }

    function approach(v, target, delta) {
        return v < target ? Math.min(v + delta, target) : Math.max(v - delta, target);
    }

    function standAt(c, r) {
        return { x: c * T + (T - PW) / 2, y: (r + 1) * T - PH };
    }

    // mulberry32: tiny seeded PRNG so a run's trap picks can be replayed.
    function makeRng(seed) {
        let a = seed >>> 0;
        return () => {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // Any variant except the current one, chosen by r in [0, 1).
    function nextVariant(current, count, r) {
        if (count < 2) return current;
        const k = Math.min(count - 2, Math.floor(r * (count - 1)));
        return k >= current ? k + 1 : k;
    }

    function parseLevel(def, index) {
        const rows = def.map, n = index + 1;
        if (rows.length !== ROWS || rows.some(row => row.length !== COLS)) throw new Error(`Friday Deploy level ${n} must be ${COLS}x${ROWS}`);
        const base = new Uint8Array(COLS * ROWS);
        const lv = { name: def.name, clock: def.clock, base, spawn: null, home: null, checkpoints: [], slots: [] };
        let spawns = 0, homes = 0;
        for (let r = 0; r < ROWS; r++) {
            for (let c = 0; c < COLS; c++) {
                const ch = rows[r][c];
                if (!(ch in LEGEND)) throw new Error(`Friday Deploy level ${n}: unknown tile "${ch}"`);
                base[r * COLS + c] = LEGEND[ch];
                if (ch === 'P') {
                    lv.spawn = standAt(c, r);
                    spawns++;
                } else if (ch === 'D') {
                    lv.home = { x: c * T, y: r * T };
                    homes++;
                } else if (ch === 'K') {
                    lv.checkpoints.push({ x: c * T, y: r * T, spawn: standAt(c, r) });
                }
            }
        }
        if (spawns !== 1 || homes !== 1) throw new Error(`Friday Deploy level ${n} needs one P and one D`);
        const tile = (c, r) => (c < 0 || c >= COLS || r < 0 || r >= ROWS ? -1 : base[r * COLS + c]);
        const owner = new Int16Array(COLS * ROWS).fill(-1);
        lv.slots = (def.slots || []).map((variants, s) => {
            if (!variants.length) throw new Error(`Friday Deploy level ${n}: slot ${s + 1} is empty`);
            return variants.map(src => {
                const d = Object.assign({}, src);
                const bad = () => new Error(`Friday Deploy level ${n}: ${d.k} trap in slot ${s + 1} does not fit the map`);
                if (d.k === 'flee') {
                    d.spots = d.to.map(([c, r]) => {
                        if (tile(c, r) !== EMPTY) throw bad();
                        return { x: c * T, y: r * T };
                    });
                    return d;
                }
                for (let r = d.r; r < d.r + d.h; r++) {
                    for (let c = d.c; c < d.c + d.w; c++) {
                        const t = tile(c, r);
                        const ok = FLOOR_TRAPS[d.k] ? t === SOLID && (d.k !== 'spring' || tile(c, r - 1) === EMPTY)
                            : d.k === 'pop' || d.k === 'flag' ? t === EMPTY && tile(c, r + 1) === SOLID
                                : (d.k === 'block' || d.k === 'crush') && t === EMPTY;
                        if (!ok) throw bad();
                        if (d.k === 'crush') continue;
                        const i = r * COLS + c;
                        if (owner[i] >= 0 && owner[i] !== s) throw new Error(`Friday Deploy level ${n}: slots ${owner[i] + 1} and ${s + 1} share a tile`);
                        owner[i] = s;
                    }
                }
                if (d.k === 'crush') {
                    let r = d.r + 1;
                    while (r < ROWS && base[r * COLS + d.c] !== SOLID) r++;
                    d.land = (r - 1) * T;
                }
                return d;
            });
        });
        return lv;
    }

    // DOM-free platformer simulation, driven by tests/bots as well as the game.
    class FridaySim {
        constructor(levels, seed) {
            this.levels = (levels || LEVELS).map(parseLevel);
            this.rng = makeRng(seed === undefined ? Math.floor(Math.random() * 4294967296) : seed);
            this.solid = new Uint8Array(COLS * ROWS);
            this.at = new Int16Array(COLS * ROWS);
            this.p = { x: 0, y: 0, vx: 0, vy: 0, face: 1, ground: false };
            this.button = { x: 0, y: 0, fx: 0, fy: 0, idx: 0, slide: -1 };
            this.traps = [];
            this.spots = [];
            this.pick = [];
            this.marks = [];
            this.deaths = 0;
            this.rewired = 0;
            this.layout = 0;
            this.levelDeaths = this.levels.map(() => 0);
            this.time = 0;
            this.t = 0;
            this.acc = 0;
            this.done = false;
            this.left = false;
            this.right = false;
            this.jumpHeld = false;
            this.onDeath = null;
            this.onClear = null;
            this.onCheckpoint = null;
            this.onLevel = null;
            this.onCue = null;
            this.load(0);
        }

        load(index) {
            this.level = index;
            this.lv = this.levels[index];
            this.respawn = this.lv.spawn;
            this.checkpoint = -1;
            this.marks.length = 0;
            this.pick = this.lv.slots.map(variants => Math.floor(this.rng() * variants.length));
            this.layout++;
            this.clearing = 0;
            this.resetAttempt();
            if (this.onLevel) this.onLevel(index);
        }

        // Re-arm every trap from the current picks; only the slot that killed you has changed.
        resetAttempt() {
            const lv = this.lv, solid = this.solid, at = this.at;
            for (let i = 0; i < solid.length; i++) solid[i] = lv.base[i] === SOLID ? 1 : 0;
            at.fill(0);
            this.traps = [];
            this.spots = [lv.home];
            this.fleeSlot = -1;
            for (let s = 0; s < lv.slots.length; s++) {
                const def = lv.slots[s][this.pick[s]];
                if (def.k === 'flee') {
                    this.spots = [lv.home].concat(def.spots);
                    this.fleeSlot = s;
                    continue;
                }
                const id = this.traps.push({ def, slot: s, state: 0, t: 0, x: def.c * T, y: def.r * T, vy: 0, dir: 0 });
                if (def.k === 'crush') continue;
                for (let r = def.r; r < def.r + def.h; r++) {
                    for (let c = def.c; c < def.c + def.w; c++) {
                        at[r * COLS + c] = id;
                        if (def.k === 'fake') solid[r * COLS + c] = 0;
                    }
                }
            }
            const b = this.button, home = lv.home;
            b.x = b.fx = home.x;
            b.y = b.fy = home.y;
            b.idx = 0;
            b.slide = -1;
            const p = this.p;
            p.x = this.respawn.x;
            p.y = this.respawn.y;
            p.vx = 0;
            p.vy = 0;
            p.ground = false;
            this.coyote = 0;
            this.buffer = 0;
            this.launch = false;
            this.blame = -1;
            this.blameT = 0;
        }

        pressJump() {
            this.buffer = JUMP_BUFFER;
            this.jumpHeld = true;
        }

        releaseJump() {
            this.jumpHeld = false;
        }

        tileAt(ix, iy) {
            return ix < 0 || ix >= COLS || iy < 0 || iy >= ROWS ? EMPTY : this.lv.base[iy * COLS + ix];
        }

        solidAt(ix, iy) {
            if (ix < 0 || ix >= COLS || iy < 0) return true;
            return iy < ROWS && this.solid[iy * COLS + ix] === 1;
        }

        trapAt(ix, iy) {
            const id = ix < 0 || ix >= COLS || iy < 0 || iy >= ROWS ? 0 : this.at[iy * COLS + ix];
            return id ? this.traps[id - 1] : null;
        }

        setSolid(d, v) {
            for (let r = d.r; r < d.r + d.h; r++) {
                for (let c = d.c; c < d.c + d.w; c++) this.solid[r * COLS + c] = v;
            }
        }

        cue(name, x) {
            if (this.onCue) this.onCue(name, x);
        }

        // A trap fired: it takes the blame for any death in the next couple of seconds.
        trip(tr, sound) {
            this.blame = tr.slot;
            this.blameT = this.t;
            if (sound) this.cue(sound, (tr.def.c + tr.def.w / 2) * T);
        }

        update(dt) {
            if (this.done) return;
            this.acc = Math.min(this.acc + dt, 0.25);
            while (this.acc >= STEP && !this.done) {
                this.acc -= STEP;
                this.tick(STEP);
            }
        }

        tick(dt) {
            this.t += dt;
            if (this.clearing > 0) {
                if ((this.clearing -= dt) <= 0) {
                    if (this.level + 1 < this.levels.length) this.load(this.level + 1);
                    else this.done = true;
                }
                return;
            }
            this.time += dt;
            const p = this.p;
            const dir = (this.right ? 1 : 0) - (this.left ? 1 : 0);
            if (dir) p.face = dir;
            const rate = dir ? (p.ground ? ACCEL : AIR_ACCEL) : (p.ground ? FRICTION : AIR_DRAG);
            p.vx = approach(p.vx, dir * RUN, rate * dt);

            this.coyote = p.ground ? COYOTE : this.coyote - dt;
            this.buffer -= dt;
            if (this.buffer > 0 && this.coyote > 0) {
                p.vy = -JUMP_V;
                p.ground = false;
                this.coyote = 0;
                this.buffer = 0;
                this.cue('jump', p.x + PW / 2);
            }
            if (p.vy >= 0) this.launch = false;
            if (!this.jumpHeld && !this.launch && p.vy < -JUMP_CUT) p.vy = -JUMP_CUT;
            p.vy = Math.min(p.vy + GRAVITY * dt, MAX_FALL);

            this.moveX(p.vx * dt);
            p.ground = false;
            this.moveY(p.vy * dt);
            this.hazards(dt);
        }

        moveX(dx) {
            if (!dx) return;
            const p = this.p;
            p.x += dx;
            const y0 = Math.floor(p.y / T), y1 = Math.floor((p.y + PH - EPS) / T);
            const ix = Math.floor((dx > 0 ? p.x + PW - EPS : p.x) / T);
            for (let iy = y0; iy <= y1; iy++) {
                if (!this.solidAt(ix, iy)) continue;
                p.x = dx > 0 ? ix * T - PW : (ix + 1) * T;
                p.vx = 0;
                break;
            }
        }

        moveY(dy) {
            const p = this.p;
            const top = p.y;
            p.y += dy;
            const x0 = Math.floor(p.x / T), x1 = Math.floor((p.x + PW - EPS) / T);
            if (dy > 0) {
                const iy = Math.floor((p.y + PH - EPS) / T);
                for (let ix = x0; ix <= x1; ix++) {
                    if (!this.solidAt(ix, iy)) continue;
                    p.y = iy * T - PH;
                    p.vy = 0;
                    p.ground = true;
                    break;
                }
                if (p.ground) {
                    for (let ix = x0; ix <= x1; ix++) this.stepOn(ix, iy);
                }
            } else if (dy < 0) {
                const iy = Math.floor(p.y / T);
                for (let ix = x0; ix <= x1; ix++) {
                    const tr = this.trapAt(ix, iy);
                    if (tr && tr.def.k === 'block' && tr.state === 0 && top >= (iy + 1) * T - EPS) {
                        tr.state = 1;
                        this.setSolid(tr.def, 1);
                        this.trip(tr, 'bounce');
                    }
                }
                for (let ix = x0; ix <= x1; ix++) {
                    if (!this.solidAt(ix, iy)) continue;
                    p.y = (iy + 1) * T;
                    p.vy = 0;
                    break;
                }
            }
        }

        // Standing on a trap tile: crumbling floor starts to give, springs fire.
        stepOn(ix, iy) {
            const tr = this.trapAt(ix, iy), p = this.p;
            if (!tr || !this.solidAt(ix, iy)) return;
            if (tr.def.k === 'crumble' && tr.state === 0) {
                tr.state = 1;
                this.trip(tr, null);
            } else if (tr.def.k === 'spring' && p.x + PW - 3 > ix * T && p.x + 3 < (ix + 1) * T) {
                p.vy = -tr.def.vy;
                p.ground = false;
                this.launch = true;
                this.coyote = 0;
                this.buffer = 0;
                tr.state = 1;
                tr.t = 0;
                this.trip(tr, 'boing');
            }
        }

        // Player within `near` px of the trap's columns, feet at most `up` px above `top`.
        near(d, near, top, up) {
            const p = this.p, feet = p.y + PH;
            return p.x + PW > d.c * T - near && p.x < (d.c + d.w) * T + near && feet <= top + 2 && feet > top - up;
        }

        open(tr) {
            const d = tr.def;
            tr.state = 2;
            tr.vy = 0;
            tr.dir = this.p.x + PW / 2 < (d.c + d.w / 2) * T ? 1 : -1;
            this.setSolid(d, 0);
            this.trip(tr, 'drop');
        }

        // Cosmetic only: an opened floor falls or slides out of sight.
        sink(tr, dt) {
            const d = tr.def;
            if (d.k === 'slide') {
                tr.x += tr.dir * SLIDE_SPEED * dt;
            } else {
                tr.vy = Math.min(tr.vy + DROP_GRAVITY * dt, DROP_MAX);
                tr.y += tr.vy * dt;
            }
            if (tr.y >= H || Math.abs(tr.x - d.c * T) >= d.w * T) tr.state = 3;
        }

        // A crusher falls until it hits something solid, then stays there as a block.
        fall(tr, dt) {
            tr.vy = Math.min(tr.vy + DROP_GRAVITY * dt, DROP_MAX);
            tr.y += tr.vy * dt;
            const c = tr.def.c, iy = Math.floor((tr.y + T - EPS) / T);
            if (tr.y >= H) {
                tr.state = 3;
            } else if (this.solidAt(c, iy)) {
                tr.y = (iy - 1) * T;
                tr.vy = 0;
                tr.state = 2;
                this.solid[(iy - 1) * COLS + c] = 1;
                this.cue('crash', tr.x + T / 2);
            }
            const p = this.p;
            return overlap(p.x + 2, p.y + 2, PW - 4, PH - 4, tr.x, tr.y, T, T) && this.die(tr.slot);
        }

        spiked(ix, iy, top) {
            const p = this.p;
            return overlap(p.x + 2, p.y + 2, PW - 4, PH - 2, ix * T + 4, iy * T + top, T - 8, T - 14);
        }

        hazards(dt) {
            const p = this.p, lv = this.lv, traps = this.traps;
            for (let k = 0; k < traps.length; k++) {
                const tr = traps[k], d = tr.def;
                switch (d.k) {
                    case 'drop':
                    case 'slide':
                        if (tr.state === 0 && this.near(d, d.near, d.r * T, 3 * T)) this.open(tr);
                        else if (tr.state === 2) this.sink(tr, dt);
                        break;
                    case 'crumble':
                        if (tr.state === 1 && (tr.t += dt) >= d.delay) this.open(tr);
                        else if (tr.state === 2) this.sink(tr, dt);
                        break;
                    case 'pop':
                        if (tr.state === 0 && this.near(d, d.near, (d.r + 1) * T, d.up)) {
                            tr.state = 1;
                            this.trip(tr, 'slice');
                        } else if (tr.state === 1) {
                            tr.t += dt;
                        }
                        break;
                    case 'spring':
                        if (tr.state === 1) tr.t += dt;
                        break;
                    case 'crush':
                        if (tr.state === 0 && p.y > tr.y + T - 4 && p.y < d.land + T && p.x + PW > tr.x - d.lead && p.x < tr.x + T + d.lead) {
                            tr.state = 1;
                            this.trip(tr, null);
                        }
                        if (tr.state === 1 && this.fall(tr, dt)) return true;
                        break;
                }
            }

            const x0 = Math.max(0, Math.floor(p.x / T)), x1 = Math.min(COLS - 1, Math.floor((p.x + PW - EPS) / T));
            const y0 = Math.max(0, Math.floor(p.y / T)), y1 = Math.min(ROWS - 1, Math.floor((p.y + PH - EPS) / T));
            for (let iy = y0; iy <= y1; iy++) {
                for (let ix = x0; ix <= x1; ix++) {
                    const t = lv.base[iy * COLS + ix];
                    if (t === SPIKE && this.spiked(ix, iy, 14)) return this.die(-1);
                    if (t === CEIL && this.spiked(ix, iy, 0)) return this.die(-1);
                    const tr = this.trapAt(ix, iy);
                    if (!tr) continue;
                    if (tr.def.k === 'pop' && tr.state === 1 && this.spiked(ix, iy, 14)) return this.die(tr.slot);
                    if (tr.def.k === 'flag' && overlap(p.x, p.y, PW, PH, ix * T + 6, iy * T, T - 12, T)) return this.die(tr.slot);
                    if (tr.def.k === 'fake' && tr.state === 0) {
                        tr.state = 1;
                        this.trip(tr, null);
                    }
                }
            }
            if (p.y > H) return this.die(-1);

            for (let k = 0; k < lv.checkpoints.length; k++) {
                const c = lv.checkpoints[k];
                if (k === this.checkpoint || !overlap(p.x, p.y, PW, PH, c.x + 6, c.y, T - 12, T)) continue;
                this.checkpoint = k;
                this.respawn = c.spawn;
                if (this.onCheckpoint) this.onCheckpoint(k);
            }

            const b = this.button, spots = this.spots;
            if (b.slide >= 0) {
                b.slide = Math.min(1, b.slide + dt / FLEE_TIME);
                const to = spots[b.idx], e = 1 - (1 - b.slide) * (1 - b.slide);
                b.x = b.fx + (to.x - b.fx) * e;
                b.y = b.fy + (to.y - b.fy) * e;
                if (b.slide >= 1) b.slide = -1;
                return false;
            }
            const dx = p.x + PW / 2 - (b.x + T / 2), dy = p.y + PH / 2 - (b.y + T / 2);
            // Only flee from someone on the button's own floor, not from a jump on the floor below.
            if (b.idx + 1 < spots.length && p.y + PH <= b.y + T + 4 && dx * dx + dy * dy < FLEE_RADIUS * FLEE_RADIUS) {
                b.fx = b.x;
                b.fy = b.y;
                b.idx++;
                b.slide = 0;
                this.blame = this.fleeSlot;
                this.blameT = this.t;
                this.cue('flow', b.x + T / 2);
            } else if (overlap(p.x, p.y, PW, PH, b.x + 4, b.y + 8, T - 8, T - 8)) {
                this.clearing = CLEAR_PAUSE;
                if (this.onClear) this.onClear(this.level);
                return true;
            }
            return false;
        }

        die(slot) {
            const p = this.p;
            if (slot < 0 && this.blame >= 0 && this.t - this.blameT <= BLAME_TIME) slot = this.blame;
            this.deaths++;
            this.levelDeaths[this.level]++;
            const x = p.x + PW / 2, y = Math.min(H - 8, p.y + PH / 2);
            if (this.marks.length >= MAX_MARKS) this.marks.shift();
            this.marks.push({ x, y });
            const rewired = slot >= 0 && this.rewire(slot);
            this.resetAttempt();
            if (this.onDeath) this.onDeath(x, y, this.deaths, rewired);
            return true;
        }

        // The trap that got you turns into something else for the next attempt.
        rewire(slot) {
            const next = nextVariant(this.pick[slot], this.lv.slots[slot].length, this.rng());
            if (next === this.pick[slot]) return false;
            this.pick[slot] = next;
            this.rewired++;
            this.layout++;
            return true;
        }
    }

    function formatTime(s) {
        const tenths = Math.round(Math.max(0, s) * 10);
        const rest = ((tenths % 600) / 10).toFixed(1);
        return `${Math.floor(tenths / 600)}:${rest.length < 4 ? '0' : ''}${rest}`;
    }

    function ratingFor(deaths) {
        if (deaths === 0) return '😇 Zero-Incident Release';
        if (deaths <= 15) return '🚀 Release Captain';
        if (deaths <= 35) return '🛠️ Seasoned On-Caller';
        if (deaths <= 75) return '☕ Needs More Coffee';
        return '🔥 This Is Fine';
    }

    // ---------- presentation (flat two-tone troll-platformer look) ----------
    const PALETTES = {
        light: { bg: '#f2a65a', ink: '#1b1410', faint: 'rgba(27, 20, 16, 0.09)', soft: 'rgba(27, 20, 16, 0.5)', mark: 'rgba(27, 20, 16, 0.35)', text: '#1b1410', sub: '#3d2412', flash: '#fff4e0' },
        dark: { bg: '#17120e', ink: '#f2a65a', faint: 'rgba(242, 166, 90, 0.07)', soft: 'rgba(242, 166, 90, 0.55)', mark: 'rgba(242, 166, 90, 0.35)', text: '#f7e8cf', sub: '#d9bf99', flash: '#f2a65a' }
    };
    const DASH = [4, 4], NO_DASH = [];
    const MAX_PARTICLES = 32;
    const FLASH_TIME = 0.12;
    const HEAVY = '"Arial Black", "Segoe UI Black", "Segoe UI", system-ui, sans-serif';
    const MONO = '"Share Tech Mono", "Courier New", monospace';
    const F_WATERMARK = `900 96px ${HEAVY}`;
    const F_CLEAR = `900 40px ${HEAVY}`;
    const F_BANNER = `900 26px ${HEAVY}`;
    const F_SUB = '700 15px "Segoe UI", system-ui, sans-serif';
    const F_TOAST = `900 16px ${HEAVY}`;
    const F_GHOST = `900 18px ${HEAVY}`;
    const F_SMALL = `700 12px ${MONO}`;
    const F_TAG = `700 10px ${MONO}`;

    const S = `#typingGame[data-game="${ID}"]`;
    const CSS = `
${S} .gk-fridaydeploy {
    --fd-bg: #17120e; --fd-ink: #f2a65a; --fd-text: #f7e8cf; --fd-sub: #d9bf99; --fd-on: #17120e;
    --primary-color: var(--fd-ink); --text-primary: var(--fd-text); --text-secondary: var(--fd-sub); --glass-border: var(--fd-ink);
    background: var(--fd-bg); color: var(--fd-text);
    border: 3px solid var(--fd-ink); border-radius: 6px; box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none;
}
body.light-theme ${S} .gk-fridaydeploy { --fd-bg: #f8ead2; --fd-ink: #1b1410; --fd-text: #1b1410; --fd-sub: #4a3626; --fd-on: #f8ead2; }
${S} .gk-over.gk-fridaydeploy { width: calc(100% - 2rem); max-width: 640px; margin: 1rem auto; padding: clamp(1.25rem, 4vw, 2rem); }
${S} .gk-fridaydeploy .game-header { border-bottom: 3px solid var(--fd-ink); }
${S} .gk-fridaydeploy .game-header h3, ${S} .gk-fridaydeploy h2, ${S} .gk-fridaydeploy .game-start-screen h4 { font-family: ${HEAVY}; font-weight: 900; color: var(--fd-text); text-transform: uppercase; letter-spacing: 0.5px; text-shadow: none; }
${S} .gk-fridaydeploy .game-start-screen h4 { font-size: clamp(1.8rem, 7vw, 2.6rem); }
${S} .gk-fridaydeploy h2 i, ${S} .gk-fridaydeploy .game-header h3 i, ${S} .gk-fridaydeploy .game-icon-large { color: var(--fd-ink); text-shadow: none; }
${S} .gk-fridaydeploy .game-icon-large { animation: none; }
${S} .gk-fridaydeploy .btn-back, ${S} .gk-fridaydeploy .game-close, ${S} .gk-fridaydeploy .btn-player-name { min-width: 44px; min-height: 44px; border-radius: 4px; background: transparent; border: 2px solid var(--fd-ink); color: var(--fd-text); font-weight: 800; box-shadow: none; }
${S} .gk-fridaydeploy .btn-back:hover, ${S} .gk-fridaydeploy .game-close:hover, ${S} .gk-fridaydeploy .btn-player-name:hover { background: var(--fd-ink); border-color: var(--fd-ink); color: var(--fd-on); transform: none; }
${S} .gk-fridaydeploy .game-start-screen, ${S} .gk-fridaydeploy .game-description { color: var(--fd-text); }
${S} .gk-fridaydeploy .gk-howto, ${S} .gk-fridaydeploy .gk-hint { color: var(--fd-sub); }
${S} .gk-fridaydeploy .gk-howto strong { color: var(--fd-text); }
${S} .gk-fridaydeploy kbd { background: var(--fd-ink); color: var(--fd-on); border: none; border-radius: 3px; box-shadow: none; font-weight: 800; }
${S} .gk-fridaydeploy .highscore-preview { background: transparent; border: 2px solid var(--fd-ink); border-radius: 4px; }
${S} .gk-fridaydeploy .score-preview-item, ${S} .gk-fridaydeploy .score-preview-item.personal, ${S} .gk-fridaydeploy .score-preview-item.global { background: transparent; border: 2px solid var(--fd-ink); border-radius: 4px; color: var(--fd-text); }
${S} .gk-fridaydeploy .score-preview-label, ${S} .gk-fridaydeploy .score-preview-name, ${S} .gk-fridaydeploy .score-preview-empty { opacity: 1; color: var(--fd-sub); }
${S} .gk-fridaydeploy .score-preview-icon, ${S} .gk-fridaydeploy .score-preview-value, ${S} .gk-fridaydeploy .score-preview-item.global .score-preview-icon, ${S} .gk-fridaydeploy .score-preview-item.global .score-preview-value,
${S} .gk-fridaydeploy .score-preview-item.personal .score-preview-icon, ${S} .gk-fridaydeploy .score-preview-item.personal .score-preview-value { opacity: 1; color: var(--fd-text); }
${S} .gk-fridaydeploy .score-preview-value { font-family: ${HEAVY}; font-weight: 900; }
${S} .gk-fridaydeploy .btn-view-leaderboard, ${S} .gk-fridaydeploy .btn.btn-secondary { min-height: 44px; border-radius: 4px; background: transparent; border: 3px solid var(--fd-ink); color: var(--fd-text); font-weight: 800; box-shadow: none; }
${S} .gk-fridaydeploy .btn-view-leaderboard:hover, ${S} .gk-fridaydeploy .btn.btn-secondary:hover { background: var(--fd-ink); border-color: var(--fd-ink); color: var(--fd-on); box-shadow: none; transform: none; }
${S} .gk-fridaydeploy .btn-game-start, ${S} .gk-fridaydeploy .btn.btn-primary {
    min-height: 48px; padding: 0.8rem 2.2rem; border-radius: 4px; background: var(--fd-ink); color: var(--fd-on); border: 3px solid var(--fd-ink);
    font-family: ${HEAVY}; font-weight: 900; text-transform: uppercase; letter-spacing: 1px; box-shadow: none;
}
${S} .gk-fridaydeploy .btn-game-start:hover, ${S} .gk-fridaydeploy .btn.btn-primary:hover { background: transparent; color: var(--fd-text); box-shadow: none; transform: none; }
${S} .gk-fridaydeploy .btn::before { display: none; }
${S} .gk-fridaydeploy button:focus-visible, ${S} .gk-fridaydeploy .gk-canvas:focus-visible { outline: 3px solid var(--fd-text); outline-offset: 3px; }
${S} .gk-fridaydeploy .gk-stat { background: transparent; border: 2px solid var(--fd-ink); border-radius: 4px; color: var(--fd-text); font-weight: 700; }
${S} .gk-fridaydeploy .gk-stat i { color: var(--fd-ink); }
${S} .gk-fridaydeploy .gk-stat b { font-variant-numeric: tabular-nums; }
${S} .gk-fridaydeploy .gk-stat.fd-deaths { background: var(--fd-ink); color: var(--fd-on); font-family: ${HEAVY}; font-weight: 900; font-size: 1.15rem; padding: 0.45rem 1rem; text-transform: uppercase; }
${S} .gk-fridaydeploy .gk-stat.fd-deaths i { color: var(--fd-on); }
${S} .gk-fridaydeploy .gk-canvas { border: 3px solid var(--fd-ink); border-radius: 0; box-shadow: none; }
${S} .gk-fridaydeploy .gk-record { background: var(--fd-ink); color: var(--fd-on); border: none; border-radius: 4px; }
${S} .gk-fridaydeploy .final-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.75rem; margin: 1.25rem 0; color: var(--fd-text); }
${S} .gk-fridaydeploy .stat-item { display: flex; align-items: center; gap: 0.75rem; text-align: left; padding: 0.85rem 1rem; background: transparent; border: 2px solid var(--fd-ink); border-radius: 4px; }
${S} .gk-fridaydeploy .stat-item i { color: var(--fd-ink); font-size: 1.2rem; }
${S} .gk-fridaydeploy .stat-label { color: var(--fd-sub); opacity: 1; }
${S} .gk-fridaydeploy .stat-value { color: var(--fd-text); font-family: ${HEAVY}; font-weight: 900; font-size: 1.3rem; }
${S} .gk-fridaydeploy .stat-item:first-child { grid-column: 1 / -1; justify-content: center; background: var(--fd-ink); }
${S} .gk-fridaydeploy .stat-item:first-child i, ${S} .gk-fridaydeploy .stat-item:first-child .stat-label, ${S} .gk-fridaydeploy .stat-item:first-child .stat-value { color: var(--fd-on); }
${S} .gk-fridaydeploy .stat-item:first-child .stat-value { font-size: 2.2rem; }
${S} .gk-fridaydeploy .rating { color: var(--fd-text); font-family: ${HEAVY}; font-weight: 900; }
${S} .gk-fridaydeploy .fd-pad { display: none; align-items: center; justify-content: space-between; gap: 1rem; max-width: 520px; margin: 0.75rem auto 0; user-select: none; -webkit-user-select: none; touch-action: none; }
${S} .gk-fridaydeploy.fd-touch .fd-pad { display: flex; }
${S} .gk-fridaydeploy .fd-group { display: flex; gap: 0.75rem; }
${S} .gk-fridaydeploy .fd-btn { width: 68px; height: 58px; border-radius: 4px; border: 3px solid var(--fd-ink); background: transparent; color: var(--fd-text); font-size: 1.35rem; cursor: pointer; touch-action: none; -webkit-tap-highlight-color: transparent; -webkit-touch-callout: none; box-shadow: none; }
${S} .gk-fridaydeploy .fd-jump { width: 88px; }
${S} .gk-fridaydeploy .fd-btn.on { background: var(--fd-ink); color: var(--fd-on); }
@media (max-width: 520px) {
    ${S} .gk-over.gk-fridaydeploy { width: 100%; margin: 0; }
    ${S} .gk-fridaydeploy .gk-stat.fd-deaths { font-size: 1rem; padding: 0.4rem 0.75rem; }
    ${S} .gk-fridaydeploy .fd-btn { width: 60px; }
    ${S} .gk-fridaydeploy .fd-jump { width: 76px; }
}
@media (prefers-reduced-motion: reduce) {
    ${S} .gk-fridaydeploy button:hover, ${S} .gk-fridaydeploy button:active { transform: none !important; }
}
`;

    function drawBlock(c, x, y, pal) {
        c.fillStyle = pal.ink;
        c.fillRect(x, y, T, T);
    }

    function drawSpikes(c, x, y, pal, down) {
        const base = down ? y : y + T, tip = down ? y + T - 13 : y + 13;
        c.fillStyle = pal.ink;
        c.beginPath();
        for (let k = 0; k < 3; k++) {
            const sx = x + 2 + k * 28 / 3;
            c.moveTo(sx, base);
            c.lineTo(sx + 14 / 3, tip);
            c.lineTo(sx + 28 / 3, base);
        }
        c.fill();
    }

    function drawFlag(c, x, y, pal, on, wave) {
        c.fillStyle = pal.ink;
        c.fillRect(x + 8, y + 2, 3, T - 2);
        c.beginPath();
        c.moveTo(x + 11, y + 3);
        c.lineTo(x + 27, y + 9 + wave);
        c.lineTo(x + 11, y + 15);
        c.closePath();
        if (on) {
            c.fill();
        } else {
            c.lineWidth = 2;
            c.strokeStyle = pal.ink;
            c.stroke();
        }
    }

    function panFor(x) {
        return Math.max(-0.5, Math.min(0.5, x / W - 0.5));
    }

    class FridayDeploy {
        constructor(hub) {
            this.hub = hub;
            this.scoreManager = new HighScoreManager('fridayDeploy', 'lower');
            this.maxScore = MAX_DEATHS;
            this.sim = null;
        }

        async start() {
            const K = root.GameKit;
            K.style(ID, CSS);
            const screen = await K.startScreen(this, {
                title: 'Friday Deploy',
                icon: 'rocket',
                description: 'It is Friday afternoon and prod needs “one tiny change”. 😈 Five short levels where nothing is what it looks like — and the trap that gets you rewires itself before your next try.',
                howTo: [
                    '<strong>Move:</strong> <kbd>←</kbd> <kbd>→</kbd> or <kbd>A</kbd> <kbd>D</kbd> · <strong>Jump:</strong> <kbd>Space</kbd>, <kbd>↑</kbd> or <kbd>W</kbd> (hold for a higher jump).',
                    'On touch screens use the on-screen ◀ ▶ and jump buttons.',
                    'Press the <strong>DEPLOY</strong> button to clear a level. It may not want to be pressed.',
                    'Floors lie, blocks appear out of nowhere, spikes hide and not every flag is your friend. You respawn instantly at the start or the last real flag you touched.',
                    'Memorising will not save you: whatever killed you turns into a different trap next time. Expect to die. A lot.',
                    'Your death count is public: the fewest deaths to ship all 5 levels tops the leaderboard. Quitting early submits nothing.'
                ]
            });
            if (!screen || this.hub.currentGame !== this) return;
            screen.querySelector('#gkStart').addEventListener('click', () => this.begin());
        }

        begin() {
            const K = root.GameKit;
            const st = K.stage(this, {
                title: 'Friday Deploy',
                icon: 'rocket',
                width: W,
                height: H,
                hint: '<kbd>←</kbd> <kbd>→</kbd> / <kbd>A</kbd> <kbd>D</kbd> move · <kbd>Space</kbd> / <kbd>↑</kbd> jump (hold = higher) · the trap that gets you rewires itself',
                hudHTML: `
                    <span class="gk-stat"><i class="fas fa-layer-group"></i> Level <b data-fd="level">1</b>/${LEVELS.length}</span>
                    <span class="gk-stat fd-deaths"><i class="fas fa-skull"></i> Deaths <b data-fd="deaths">0</b></span>
                    <span class="gk-stat"><i class="fas fa-stopwatch"></i> <b data-fd="time">0:00.0</b></span>`
            });
            this.ctx = st.ctx;
            this.canvas = st.canvas;
            this.stageRoot = st.root;
            this.hudLevel = st.hud.querySelector('[data-fd="level"]');
            this.hudDeaths = st.hud.querySelector('[data-fd="deaths"]');
            this.hudTime = st.hud.querySelector('[data-fd="time"]');
            this.reduceMotion = K.reducedMotion();
            this.dpr = Math.min(2, root.devicePixelRatio || 1);
            this.layer = document.createElement('canvas');
            this.layer.width = Math.round(W * this.dpr);
            this.layer.height = Math.round(H * this.dpr);
            this.layerKey = '';
            this.keys = { left: false, right: false, jump: false };
            this.pads = { left: false, right: false, jump: false };
            this.toast = { text: '', sub: '', width: 0, life: 0 };
            this.banner = { text: '', sub: '', life: 0 };
            this.particles = [];
            for (let i = 0; i < MAX_PARTICLES; i++) this.particles.push({ x: 0, y: 0, vx: 0, vy: 0, life: 0 });
            this.shake = 0;
            this.flash = 0;
            this.flagPulse = 0;
            this.shown = { level: -1, deaths: -1, tenths: -1 };
            this.state = 'playing';

            const sim = this.sim = new FridaySim();
            sim.onDeath = (x, y, n, rewired) => this.onDeath(x, y, n, rewired);
            sim.onLevel = i => this.onLevel(i);
            sim.onCheckpoint = k => {
                this.flagPulse = 0.6;
                K.sfx('flag', { pan: panFor(sim.lv.checkpoints[k].x + T / 2) });
            };
            sim.onCue = (name, x) => K.sfx(name, { pan: panFor(x) });
            sim.onClear = i => {
                if (i + 1 < LEVELS.length) K.sfx('levelUp');
            };
            this.onLevel(0);

            this.buildPad(st);
            K.input(this, this.canvas, {
                onKey: (e, down) => this.onKey(e, down),
                onPointer: (type, x, y, e) => {
                    if (type === 'down' && e && e.pointerType === 'touch') this.stageRoot.classList.add('fd-touch');
                }
            });
            const release = () => this.releaseAll();
            root.addEventListener('blur', release);
            document.addEventListener('visibilitychange', release);
            K.track(this, () => {
                root.removeEventListener('blur', release);
                document.removeEventListener('visibilitychange', release);
            });
            K.loop(this, dt => this.update(dt), () => this.render());
            this.canvas.focus({ preventScroll: true });
        }

        buildPad(st) {
            const pad = document.createElement('div');
            pad.className = 'fd-pad';
            pad.innerHTML = `
                <div class="fd-group">
                    <button type="button" class="fd-btn" data-fd="left" tabindex="-1" aria-label="Move left"><i class="fas fa-chevron-left"></i></button>
                    <button type="button" class="fd-btn" data-fd="right" tabindex="-1" aria-label="Move right"><i class="fas fa-chevron-right"></i></button>
                </div>
                <button type="button" class="fd-btn fd-jump" data-fd="jump" tabindex="-1" aria-label="Jump"><i class="fas fa-arrow-up"></i></button>`;
            st.body.insertAdjacentElement('afterend', pad);
            if (root.matchMedia && root.matchMedia('(pointer: coarse)').matches) st.root.classList.add('fd-touch');
            const ac = new AbortController();
            const opts = { signal: ac.signal };
            root.GameKit.track(this, () => ac.abort());
            pad.addEventListener('contextmenu', e => e.preventDefault(), opts);
            pad.querySelectorAll('[data-fd]').forEach(btn => {
                const name = btn.dataset.fd;
                const press = on => e => {
                    if (e.cancelable) e.preventDefault();
                    if (on && btn.setPointerCapture) {
                        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* capture is optional */ }
                    }
                    btn.classList.toggle('on', on);
                    this.setControl(this.pads, name, on);
                };
                btn.addEventListener('pointerdown', press(true), opts);
                btn.addEventListener('pointerup', press(false), opts);
                btn.addEventListener('pointercancel', press(false), opts);
                btn.addEventListener('lostpointercapture', press(false), opts);
            });
            this.pad = pad;
        }

        // ---------- input ----------
        onKey(e, down) {
            const k = e.key;
            let name = null;
            if (k === 'ArrowLeft' || k === 'a' || k === 'A') name = 'left';
            else if (k === 'ArrowRight' || k === 'd' || k === 'D') name = 'right';
            else if (k === ' ' || k === 'Spacebar' || k === 'ArrowUp' || k === 'w' || k === 'W' || k === 'z' || k === 'Z') name = 'jump';
            if (!name) return;
            e.preventDefault();
            if (down && e.repeat) return;
            this.setControl(this.keys, name, down);
        }

        setControl(source, name, on) {
            if (source[name] === on) return;
            source[name] = on;
            const sim = this.sim;
            if (!sim) return;
            sim.left = this.keys.left || this.pads.left;
            sim.right = this.keys.right || this.pads.right;
            if (name === 'jump' && on && this.state === 'playing') sim.pressJump();
            sim.jumpHeld = this.keys.jump || this.pads.jump;
        }

        releaseAll() {
            for (const name of ['left', 'right', 'jump']) {
                this.setControl(this.keys, name, false);
                this.setControl(this.pads, name, false);
            }
            if (this.pad) this.pad.querySelectorAll('.on').forEach(btn => btn.classList.remove('on'));
        }

        // ---------- events from the sim ----------
        onLevel(i) {
            const lv = LEVELS[i];
            this.banner.text = `LEVEL ${i + 1} · ${lv.name.toUpperCase()}`;
            this.banner.sub = `Friday ${lv.clock} — ship it before the weekend`;
            this.banner.life = 2.2;
        }

        onDeath(x, y, n, rewired) {
            const ctx = this.ctx;
            root.GameKit.sfx('death', { pan: panFor(x) });
            this.toast.text = JOKES[(n - 1) % JOKES.length];
            this.toast.sub = `Death #${n}${rewired ? ' · trap rewired' : ''}`;
            this.toast.life = 1.6;
            ctx.font = F_TOAST;
            this.toast.width = ctx.measureText(this.toast.text).width + 48;
            let left = 14;
            for (let i = 0; i < this.particles.length && left > 0; i++) {
                const pt = this.particles[i];
                if (pt.life > 0) continue;
                const a = (left / 14) * Math.PI * 2;
                pt.x = x; pt.y = y;
                pt.vx = Math.cos(a) * (90 + (left % 3) * 40);
                pt.vy = Math.sin(a) * (90 + (left % 3) * 40) - 120;
                pt.life = 0.6;
                left--;
            }
            if (!this.reduceMotion) {
                this.shake = 0.18;
                this.flash = FLASH_TIME;
            }
        }

        // ---------- loop ----------
        update(dt) {
            const sim = this.sim;
            if (!sim) return;
            if (this.state === 'playing') {
                sim.update(dt);
                if (sim.done) {
                    this.finish();
                    return;
                }
            }
            if (this.toast.life > 0) this.toast.life -= dt;
            if (this.banner.life > 0) this.banner.life -= dt;
            if (this.shake > 0) this.shake -= dt;
            if (this.flash > 0) this.flash -= dt;
            if (this.flagPulse > 0) this.flagPulse -= dt;
            for (let i = 0; i < this.particles.length; i++) {
                const pt = this.particles[i];
                if (pt.life <= 0) continue;
                pt.life -= dt;
                pt.vy += 700 * dt;
                pt.x += pt.vx * dt;
                pt.y += pt.vy * dt;
            }
        }

        finish() {
            this.state = 'done';
            const sim = this.sim;
            const deaths = sim.deaths;
            root.GameKit.finish(this, {
                score: Math.min(deaths, MAX_DEATHS),
                won: true,
                scoreLabel: 'Deaths',
                title: deaths === 0 ? 'Flawless Friday deploy!' : 'Deployed. Weekend saved.',
                stats: [
                    { icon: 'stopwatch', label: 'Time', value: formatTime(Math.floor(sim.time * 10) / 10) },
                    { icon: 'random', label: 'Traps rewired', value: sim.rewired }
                ].concat(
                    LEVELS.map((lv, i) => ({ icon: 'skull', label: `L${i + 1} ${lv.name}`, value: sim.levelDeaths[i] }))
                ),
                rating: ratingFor(deaths)
            });
        }

        // ---------- rendering ----------
        // Static layer: walls and visible spikes. Trap tiles are left out and drawn live so they can move.
        paintLayer(pal, sim) {
            const c = this.layer.getContext('2d'), lv = sim.lv;
            c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
            c.fillStyle = pal.bg;
            c.fillRect(0, 0, W, H);
            c.fillStyle = pal.faint;
            c.font = F_WATERMARK;
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.fillText(`FRI ${lv.clock}`, W / 2, H / 2);
            for (let i = 0; i < lv.base.length; i++) {
                const t = lv.base[i];
                const x = (i % COLS) * T, y = Math.floor(i / COLS) * T;
                if (t === SOLID && !sim.at[i]) drawBlock(c, x, y, pal);
                else if (t === SPIKE) drawSpikes(c, x, y, pal, false);
                else if (t === CEIL) drawSpikes(c, x, y, pal, true);
            }
        }

        render() {
            const ctx = this.ctx, sim = this.sim;
            if (!ctx || !sim) return;
            const light = root.GameKit.isLight();
            const pal = light ? PALETTES.light : PALETTES.dark;
            const lv = sim.lv;
            const key = `${sim.level}:${sim.layout}${light ? 'L' : 'D'}`;
            if (this.layerKey !== key) {
                this.paintLayer(pal, sim);
                this.layerKey = key;
            }
            ctx.save();
            if (this.shake > 0) {
                const s = this.shake * 22;
                ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
            }
            ctx.drawImage(this.layer, 0, 0, W, H);
            this.drawDynamic(ctx, pal, sim);
            this.drawMarks(ctx, pal, sim);
            this.drawCheckpoints(ctx, pal, lv, sim);
            this.drawButton(ctx, pal, sim);
            this.drawPlayer(ctx, pal, sim);
            this.drawParticles(ctx, pal);
            ctx.restore();
            if (this.flash > 0) {
                ctx.globalAlpha = (this.flash / FLASH_TIME) * 0.35;
                ctx.fillStyle = pal.flash;
                ctx.fillRect(0, 0, W, H);
                ctx.globalAlpha = 1;
            }
            this.drawText(ctx, pal, sim);
            this.syncHud();
        }

        // Hidden traps look exactly like the tiles around them (or like nothing) until they fire.
        drawDynamic(ctx, pal, sim) {
            const traps = sim.traps;
            for (let k = 0; k < traps.length; k++) {
                const tr = traps[k], d = tr.def;
                const x = d.c * T, y = d.r * T, w = d.w * T, h = d.h * T;
                switch (d.k) {
                    case 'drop':
                    case 'slide':
                    case 'crumble':
                        if (tr.state < 2) {
                            const jx = tr.state === 1 && !this.reduceMotion ? Math.sin(sim.t * 90 + d.c) * 1.5 : 0;
                            ctx.fillStyle = pal.ink;
                            ctx.fillRect(x + jx, y, w, h);
                        } else if (tr.state === 2) {
                            ctx.fillStyle = pal.ink;
                            if (d.k === 'slide') {
                                const sx = Math.max(x, tr.x), ex = Math.min(x + w, tr.x + w);
                                if (ex > sx) ctx.fillRect(sx, y, ex - sx, h);
                            } else {
                                ctx.fillRect(x, tr.y, w, h);
                            }
                        }
                        break;
                    case 'fake':
                        if (tr.state === 0) {
                            ctx.fillStyle = pal.ink;
                            ctx.fillRect(x, y, w, h);
                        } else {
                            ctx.strokeStyle = pal.soft;
                            ctx.lineWidth = 2;
                            ctx.setLineDash(DASH);
                            ctx.strokeRect(x + 2, y + 2, w - 4, Math.min(h, T) - 4);
                            ctx.setLineDash(NO_DASH);
                        }
                        break;
                    case 'spring':
                        drawBlock(ctx, x, y, pal);
                        if (tr.state === 1 && tr.t < 0.4) {
                            const lift = this.reduceMotion ? 8 : Math.round(12 * (1 - tr.t / 0.4));
                            ctx.strokeStyle = pal.ink;
                            ctx.lineWidth = 3;
                            ctx.beginPath();
                            for (let z = 0; z <= 4; z++) ctx.lineTo(x + (z % 2 ? 22 : 10), y - (z * lift) / 4);
                            ctx.stroke();
                            ctx.fillStyle = pal.ink;
                            ctx.fillRect(x + 4, y - lift - 3, T - 8, 3);
                        }
                        break;
                    case 'pop':
                        if (tr.state === 1) {
                            const rise = this.reduceMotion ? 1 : Math.min(1, tr.t / 0.08);
                            for (let c = 0; c < d.w; c++) drawSpikes(ctx, x + c * T, y + (1 - rise) * 19, pal, false);
                        }
                        break;
                    case 'block':
                        if (tr.state === 1) {
                            drawBlock(ctx, x, y, pal);
                            ctx.fillStyle = pal.bg;
                            ctx.font = F_GHOST;
                            ctx.textAlign = 'center';
                            ctx.textBaseline = 'middle';
                            ctx.fillText('?', x + T / 2, y + T / 2 + 1);
                        }
                        break;
                    case 'crush':
                        if (tr.state === 1 || tr.state === 2) drawBlock(ctx, tr.x, tr.y, pal);
                        break;
                    case 'flag':
                        drawFlag(ctx, x, y, pal, false, 0);
                        break;
                }
            }
        }

        drawMarks(ctx, pal, sim) {
            ctx.strokeStyle = pal.mark;
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let i = 0; i < sim.marks.length; i++) {
                const m = sim.marks[i];
                ctx.moveTo(m.x - 4, m.y - 4); ctx.lineTo(m.x + 4, m.y + 4);
                ctx.moveTo(m.x + 4, m.y - 4); ctx.lineTo(m.x - 4, m.y + 4);
            }
            ctx.stroke();
        }

        // Flag outline = not reached yet, solid = active respawn point.
        drawCheckpoints(ctx, pal, lv, sim) {
            for (let k = 0; k < lv.checkpoints.length; k++) {
                const c = lv.checkpoints[k];
                const on = sim.checkpoint === k;
                const wave = on && this.flagPulse > 0 && !this.reduceMotion ? Math.sin(this.flagPulse * 30) * 2 : 0;
                drawFlag(ctx, c.x, c.y, pal, on, wave);
            }
        }

        drawButton(ctx, pal, sim) {
            const b = sim.button;
            const x = b.x, y = b.y;
            if (!this.reduceMotion) {
                ctx.globalAlpha = 0.35 + 0.25 * Math.sin(sim.t * 5);
                ctx.strokeStyle = pal.ink;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(x + T / 2, y + 21, 15, Math.PI, 0);
                ctx.stroke();
                ctx.globalAlpha = 1;
            }
            ctx.fillStyle = pal.ink;
            ctx.fillRect(x + 5, y + 21, 22, 11);
            ctx.beginPath();
            ctx.arc(x + T / 2, y + 21, 10, Math.PI, 0);
            ctx.fill();
            ctx.fillStyle = pal.bg;
            ctx.fillRect(x + 5, y + 21, 22, 2);
            ctx.fillRect(x + 10, y + 15, 3, 3);
            ctx.fillStyle = pal.text;
            ctx.font = F_TAG;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillText('DEPLOY', x + T / 2, y + 6);
        }

        // Blocky silhouette with cut-out eyes that look where you are heading.
        drawPlayer(ctx, pal, sim) {
            const p = sim.p;
            const x = Math.round(p.x), y = Math.round(p.y);
            const moving = p.ground && Math.abs(p.vx) > 20;
            const step = moving ? Math.floor(sim.t * 12) % 2 : 0;
            ctx.fillStyle = pal.ink;
            ctx.fillRect(x + 1, y, PW - 2, 21);
            if (p.ground) {
                ctx.fillRect(x + 3, y + 21, 5, 5 - step * 2);
                ctx.fillRect(x + 12, y + 21, 5, 3 + step * 2);
            } else {
                ctx.fillRect(x + 1, y + 21, 5, 4);
                ctx.fillRect(x + 14, y + 21, 5, 4);
            }
            const ex = x + PW / 2 + p.face * 3;
            ctx.fillStyle = pal.bg;
            ctx.fillRect(ex - 6, y + 6, 3, 5);
            ctx.fillRect(ex + 3, y + 6, 3, 5);
        }

        drawParticles(ctx, pal) {
            ctx.fillStyle = pal.ink;
            for (let i = 0; i < this.particles.length; i++) {
                const pt = this.particles[i];
                if (pt.life <= 0) continue;
                ctx.globalAlpha = Math.min(1, pt.life * 2);
                ctx.fillRect(Math.round(pt.x) - 3, Math.round(pt.y) - 3, 6, 6);
            }
            ctx.globalAlpha = 1;
        }

        drawText(ctx, pal, sim) {
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (sim.clearing > 0) {
                ctx.globalAlpha = Math.min(1, sim.clearing * 3);
                ctx.fillStyle = pal.text;
                ctx.font = F_CLEAR;
                ctx.fillText(sim.level + 1 < LEVELS.length ? 'DEPLOYED ✓' : 'SHIPPED! 🚀', W / 2, H * 0.4);
                ctx.globalAlpha = 1;
            } else if (this.banner.life > 0) {
                ctx.globalAlpha = Math.min(1, this.banner.life);
                ctx.fillStyle = pal.text;
                ctx.font = F_BANNER;
                ctx.fillText(this.banner.text, W / 2, 96);
                ctx.fillStyle = pal.sub;
                ctx.font = F_SUB;
                ctx.fillText(this.banner.sub, W / 2, 128);
                ctx.globalAlpha = 1;
            }
            const toast = this.toast;
            if (toast.life > 0) {
                ctx.globalAlpha = Math.min(1, toast.life * 2.5);
                const w = Math.round(toast.width), x = Math.round(W / 2 - w / 2), y = 44;
                ctx.fillStyle = pal.ink;
                ctx.fillRect(x, y, w, 36);
                ctx.fillStyle = pal.bg;
                ctx.font = F_TOAST;
                ctx.fillText(toast.text, W / 2, y + 19);
                ctx.fillStyle = pal.text;
                ctx.font = F_SMALL;
                ctx.fillText(toast.sub, W / 2, y + 50);
                ctx.globalAlpha = 1;
            }
        }

        syncHud() {
            const sim = this.sim;
            if (this.shown.level !== sim.level && this.hudLevel) this.hudLevel.textContent = (this.shown.level = sim.level) + 1;
            if (this.shown.deaths !== sim.deaths && this.hudDeaths) this.hudDeaths.textContent = this.shown.deaths = sim.deaths;
            const tenths = Math.floor(sim.time * 10);
            if (this.shown.tenths !== tenths && this.hudTime) {
                this.shown.tenths = tenths;
                this.hudTime.textContent = formatTime(tenths / 10);
            }
        }

        cleanup() {
            this.state = 'done';
            if (root.GameKit) root.GameKit.dispose(this);
            this.sim = null;
            this.ctx = null;
            this.layer = null;
            this.pad = null;
        }
    }

    const api = { FridaySim, parseLevel, overlap, approach, makeRng, nextVariant, formatTime, ratingFor, LEVELS, JOKES, T, COLS, ROWS, W, H, PW, PH, STEP, MAX_DEATHS };
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root.GameKit) root.GameKit.register(ID, FridayDeploy);
})(typeof window !== 'undefined' ? window : globalThis);
