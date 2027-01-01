// ===================================
// WORLD — ROOM EFFECTS
// Small touches around the room:
//   CubePuzzle   — the Rubik's cube on the desk scrambles itself, then solves
//   MugSteam     — the coffee mug steams for a while after a click
//   buildPoster  — a framed wall poster (with a drawn placeholder until the
//                  image file exists)
//   addLedGlow   — lights up the RGB LEDs printed on a texture (PC tower fans)
//   thud / tick  — very soft sounds through the site's shared output
// ===================================

const THREE = window.THREE;

// ---- sound (silent when sound is off or the browser hasn't allowed audio yet) ----
let bus = null;
function withAudio(fn) {
    try {
        const shared = window.soundSystem && window.soundSystem.output && window.soundSystem.output();
        if (!shared) return;
        if (!bus || bus.context !== shared.ctx) {
            bus = shared.ctx.createGain();
            bus.connect(shared.out);
        }
        fn(shared.ctx, bus);
    } catch (e) { /* sound is optional */ }
}

function tone(ctx, out, freq, dur, peak, type = 'sine', glideTo = 0) {
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
}

let lastThud = 0;
/** A ball landing: big balls thump, small ones tick. */
export function thud(speed, radius) {
    const now = performance.now();
    if (now - lastThud < 45) return;
    lastThud = now;
    withAudio((ctx, out) => {
        const peak = Math.min(0.32, 0.06 + speed * 0.04);
        if (radius > 0.08) tone(ctx, out, 95, 0.14, peak, 'sine', 60);
        else tone(ctx, out, 520, 0.05, peak * 0.6, 'triangle', 380);
    });
}

let lastTick = 0;
/** One turn of the cube. */
export function tick() {
    const now = performance.now();
    if (now - lastTick < 60) return;
    lastTick = now;
    withAudio((ctx, out) => tone(ctx, out, 1400, 0.03, 0.08, 'triangle', 900));
}

/** The computer switching on (rising) or off (falling) — very soft. */
export function powerBlip(on) {
    withAudio((ctx, out) => {
        if (on) tone(ctx, out, 440, 0.22, 0.07, 'sine', 880);
        else tone(ctx, out, 660, 0.26, 0.06, 'sine', 180);
    });
}

// ======================= RUBIK'S CUBE =======================
const AXES = ['x', 'y', 'z'];
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export class CubePuzzle {
    /**
     * Rebuilds the cube model as 26 cubies (black block + its stickers) so its
     * layers can turn. The original meshes stay and are shown whenever the cube
     * is solved; the cubies only appear while it's mixed up or turning.
     */
    constructor(cubeGroup) {
        this.ok = false;
        this.state = 'solved'; // solved | scrambling | scrambled | solving
        this.queue = [];
        this.anim = null;
        this.history = [];
        cubeGroup.updateMatrixWorld(true);
        let black = null;
        let colors = null;
        cubeGroup.traverse((o) => {
            if (!o.isMesh) return;
            if (/colou?r/i.test(o.name)) colors = o;
            else if (/black/i.test(o.name)) black = o;
        });
        if (!colors || !colors.geometry.attributes.position) return;
        this.originals = [black, colors].filter(Boolean);

        const geo = colors.geometry;
        geo.computeBoundingBox();
        const bb = geo.boundingBox;
        const size = bb.getSize(new THREE.Vector3());
        this.center = bb.getCenter(new THREE.Vector3());
        this.cell = (size.x + size.y + size.z) / 9;

        this.rig = new THREE.Group();
        this.rig.matrixAutoUpdate = false;
        this.rig.matrix.copy(cubeGroup.matrixWorld).invert().multiply(colors.matrixWorld);
        this.rig.visible = false;
        cubeGroup.add(this.rig);
        this.rig.updateMatrixWorld(true);

        // Sticker triangles, bucketed by the cell (0..26) their centre falls in.
        const pos = geo.attributes.position;
        const nor = geo.attributes.normal;
        const uv = geo.attributes.uv;
        const index = geo.index;
        const tris = index ? index.count / 3 : pos.count / 3;
        const cellOf = (v, axis) => {
            const s = size.getComponent(axis) / 3 || 1;
            return Math.min(2, Math.max(0, Math.floor((v - bb.min.getComponent(axis)) / s)));
        };
        const buckets = new Map();
        for (let t = 0; t < tris; t++) {
            const ids = [0, 1, 2].map((k) => (index ? index.getX(t * 3 + k) : t * 3 + k));
            let cx = 0;
            let cy = 0;
            let cz = 0;
            for (const i of ids) {
                cx += pos.getX(i);
                cy += pos.getY(i);
                cz += pos.getZ(i);
            }
            const key = cellOf(cx / 3, 0) + cellOf(cy / 3, 1) * 3 + cellOf(cz / 3, 2) * 9;
            if (!buckets.has(key)) buckets.set(key, []);
            buckets.get(key).push(...ids);
        }

        // The block size: from the black body when it shares the stickers' space.
        let edge = this.cell * 0.97;
        if (black && black.matrixWorld.equals(colors.matrixWorld)) {
            black.geometry.computeBoundingBox();
            const bs = black.geometry.boundingBox.getSize(new THREE.Vector3());
            edge = Math.min(edge, (Math.max(bs.x, bs.y, bs.z) / 3) * 0.985);
        }
        const blockGeo = new THREE.BoxGeometry(edge, edge, edge);
        const own = black && !Array.isArray(black.material) && !black.material.map ? black.material : null;
        const blockMat = own || new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.45, metalness: 0.05 });

        this.cubies = [];
        for (let k = 0; k < 3; k++) {
            for (let j = 0; j < 3; j++) {
                for (let i = 0; i < 3; i++) {
                    if (i === 1 && j === 1 && k === 1) continue;
                    const cubie = new THREE.Group();
                    cubie.position.set(
                        this.center.x + (i - 1) * this.cell,
                        this.center.y + (j - 1) * this.cell,
                        this.center.z + (k - 1) * this.cell,
                    );
                    cubie.add(new THREE.Mesh(blockGeo, blockMat));
                    const ids = buckets.get(i + j * 3 + k * 9);
                    if (ids && ids.length) {
                        const g = new THREE.BufferGeometry();
                        const p = new Float32Array(ids.length * 3);
                        const n = nor ? new Float32Array(ids.length * 3) : null;
                        const u = uv ? new Float32Array(ids.length * 2) : null;
                        ids.forEach((id, m) => {
                            p[m * 3] = pos.getX(id) - cubie.position.x;
                            p[m * 3 + 1] = pos.getY(id) - cubie.position.y;
                            p[m * 3 + 2] = pos.getZ(id) - cubie.position.z;
                            if (n) {
                                n[m * 3] = nor.getX(id);
                                n[m * 3 + 1] = nor.getY(id);
                                n[m * 3 + 2] = nor.getZ(id);
                            }
                            if (u) {
                                u[m * 2] = uv.getX(id);
                                u[m * 2 + 1] = uv.getY(id);
                            }
                        });
                        g.setAttribute('position', new THREE.BufferAttribute(p, 3));
                        if (n) g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
                        else g.computeVertexNormals();
                        if (u) g.setAttribute('uv', new THREE.BufferAttribute(u, 2));
                        cubie.add(new THREE.Mesh(g, colors.material));
                    }
                    this.rig.add(cubie);
                    this.cubies.push(cubie);
                }
            }
        }
        this.ok = true;
    }

    get busy() {
        return this.state === 'scrambling' || this.state === 'solving';
    }

    prompt() {
        if (!this.ok || this.busy) return null;
        return this.state === 'solved' ? 'Click to scramble the cube' : 'Click to solve it';
    }

    click() {
        if (!this.ok || this.busy) return;
        if (this.state === 'solved') {
            this._show(true);
            const moves = [];
            let last = -1;
            for (let n = 0; n < 14; n++) {
                let axis;
                do axis = (Math.random() * 3) | 0; while (axis === last);
                last = axis;
                moves.push({ axis, layer: ((Math.random() * 3) | 0) - 1, dir: Math.random() < 0.5 ? 1 : -1 });
            }
            this.history = moves;
            this.queue = moves.slice();
            this.speed = 0.17;
            this.state = 'scrambling';
        } else {
            this.queue = this.history.slice().reverse().map((m) => ({ ...m, dir: -m.dir }));
            this.history = [];
            this.speed = 0.13;
            this.state = 'solving';
        }
    }

    _show(rig) {
        this.rig.visible = rig;
        for (const m of this.originals) m.visible = !rig;
    }

    update(dt) {
        if (!this.ok) return;
        if (!this.anim) {
            if (!this.queue.length) return;
            this._begin(this.queue.shift());
        }
        const a = this.anim;
        a.t = Math.min(1, a.t + dt / this.speed);
        a.pivot.rotation[AXES[a.move.axis]] = a.move.dir * (Math.PI / 2) * ease(a.t);
        if (a.t < 1) return;
        this._end();
        if (!this.queue.length) {
            if (this.state === 'scrambling') this.state = 'scrambled';
            else if (this.state === 'solving') {
                this.state = 'solved';
                this._show(false);
            }
        }
    }

    _begin(move) {
        const pivot = new THREE.Group();
        pivot.position.copy(this.center);
        this.rig.add(pivot);
        this.rig.updateMatrixWorld(true);
        const c = this.center.getComponent(move.axis);
        for (const cubie of this.cubies) {
            if (Math.round((cubie.position.getComponent(move.axis) - c) / this.cell) === move.layer) pivot.attach(cubie);
        }
        this.anim = { move, pivot, t: 0 };
        tick();
    }

    _end() {
        const { pivot } = this.anim;
        pivot.updateMatrixWorld(true);
        const m = new THREE.Matrix4();
        for (const cubie of pivot.children.slice()) {
            this.rig.attach(cubie);
            for (let i = 0; i < 3; i++) {
                const c = this.center.getComponent(i);
                cubie.position.setComponent(i, c + Math.round((cubie.position.getComponent(i) - c) / this.cell) * this.cell);
            }
            m.makeRotationFromQuaternion(cubie.quaternion);
            const e = m.elements;
            for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) e[i] = Math.round(e[i]);
            cubie.quaternion.setFromRotationMatrix(m);
        }
        this.rig.remove(pivot);
        this.anim = null;
    }
}

// ======================= MUG STEAM =======================
let puffTexture = null;
function getPuffTexture() {
    if (puffTexture) return puffTexture;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    puffTexture = new THREE.CanvasTexture(c);
    return puffTexture;
}

/**
 * Make the coloured LED parts of a textured surface glow (e.g. the RGB fan
 * rings printed on the PC tower's front). Builds an emissive map from the
 * strongly coloured pixels of the material's own texture, so the glow follows
 * exactly the same pattern and colours; the dark mesh and any white
 * background stay unlit. Returns false if the texture can't be read.
 */
export function addLedGlow(material, { minSat = 0.38, minVal = 0.28, gain = 1.5, size = 512 } = {}) {
    const img = material && material.map && material.map.image;
    if (!img || !img.width) return false;
    try {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size);
        const d = data.data;
        for (let i = 0; i < d.length; i += 4) {
            const r = d[i], g = d[i + 1], b = d[i + 2];
            const max = Math.max(r, g, b);
            const sat = max ? (max - Math.min(r, g, b)) / max : 0;
            // Soft edges: fade in just above the thresholds instead of a hard cut.
            const k = Math.min(1, Math.max(0, (sat - minSat) / 0.15)) * Math.min(1, Math.max(0, (max / 255 - minVal) / 0.15));
            const s = k * gain;
            d[i] = Math.min(255, r * s);
            d[i + 1] = Math.min(255, g * s);
            d[i + 2] = Math.min(255, b * s);
            d[i + 3] = 255;
        }
        ctx.putImageData(data, 0, 0);
        // A soft halo under the crisp LEDs, so the grille's dots read as one glowing ring.
        let out = c;
        const o = document.createElement('canvas');
        o.width = o.height = size;
        const octx = o.getContext('2d');
        if ('filter' in octx) {
            octx.filter = `blur(${Math.max(1, Math.round(size / 200))}px)`;
            octx.drawImage(c, 0, 0);
            octx.filter = 'none';
            octx.globalCompositeOperation = 'lighter';
            octx.globalAlpha = 0.8;
            octx.drawImage(c, 0, 0);
            out = o;
        }
        const tex = new THREE.CanvasTexture(out);
        tex.flipY = material.map.flipY;
        if ('sRGBEncoding' in THREE) tex.encoding = THREE.sRGBEncoding;
        material.emissiveMap = tex;
        material.emissive = new THREE.Color(0xffffff);
        material.needsUpdate = true;
        return true;
    } catch (e) {
        return false;   // e.g. a cross-origin image
    }
}

export class MugSteam {
    /**
     * @param {THREE.Object3D} parent
     * @param {THREE.Vector3} origin  top of the mug (world)
     * @param {() => number} brightness  0..1 (dimmer with the light off)
     */
    constructor(parent, origin, brightness = () => 1) {
        this.origin = origin.clone();
        this.brightness = brightness;
        this.group = new THREE.Group();
        this.group.visible = false;
        parent.add(this.group);
        this.left = 0;
        this.puffs = [];
        const tex = getPuffTexture();
        for (let i = 0; i < 9; i++) {
            const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
            s.scale.setScalar(0.04);
            this.group.add(s);
            this.puffs.push({ s, t: -i * 0.3, life: 2.6, seed: Math.random() * 10 });
        }
    }

    get active() {
        return this.left > 0;
    }

    /** Steam for `seconds`. */
    start(seconds = 20) {
        this.left = seconds;
        this.group.visible = true;
        this.puffs.forEach((p, i) => { p.t = -i * 0.3; });
    }

    update(dt) {
        if (!this.group.visible) return;
        this.left = Math.max(0, this.left - dt);
        const fadeIn = Math.min(1, (20 - this.left) / 1.5);
        const b = 0.35 + 0.65 * this.brightness();
        let any = false;
        for (const p of this.puffs) {
            p.t += dt;
            if (p.t >= p.life) {
                if (this.left <= 0) {
                    p.s.material.opacity = 0;
                    continue;
                }
                p.t -= p.life;
                p.seed = Math.random() * 10;
            }
            if (p.t < 0) {
                p.s.material.opacity = 0;
                any = true;
                continue;
            }
            any = true;
            const k = p.t / p.life;
            const sway = Math.sin(p.seed + p.t * 2.2) * 0.012 * (0.3 + k);
            p.s.position.set(
                this.origin.x + sway,
                this.origin.y + k * 0.24,
                this.origin.z + Math.cos(p.seed * 1.7 + p.t * 1.9) * 0.008 * (0.3 + k),
            );
            p.s.scale.setScalar(0.03 + k * 0.09);
            p.s.material.opacity = Math.sin(Math.PI * k) * 0.2 * b * fadeIn;
        }
        if (!any && this.left <= 0) this.group.visible = false;
    }
}

// ======================= POSTERS =======================
/** Deterministic pseudo-random numbers (so the placeholder looks the same every time). */
function rng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

/**
 * Placeholder art drawn in code until the real poster file exists: a silver-blue
 * aura on deep night blue with the title — abstract, no character artwork.
 */
export function drawPosterPlaceholder(title, aspect = 0.7) {
    const W = 600;
    const H = Math.round(W / aspect);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    const rand = rng(7);

    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#060a1c');
    bg.addColorStop(0.55, '#0c1736');
    bg.addColorStop(1, '#03050d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const cx = W / 2;
    const cy = H * 0.56;
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, W * 0.62);
    glow.addColorStop(0, 'rgba(210, 230, 255, 0.55)');
    glow.addColorStop(0.35, 'rgba(110, 150, 255, 0.22)');
    glow.addColorStop(1, 'rgba(40, 60, 160, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Rising aura strands.
    for (let i = 0; i < 90; i++) {
        const x0 = cx + (rand() - 0.5) * W * 0.55;
        const y0 = H * (0.82 + rand() * 0.12);
        const len = H * (0.35 + rand() * 0.45);
        const bend = (rand() - 0.5) * W * 0.35;
        const a = 0.05 + rand() * 0.12;
        ctx.strokeStyle = rand() < 0.5 ? `rgba(200, 220, 255, ${a})` : `rgba(120, 170, 255, ${a})`;
        ctx.lineWidth = 1 + rand() * 4;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.bezierCurveTo(x0 + bend * 0.3, y0 - len * 0.35, x0 + bend, y0 - len * 0.7, cx + (x0 - cx) * 0.4 + bend * 0.6, y0 - len);
        ctx.stroke();
    }
    // Sparks.
    for (let i = 0; i < 140; i++) {
        const r = rand() * 2.2 + 0.4;
        ctx.fillStyle = `rgba(230, 240, 255, ${0.2 + rand() * 0.6})`;
        ctx.beginPath();
        ctx.arc(rand() * W, rand() * H, r, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#eef3ff';
    ctx.shadowColor = 'rgba(140, 180, 255, 0.9)';
    ctx.shadowBlur = 24;
    const words = String(title || '').toUpperCase().split(/\s+/).filter(Boolean);
    const lines = words.length > 2 ? [words.slice(0, -1).join(' '), words[words.length - 1]] : [words.join(' ')];
    let size = 64;
    ctx.font = `900 ${size}px 'Orbitron', 'Segoe UI', sans-serif`;
    while (size > 24 && Math.max(...lines.map((l) => ctx.measureText(l).width)) > W * 0.86) {
        size -= 2;
        ctx.font = `900 ${size}px 'Orbitron', 'Segoe UI', sans-serif`;
    }
    lines.forEach((l, i) => ctx.fillText(l, W / 2, H * 0.1 + i * size * 1.1));
    ctx.shadowBlur = 0;
    ctx.font = `600 20px 'Rajdhani', 'Segoe UI', sans-serif`;
    ctx.fillStyle = 'rgba(220, 230, 255, 0.65)';
    ctx.fillText('artwork coming soon', W / 2, H - 34);

    ctx.strokeStyle = 'rgba(210, 225, 255, 0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 14, W - 28, H - 28);
    return c;
}

/** Soft pool of light for the wall behind a lit poster: bright under the lamp, fading down and out. */
let washTexture = null;
function getWashTexture() {
    if (washTexture) return washTexture;
    const S = 128;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
            const u = (x / (S - 1) - 0.5) / 0.36;
            const v = (y / (S - 1) - 0.08) / 0.66;
            const a = Math.exp(-(u * u + v * v * (v > 0 ? 1 : 3.5)) * 1.6);
            const i = (y * S + x) * 4;
            img.data[i] = 255; img.data[i + 1] = 226; img.data[i + 2] = 178;
            img.data[i + 3] = Math.round(255 * Math.min(1, a));
        }
    }
    ctx.putImageData(img, 0, 0);
    washTexture = new THREE.CanvasTexture(c);
    return washTexture;
}

const POSTER_GLOW = 0.42;   // how much brighter the picture gets under its light
const POSTER_WASH = 0.38;   // strength of the light pool on the wall

/** Switch a poster's picture light (instant = no fade). */
export function setPosterLight(group, on, instant = false) {
    const l = group.userData.light;
    if (!l) return;
    l.on = !!on;
    if (instant) { l.k = l.on ? 1 : 0; applyPosterLight(l); }
}

function applyPosterLight(l) {
    if (l.art.emissiveMap !== l.art.map) {
        l.art.emissiveMap = l.art.map;
        l.art.needsUpdate = true;
    }
    l.art.emissive.setHex(0xffffff);
    l.art.emissiveIntensity = POSTER_GLOW * l.k;
    l.wash.material.opacity = POSTER_WASH * l.k;
    l.wash.visible = l.k > 0.01;
    l.led.color.setHex(l.k > 0.5 ? 0xfff1c9 : 0x3b3b42);
}

/** Fade every poster light toward its switch (called each frame). */
export function tickPosterLights(posters, dt) {
    for (const g of posters) {
        const l = g.userData.light;
        if (!l) continue;
        const goal = l.on ? 1 : 0;
        if (l.k === goal) continue;
        l.k = goal > l.k ? Math.min(goal, l.k + dt * 5) : Math.max(goal, l.k - dt * 5);
        applyPosterLight(l);
    }
}

/**
 * A framed poster on a wall, with a little picture light above it (switch it with setPosterLight).
 * Returns the group; `userData.poster` holds what the click view needs. The image is cover-fitted;
 * a drawn placeholder shows if it's missing. The light is not a real light source: it brightens
 * the picture and casts an additive glow on the wall, so it costs nothing per frame.
 */
export function buildPoster(entry, id, loader) {
    const w = entry.width * (entry.scaleX || 1);
    const h = entry.height * (entry.scaleY || 1);
    const group = new THREE.Group();
    group.name = 'poster';
    group.position.set(entry.x, entry.y, entry.z);
    group.rotation.y = entry.rotationY || 0;

    const frame = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.05, h + 0.05, 0.025),
        new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.55, metalness: 0.2 }),
    );
    group.add(frame);
    const artMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0 });
    const art = new THREE.Mesh(new THREE.PlaneGeometry(w, h), artMat);
    art.position.z = 0.0135;
    group.add(art);

    // Picture light: a slim bar on a short arm above the frame, and a glow on the wall behind.
    const metal = new THREE.MeshStandardMaterial({ color: 0x23242b, roughness: 0.4, metalness: 0.7 });
    const barY = h / 2 + 0.085;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.5, w * 0.7), 0.022, 0.05), metal);
    bar.position.set(0, barY, 0.075);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.09), metal);
    arm.position.set(0, barY, 0.03);
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xfff1c9, toneMapped: false });
    const led = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.5, w * 0.7) - 0.03, 0.004, 0.028), ledMat);
    led.position.set(0, barY - 0.0125, 0.075);
    const wash = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 1.7, h * 1.55),
        new THREE.MeshBasicMaterial({ map: getWashTexture(), transparent: true, opacity: POSTER_WASH, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    wash.position.set(0, h / 2 + 0.26 - (h * 1.55) / 2, -0.0115); // top a hand above the bar; flush on the wall
    wash.raycast = () => {};                                       // a glow is not clickable
    wash.renderOrder = 1;
    group.add(bar, arm, led, wash);
    group.userData.light = { on: true, k: 1, art: artMat, wash, led: ledMat };

    const useCanvas = () => {
        const tex = new THREE.CanvasTexture(drawPosterPlaceholder(entry.title, w / h));
        if ('sRGBEncoding' in THREE) tex.encoding = THREE.sRGBEncoding;
        tex.anisotropy = 4;
        artMat.map = tex;
        artMat.needsUpdate = true;
    };
    useCanvas();
    if (entry.image && loader) {
        loadPictureTexture(loader, entry.image, w / h).then((tex) => {
            if (!tex) return;
            if (artMat.map) artMat.map.dispose();
            artMat.map = tex;
            artMat.needsUpdate = true;
            applyPosterLight(group.userData.light);   // the glow follows the new picture
        });
    }
    applyPosterLight(group.userData.light);

    group.userData.entry = { ...entry, id };
    group.userData.poster = { title: entry.title, image: entry.image, aspect: w / h };
    return group;
}

// The room never shows a picture bigger than about this many pixels on its long side (a
// 1 m poster seen from arm's length is ~750 px tall); the enlarged card loads the full file.
const PICTURE_MAX = 1024;

/**
 * Load a picture for the room: shrunk to PICTURE_MAX (saves ~60% GPU memory on 1200 px
 * files) and cover-fitted to `aspect` (width / height). `focus` = [x, y] in 0..1 picks which
 * part survives the crop (0 = left / top). Resolves to a texture, or null if the file is
 * missing.
 */
export function loadPictureTexture(loader, url, aspect, focus = [0.5, 0.5]) {
    return loader.loadTexture(url, { srgb: true, wrap: false }).then((src) => {
        if (!src || !src.image) return null;
        const img = src.image;
        const k = Math.min(1, PICTURE_MAX / Math.max(img.width, img.height));
        let tex = src;
        if (k < 1) {
            const c = document.createElement('canvas');
            c.width = Math.round(img.width * k);
            c.height = Math.round(img.height * k);
            const ctx = c.getContext('2d');
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, c.width, c.height);
            tex = new THREE.CanvasTexture(c);
            if ('sRGBEncoding' in THREE) tex.encoding = THREE.sRGBEncoding;
            src.dispose();
        }
        const ia = tex.image.width / tex.image.height;
        if (ia > aspect) {
            tex.repeat.set(aspect / ia, 1);
            tex.offset.set((1 - aspect / ia) * focus[0], 0);
        } else {
            tex.repeat.set(1, ia / aspect);
            tex.offset.set(0, (1 - ia / aspect) * (1 - focus[1]));
        }
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        return tex;
    });
}

/**
 * A photo for one of the empty picture-frame models: a plane in the frame's opening, a little
 * behind the front rim. `frame` is the placed frame group (its yaw says which way it faces);
 * `entry` is a FRAME_PHOTOS item. Returns the mesh, not yet parented — the caller attaches it
 * to the frame so it moves with it.
 */
export function buildFramePhoto(frame, entry, loader) {
    frame.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(frame);
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const yaw = frame.rotation.y;
    const normal = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const alongX = Math.abs(normal.x) > 0.5; // wall normal runs along X (left / right wall)
    const thickness = alongX ? size.x : size.z;
    const width = alongX ? size.z : size.x;
    const [ow, oh] = entry.opening || [0.85, 0.85];
    const pw = width * ow * 1.03; // a hair over the hole; the rim hides the overlap
    const ph = size.y * oh * 1.03;

    const mat = new THREE.MeshStandardMaterial({ color: 0x2a2d35, roughness: 0.55, metalness: 0 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), mat);
    mesh.name = 'framePhoto';
    mesh.rotation.y = yaw;
    mesh.position.copy(centre).addScaledVector(normal, -0.2 * thickness);
    // Some frames (the voxel one, the square one) have a solid card in the opening: sit just in
    // front of it instead, so the photo is not hidden behind it. A hollow ring gives no hit.
    const ray = new THREE.Raycaster(centre.clone().addScaledVector(normal, 1), normal.clone().negate());
    const hit = ray.intersectObject(frame, true)[0];
    if (hit && hit.distance < 1 + thickness) mesh.position.copy(hit.point).addScaledVector(normal, 0.002);
    mesh.userData.photo = { title: entry.title, image: entry.image, aspect: pw / ph };
    if (entry.image && loader) {
        loadPictureTexture(loader, entry.image, pw / ph, entry.focus).then((tex) => {
            if (!tex) return;
            mat.map = tex;
            mat.color.setHex(0xffffff);
            mat.needsUpdate = true;
        });
    }
    return mesh;
}
