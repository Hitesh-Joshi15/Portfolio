// ===================================
// WORLD — BALL PHYSICS
// Small, dependency-free physics for the sports-corner balls: gravity, bounces
// off the floor, walls, ceiling and furniture boxes, ball-to-ball knocks and
// rolling. Balls start asleep (no per-frame cost) and wake when touched.
//   click a ball               -> kick it away from you
//   press and hold, or drag    -> pick it up; it follows the pointer, let go to throw
//   walk into a ball on the floor -> it rolls away
//
// Loose props (pillows, mug, trophies, plants, the bat…) use the same pick-up,
// throw and kick, but are boxes that keep their size: they fall, land, slide and
// stop against furniture, the walls and each other. They only spin about the
// vertical axis, and "flat" ones (pillows, the bat) lie down once picked up.
// resetAll() puts everything back where it started.
// ===================================

import { ROOM } from '../config/layout.js';

const THREE = window.THREE;
const GRAVITY = 9.8;
const STEP = 1 / 120;
const HOLD_MS = 180;          // a press longer than this picks the ball up
const HOLD_DIST = 0.9;        // carried this far in front of the camera (m)
const MAX_THROW = 9;          // m/s
const THROW_GAIN = 2;         // a flick moves the hand further than the ball travels 0.9 m out
const WALKER_R = 0.28;        // the walker's "feet" radius for nudging balls

// Bounciness (restitution) and mass (kg) per ball.
const KIND = {
    soccer: { e: 0.66, m: 0.43 },
    basketball: { e: 0.8, m: 0.62 },
    football: { e: 0.45, m: 0.42, spinOnly: true }, // oval: spins instead of rolling over
    baseball: { e: 0.5, m: 0.145 },
    tennis: { e: 0.75, m: 0.058 },
    cricket: { e: 0.45, m: 0.16 },
};

const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Vector3();
const HALF_PI = Math.PI / 2;
const IDENTITY = new THREE.Quaternion();
const _n = new THREE.Vector3();
const _d = new THREE.Vector3();
const _q = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _qa = new THREE.Quaternion();

/** Unit direction of least spread in a point cloud (smallest eigenvector of its covariance, by Jacobi sweeps). */
export function thinnestAxis(pts) {
    const mean = new THREE.Vector3();
    for (const p of pts) mean.add(p);
    mean.multiplyScalar(1 / pts.length);
    const a = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const p of pts) {
        const d = [p.x - mean.x, p.y - mean.y, p.z - mean.z];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) a[i][j] += d[i] * d[j];
    }
    const vec = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (let sweep = 0; sweep < 30; sweep++) {
        if (Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]) < 1e-12) break;
        for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
            if (Math.abs(a[p][q]) < 1e-14) continue;
            const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
            const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
            const c = 1 / Math.sqrt(t * t + 1);
            const s = t * c;
            for (let k = 0; k < 3; k++) {
                const akp = a[k][p], akq = a[k][q];
                a[k][p] = c * akp - s * akq;
                a[k][q] = s * akp + c * akq;
            }
            for (let k = 0; k < 3; k++) {
                const apk = a[p][k], aqk = a[q][k];
                a[p][k] = c * apk - s * aqk;
                a[q][k] = s * apk + c * aqk;
            }
            for (let k = 0; k < 3; k++) {
                const vkp = vec[k][p], vkq = vec[k][q];
                vec[k][p] = c * vkp - s * vkq;
                vec[k][q] = s * vkp + c * vkq;
            }
        }
    }
    let m = 0;
    for (let i = 1; i < 3; i++) if (a[i][i] < a[m][m]) m = i;
    return new THREE.Vector3(vec[0][m], vec[1][m], vec[2][m]).normalize();
}

/** How an object lies when it is put down flat: the turn that brings its thinnest side to face up, and the resulting box. */
function flatPose(obj, anchor) {
    const pts = [];
    obj.traverse((o) => {
        if (!o.isMesh || !o.visible || !o.geometry.attributes.position) return;
        const pos = o.geometry.attributes.position;
        const step = Math.max(1, Math.floor(pos.count / 1500));
        for (let i = 0; i < pos.count; i += step) {
            pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).sub(anchor));
        }
    });
    if (pts.length < 4) return null;
    const axis = thinnestAxis(pts);
    if (axis.y < 0) axis.negate();
    const dq = new THREE.Quaternion().setFromUnitVectors(axis, UP);
    const min = new THREE.Vector3(Infinity, Infinity, Infinity);
    const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (const p of pts) {
        _v1.copy(p).applyQuaternion(dq);
        min.min(_v1);
        max.max(_v1);
    }
    return { dq, half: max.clone().sub(min).multiplyScalar(0.5), off: min.add(max).multiplyScalar(0.5) };
}

export class BallPhysics {
    /**
     * @param {THREE.Camera} camera
     * @param {() => THREE.Vector3|null} getWalker  camera position while walking (null otherwise)
     */
    constructor(camera, getWalker = () => null) {
        this.camera = camera;
        this.getWalker = getWalker;
        this.balls = [];
        this.props = [];
        this.boxes = [];
        this.enabled = true;
        this.grab = null;
        this.dirty = false;     // something has been moved since the last resetAll()
        this.onDirty = null;    // (dirty) — lets the HUD offer "Tidy up"
        this.onBounce = null;   // (body, speed) — optional sound hook
        this._acc = 0;
        this._ray = new THREE.Raycaster();
        this._walkerLast = null;
        this._half = { x: ROOM.width / 2, z: ROOM.depth / 2, h: ROOM.height };
    }

    /** `obj` is a group whose origin is the ball's centre. */
    addBall(obj, kind, r) {
        const k = KIND[kind] || KIND.soccer;
        const ball = {
            obj, kind, r, e: k.e, m: k.m, spinOnly: !!k.spinOnly,
            v: new THREE.Vector3(), asleep: true, held: false, slow: 0, support: false,
            home: obj.position.clone(), homeQuat: obj.quaternion.clone(),
        };
        obj.userData.ball = ball;
        this.balls.push(ball);
        return ball;
    }

    /**
     * A loose prop: `obj` is a top-level object of the room group. It becomes a box that
     * keeps its size. `flat` props lie down (thinnest side up) once picked up.
     * Returns the body (also in obj.userData.prop), or null if the object has no size.
     */
    addProp(obj, { mass = 0.5, e = 0.25, flat = false, snd = 0.06, nudge = false } = {}) {
        obj.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(obj);
        if (box.isEmpty()) return null;
        const anchor = box.getCenter(new THREE.Vector3());
        const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
        const p = {
            isProp: true, obj, m: mass, e, r: snd, nudge,
            v: new THREE.Vector3(), asleep: true, held: false, slow: 0, support: false,
            anchor, half, aabbOff: new THREE.Vector3(), restHalf: half.clone(),
            yaw: 0, spin: 0,
            off0: anchor.clone().sub(obj.position),   // from the object's origin to the anchor, at rest
            q0: obj.quaternion.clone(),
            dq: new THREE.Quaternion(), flatPose: flat ? flatPose(obj, anchor) : null, flatT: 0, flatGoal: 0,
            home: { anchor: anchor.clone() },
            box: { min: new THREE.Vector3(), max: new THREE.Vector3(), owner: null },
        };
        p.box.owner = p;
        obj.userData.prop = p;
        this.props.push(p);
        this.boxes.push(p.box);
        this._syncProp(p);
        return p;
    }

    /** Put the object where the body says (position, turn, collision box). */
    _syncProp(p) {
        _qa.setFromAxisAngle(UP, p.yaw).multiply(p.dq);
        p.obj.quaternion.copy(_qa).multiply(p.q0);
        p.obj.position.copy(p.anchor).sub(_v1.copy(p.off0).applyQuaternion(_qa));
        _v1.copy(p.anchor).add(p.aabbOff);
        p.box.min.copy(_v1).sub(p.half);
        p.box.max.copy(_v1).add(p.half);
    }

    _setFlat(p, on) {
        if (!p.flatPose) return;
        p.flatGoal = on ? 1 : 0;
        this._fitBox(p);
    }

    _tweenProps(dt) {
        for (const p of this.props) {
            if (!p.flatPose || p.flatT === p.flatGoal) continue;
            p.flatT = p.flatGoal > p.flatT ? Math.min(p.flatGoal, p.flatT + dt * 4) : Math.max(p.flatGoal, p.flatT - dt * 4);
            const t = p.flatT * p.flatT * (3 - 2 * p.flatT);
            p.dq.copy(IDENTITY).slerp(p.flatPose.dq, t);
            this._syncProp(p);
        }
    }

    /** Everything back to where it started. */
    resetAll() {
        this.grab = null;
        for (const b of this.balls) {
            b.obj.position.copy(b.home);
            b.obj.quaternion.copy(b.homeQuat);
            b.v.set(0, 0, 0);
            b.asleep = true;
            b.held = false;
        }
        for (const p of this.props) {
            p.anchor.copy(p.home.anchor);
            p.v.set(0, 0, 0);
            p.yaw = 0;
            p.spin = 0;
            p.flatT = 0;
            p.flatGoal = 0;
            p.dq.copy(IDENTITY);
            p.half.copy(p.restHalf);
            p.aabbOff.set(0, 0, 0);
            p.asleep = true;
            p.held = false;
            this._syncProp(p);
        }
        this._markDirty(false);
    }

    _markDirty(on = true) {
        if (this.dirty === on) return;
        this.dirty = on;
        if (this.onDirty) this.onDirty(on);
    }

    /** A solid axis-aligned box (world space). Returns the stored box (or null). */
    addBox(box) {
        if (!box || box.isEmpty()) return null;
        const b = { min: box.min.clone(), max: box.max.clone() };
        this.boxes.push(b);
        return b;
    }

    /** Wake every prop and ball near (x, z) — something they rest on (the chair) has moved. */
    wakeNear(x, z, radius) {
        for (const b of this.balls) {
            if (!b.held && Math.hypot(b.obj.position.x - x, b.obj.position.z - z) < radius) this._wake(b);
        }
        for (const p of this.props) {
            if (!p.held && Math.hypot(p.anchor.x - x, p.anchor.z - z) < radius) this._wake(p);
        }
    }

    /** Boxes for an object: one per mesh (`perMesh`) or one for the whole thing; `maxY` crops the top. */
    addObject(obj, { perMesh = false, maxY = null } = {}) {
        obj.updateMatrixWorld(true);
        const add = (o) => {
            const b = new THREE.Box3().setFromObject(o);
            if (maxY !== null) b.max.y = Math.min(b.max.y, maxY);
            if (b.max.y > b.min.y) this.addBox(b);
        };
        if (!perMesh) {
            add(obj);
            return;
        }
        obj.traverse((o) => { if (o.isMesh) add(o); });
    }

    ballOf(obj) {
        let o = obj;
        while (o && !o.userData.ball) o = o.parent;
        return o ? o.userData.ball : null;
    }

    /** The ball or prop that `obj` belongs to, if any. */
    bodyOf(obj) {
        let o = obj;
        while (o && !o.userData.ball && !o.userData.prop) o = o.parent;
        return o ? o.userData.ball || o.userData.prop : null;
    }

    _pos(b) {
        return b.isProp ? b.anchor : b.obj.position;
    }

    // ---- interaction ----
    kick(body) {
        if (!this.enabled || !body || body.held) return;
        const pos = this._pos(body);
        _d.subVectors(pos, this.camera.position);
        _d.y = 0;
        if (_d.lengthSq() < 1e-6) _d.set(0, 0, -1);
        _d.normalize();
        const f = Math.min(1.6, Math.max(0.6, Math.sqrt(0.43 / body.m)));
        body.v.set(_d.x * 3.4 * f, 2.2 * Math.min(1.25, f), _d.z * 3.4 * f);
        if (body.isProp) {
            this._setFlat(body, true);
            body.spin = (Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 3);
        }
        this._wake(body);
        this._markDirty();
    }

    /** Pointer pressed on a ball or prop; true = this press is ours (hold to pick up). */
    press(body, ndc) {
        if (!this.enabled || !body) return false;
        this.grab = { body, ndc: { x: ndc.x, y: ndc.y }, start: { x: ndc.x, y: ndc.y }, t0: performance.now(), carrying: false, hist: [], ptr: [] };
        return true;
    }

    /** samples: [{x, y, t}] raw pointer moves (NDC, event time) since the last call. */
    move(ndc, samples) {
        const g = this.grab;
        if (!g) return;
        g.ndc = { x: ndc.x, y: ndc.y };
        if (!g.carrying && Math.hypot(ndc.x - g.start.x, ndc.y - g.start.y) > 0.02) this._startCarry();
        // Pointer path per raw event, so a quick flick counts even when frames are slow.
        const list = samples && samples.length ? samples : [{ x: ndc.x, y: ndc.y, t: performance.now() }];
        for (const s of list) g.ptr.push({ t: s.t, p: this._holdPoint(s, new THREE.Vector3()) });
        const last = g.ptr[g.ptr.length - 1].t;
        while (g.ptr.length > 2 && last - g.ptr[0].t > 160) g.ptr.shift();
    }

    /** Released; true = it was a pick-up (thrown), false = a plain click (kick via onClick). */
    release(info = {}) {
        const g = this.grab;
        this.grab = null;
        if (!g || !g.carrying) return false;
        const body = g.body;
        body.held = false;
        body.v.set(0, 0, 0);
        if (!info.cancelled) {
            const flick = this._fling(g.ptr, info.t || performance.now(), false);
            const v = flick ? flick.multiplyScalar(THROW_GAIN) : this._fling(g.hist, performance.now(), true);
            if (v) body.v.copy(v);
            if (body.v.length() > MAX_THROW) body.v.setLength(MAX_THROW);
        }
        if (body.isProp) body.spin = body.v.length() > 1.5 ? (Math.random() < 0.5 ? -1 : 1) * Math.min(8, 2 + body.v.length()) : 0;
        this._wake(body);
        return true;
    }

    /** Velocity over the last ~100 ms of a {t, p} history; null if there isn't enough. */
    _fling(hist, now, fallbackToLast) {
        if (hist.length < 2) return null;
        const recent = hist.filter((h) => now - h.t < 100);
        let a, b;
        if (recent.length > 1) {
            a = recent[0];
            b = recent[recent.length - 1];
        } else if (fallbackToLast) {
            a = hist[hist.length - 2];
            b = hist[hist.length - 1];
        } else return null;
        const dt = (b.t - a.t) / 1000;
        return dt > 0.004 ? new THREE.Vector3().subVectors(b.p, a.p).divideScalar(dt) : null;
    }

    _holdPoint(ndc, out) {
        this._ray.setFromCamera(ndc, this.camera);
        out.copy(this._ray.ray.origin).addScaledVector(this._ray.ray.direction, HOLD_DIST);
        return out;
    }

    _startCarry() {
        const g = this.grab;
        const b = g.body;
        g.carrying = true;
        b.held = true;
        b.asleep = false;
        b.v.set(0, 0, 0);
        if (b.isProp) {
            b.spin = 0;
            this._setFlat(b, true);
            this._wakeTouching(b);
        }
        this._markDirty();
    }

    /** Things resting on or against a prop that was just lifted must fall too. */
    _wakeTouching(p) {
        const pad = 0.03;
        for (const o of this.props) {
            if (o === p || !o.asleep) continue;
            const a = p.box, b = o.box;
            if (a.min.x - pad > b.max.x || a.max.x + pad < b.min.x || a.min.y - pad > b.max.y || a.max.y + pad < b.min.y || a.min.z - pad > b.max.z || a.max.z + pad < b.min.z) continue;
            this._wake(o);
        }
    }

    _updateGrab(dt) {
        const g = this.grab;
        if (!g.carrying && performance.now() - g.t0 > HOLD_MS) this._startCarry();
        if (!g.carrying) return;
        const b = g.body;
        const pos = this._pos(b);
        this._holdPoint(g.ndc, _q);
        if (b.isProp) this._clampProp(_q, b);
        else this._clampInRoom(_q, b.r, b.r, b.r);
        pos.lerp(_q, Math.min(1, dt * 24));
        if (b.isProp) this._syncProp(b);
        const now = performance.now();
        g.hist.push({ t: now, p: pos.clone() });
        while (g.hist.length > 2 && now - g.hist[0].t > 160) g.hist.shift();
    }

    _clampInRoom(p, rx, ry, rz) {
        const { x, z, h } = this._half;
        p.x = Math.min(x - rx, Math.max(-x + rx, p.x));
        p.z = Math.min(z - rz, Math.max(-z + rz, p.z));
        p.y = Math.min(h - ry, Math.max(ry, p.y));
    }

    /** Keeps the whole prop box (not just its centre) inside the room. */
    _clampProp(c, p) {
        const o = p.aabbOff;
        const { x, z, h } = this._half;
        c.x = Math.min(x - p.half.x - o.x, Math.max(-x + p.half.x - o.x, c.x));
        c.z = Math.min(z - p.half.z - o.z, Math.max(-z + p.half.z - o.z, c.z));
        c.y = Math.min(h - p.half.y - o.y, Math.max(p.half.y - o.y, c.y));
    }

    _wake(body) {
        body.asleep = false;
        body.slow = 0;
    }

    // ---- simulation ----
    update(dt) {
        if (!this.enabled) return;
        if (this.grab) this._updateGrab(dt);
        this._tweenProps(dt);
        this._nudgeFromWalker(dt);
        let awake = false;
        for (const b of this.balls) if (!b.asleep && !b.held) { awake = true; break; }
        if (!awake) for (const p of this.props) if (!p.asleep && !p.held) { awake = true; break; }
        if (!awake) {
            this._acc = 0;
            return;
        }
        this._acc = Math.min(this._acc + dt, 0.1);
        while (this._acc >= STEP) {
            this._acc -= STEP;
            this._step(STEP);
        }
    }

    _nudgeFromWalker(dt) {
        const w = this.getWalker();
        if (!w) {
            this._walkerLast = null;
            return;
        }
        const last = this._walkerLast;
        this._walkerLast = { x: w.x, z: w.z };
        if (!last || dt <= 0) return;
        const vx = (w.x - last.x) / dt;
        const vz = (w.z - last.z) / dt;
        const sp = Math.hypot(vx, vz);
        if (sp < 0.2) return;
        for (const b of this.balls) {
            if (b.held || b.obj.position.y - b.r > 0.08) continue; // only balls on the floor
            const dx = b.obj.position.x - w.x;
            const dz = b.obj.position.z - w.z;
            const dist = Math.hypot(dx, dz);
            if (dist > WALKER_R + b.r || dist < 1e-4) continue;
            const nx = dx / dist;
            const nz = dz / dist;
            const toward = vx * nx + vz * nz;
            if (toward <= 0) continue;
            const push = toward * 1.3 + 0.4;
            b.v.x += nx * push;
            b.v.z += nz * push;
            b.v.y += 0.4;
            this._wake(b);
            this._markDirty();
        }
        for (const p of this.props) {
            if (!p.nudge || p.held || p.box.min.y > 0.08) continue; // light things lying on the floor
            const cx = p.anchor.x + p.aabbOff.x, cz = p.anchor.z + p.aabbOff.z;
            const dx = cx - w.x;
            const dz = cz - w.z;
            const dist = Math.hypot(dx, dz);
            if (dist > WALKER_R + Math.max(p.half.x, p.half.z) || dist < 1e-4) continue;
            const nx = dx / dist;
            const nz = dz / dist;
            const toward = vx * nx + vz * nz;
            if (toward <= 0) continue;
            p.v.x += nx * (toward * 0.9 + 0.3);
            p.v.z += nz * (toward * 0.9 + 0.3);
            p.v.y += 0.3;
            p.spin = (Math.random() < 0.5 ? -1 : 1) * 3;
            this._setFlat(p, true);
            this._wake(p);
            this._markDirty();
        }
    }

    _step(h) {
        const { x: hx, z: hz, h: top } = this._half;
        for (const b of this.balls) {
            if (b.asleep || b.held) continue;
            const p = b.obj.position;
            const r = b.r;
            b.v.y -= GRAVITY * h;
            p.addScaledVector(b.v, h);
            b.support = false;

            if (p.y - r < 0) { p.y = r; this._hit(b, _n.set(0, 1, 0)); }
            if (p.y + r > top) { p.y = top - r; this._hit(b, _n.set(0, -1, 0)); }
            if (p.x - r < -hx) { p.x = -hx + r; this._hit(b, _n.set(1, 0, 0)); }
            if (p.x + r > hx) { p.x = hx - r; this._hit(b, _n.set(-1, 0, 0)); }
            if (p.z - r < -hz) { p.z = -hz + r; this._hit(b, _n.set(0, 0, 1)); }
            if (p.z + r > hz) { p.z = hz - r; this._hit(b, _n.set(0, 0, -1)); }

            for (const box of this.boxes) {
                const { min, max } = box;
                if (p.x + r < min.x || p.x - r > max.x || p.y + r < min.y || p.y - r > max.y || p.z + r < min.z || p.z - r > max.z) continue;
                if (box.owner && box.owner.held) continue;
                _q.set(Math.max(min.x, Math.min(p.x, max.x)), Math.max(min.y, Math.min(p.y, max.y)), Math.max(min.z, Math.min(p.z, max.z)));
                _d.subVectors(p, _q);
                const d2 = _d.lengthSq();
                if (d2 > r * r) continue;
                if (d2 > 1e-10) {
                    const d = Math.sqrt(d2);
                    _n.copy(_d).divideScalar(d);
                    p.addScaledVector(_n, r - d);
                } else {
                    // Centre inside the box: leave by the nearest face.
                    const faces = [p.x - min.x, max.x - p.x, p.y - min.y, max.y - p.y, p.z - min.z, max.z - p.z];
                    let f = 0;
                    for (let i = 1; i < 6; i++) if (faces[i] < faces[f]) f = i;
                    const axis = f >> 1;
                    const sign = f & 1 ? 1 : -1;
                    _n.set(0, 0, 0).setComponent(axis, sign);
                    p.setComponent(axis, sign > 0 ? max.getComponent(axis) + r : min.getComponent(axis) - r);
                }
                const vn = b.v.dot(_n);
                this._hit(b, _n);
                // A ball hitting the side of a loose prop shoves it.
                const o = box.owner;
                if (o && vn < -0.4 && Math.abs(_n.y) < 0.6) {
                    o.v.addScaledVector(_n, vn * (b.m / (b.m + o.m)) * (1 + b.e));
                    this._wake(o);
                    this._markDirty();
                }
            }

            // Rolling friction while resting on something.
            if (b.support) {
                const sp = Math.hypot(b.v.x, b.v.z);
                if (sp > 0) {
                    const k = Math.max(0, sp - (0.35 + 0.9 * sp) * h) / sp;
                    b.v.x *= k;
                    b.v.z *= k;
                }
            }

            this._spin(b, h);

            const speed = b.v.length();
            if (speed < 0.06) {
                b.slow += h;
                if (b.slow > (b.support ? 0.35 : 1.5)) {
                    b.asleep = true;
                    b.v.set(0, 0, 0);
                }
            } else b.slow = 0;

            if (!Number.isFinite(p.x + p.y + p.z) || p.y < -1) {
                p.copy(b.home);
                b.v.set(0, 0, 0);
                b.asleep = true;
            }
        }
        this._collideBalls();
        for (const p of this.props) if (!p.asleep && !p.held) this._stepProp(p, h);
    }

    /** Props are boxes: they fall, land flat on what is below, slide to a stop. Turning is only about the vertical axis. */
    _stepProp(p, h) {
        const { x: hx, z: hz, h: top } = this._half;
        p.v.y -= GRAVITY * h;
        p.anchor.addScaledVector(p.v, h);
        p.support = false;
        this._fitBox(p);

        const c = _q.set(0, 0, 0);
        const bump = (n, push) => {
            p.anchor.addScaledVector(n, push);
            const vn = p.v.dot(n);
            if (vn < 0) {
                const impact = vn < -0.6;
                p.v.addScaledVector(n, -(1 + (impact ? p.e : 0)) * vn);
                if (impact) {
                    p.v.x *= 0.92;
                    p.v.z *= 0.92;
                    p.spin *= 0.6;
                    if (this.onBounce && vn < -1) this.onBounce(p, -vn);
                }
            }
            if (n.y > 0.6) p.support = true;
        };

        // Room shell.
        c.copy(p.anchor).add(p.aabbOff);
        let gap;
        if ((gap = c.y - p.half.y) < 0) bump(_n.set(0, 1, 0), -gap);
        if ((gap = top - (c.y + p.half.y)) < 0) bump(_n.set(0, -1, 0), -gap);
        if ((gap = c.x - p.half.x + hx) < 0) bump(_n.set(1, 0, 0), -gap);
        if ((gap = hx - (c.x + p.half.x)) < 0) bump(_n.set(-1, 0, 0), -gap);
        if ((gap = c.z - p.half.z + hz) < 0) bump(_n.set(0, 0, 1), -gap);
        if ((gap = hz - (c.z + p.half.z)) < 0) bump(_n.set(0, 0, -1), -gap);

        // Furniture and other props: leave by the side with the least overlap.
        for (const box of this.boxes) {
            if (box.owner === p || (box.owner && box.owner.held)) continue;
            c.copy(p.anchor).add(p.aabbOff);
            const sx = (box.min.x + box.max.x) / 2, sy = (box.min.y + box.max.y) / 2, sz = (box.min.z + box.max.z) / 2;
            const ox = p.half.x + (box.max.x - box.min.x) / 2 - Math.abs(c.x - sx);
            if (ox <= 0) continue;
            const oy = p.half.y + (box.max.y - box.min.y) / 2 - Math.abs(c.y - sy);
            if (oy <= 0) continue;
            const oz = p.half.z + (box.max.z - box.min.z) / 2 - Math.abs(c.z - sz);
            if (oz <= 0) continue;
            if (oy <= ox && oy <= oz) bump(_n.set(0, c.y >= sy ? 1 : -1, 0), oy);
            else if (ox <= oz) bump(_n.set(c.x >= sx ? 1 : -1, 0, 0), ox);
            else bump(_n.set(0, 0, c.z >= sz ? 1 : -1), oz);
            if (p.v.lengthSq() > 0.04 && box.owner && box.owner.asleep && Math.abs(_n.y) < 0.6) {
                box.owner.v.addScaledVector(_n, -0.3 * p.v.length());
                this._wake(box.owner);
            }
        }

        if (p.support) {
            const sp = Math.hypot(p.v.x, p.v.z);
            if (sp > 0) {
                const k = Math.max(0, sp - (1.5 + 2.2 * sp) * h) / sp;
                p.v.x *= k;
                p.v.z *= k;
            }
            p.spin = 0;
            // Settle the turn onto a quarter-turn so the box matches what is drawn.
            const goal = Math.round(p.yaw / HALF_PI) * HALF_PI;
            p.yaw += (goal - p.yaw) * Math.min(1, h * 14);
        } else p.yaw += p.spin * h;

        this._syncProp(p);

        if (p.v.length() < 0.06 && p.support) {
            p.slow += h;
            if (p.slow > 0.35) {
                p.asleep = true;
                p.v.set(0, 0, 0);
                p.yaw = Math.round(p.yaw / HALF_PI) * HALF_PI;
                this._fitBox(p);
                this._syncProp(p);
            }
        } else p.slow = 0;

        if (!Number.isFinite(p.anchor.x + p.anchor.y + p.anchor.z) || p.anchor.y < -1) {
            p.anchor.copy(p.home.anchor);
            p.v.set(0, 0, 0);
            p.asleep = true;
            this._syncProp(p);
        }
    }

    /** The collision box for the current pose: flat or upright, turned to the nearest quarter-turn. */
    _fitBox(p) {
        const flat = p.flatGoal > 0 && p.flatPose;
        const base = flat ? p.flatPose.half : p.restHalf;
        const off = flat ? p.flatPose.off : ZERO;
        const quarter = ((Math.round(p.yaw / HALF_PI) % 4) + 4) % 4;
        const odd = quarter & 1;
        p.half.set(odd ? base.z : base.x, base.y, odd ? base.x : base.z);
        // Rotate the offset by the same quarter-turns (about Y).
        const c = [1, 0, -1, 0][quarter], s = [0, 1, 0, -1][quarter];
        p.aabbOff.set(off.x * c + off.z * s, off.y, -off.x * s + off.z * c);
    }

    _hit(b, n) {
        const vn = b.v.dot(n);
        if (vn < 0) {
            const impact = vn < -0.5;
            const e = impact ? b.e : 0; // tiny bounces die so the ball can settle
            b.v.addScaledVector(n, -(1 + e) * vn);
            if (impact) {
                // A little grip on impact.
                const vt = _axis.copy(b.v).addScaledVector(n, -b.v.dot(n));
                b.v.addScaledVector(vt, -0.08);
            }
            if (this.onBounce && vn < -1) this.onBounce(b, -vn);
        }
        if (n.y > 0.6) b.support = true;
    }

    _spin(b, h) {
        const sp = Math.hypot(b.v.x, b.v.z);
        if (sp < 1e-4) return;
        if (b.spinOnly) {
            b.obj.rotateOnWorldAxis(UP, Math.min(sp, 4) * h * 1.5);
            return;
        }
        _axis.set(b.v.z / sp, 0, -b.v.x / sp);
        b.obj.rotateOnWorldAxis(_axis, (sp * h) / b.r);
    }

    _collideBalls() {
        const list = this.balls;
        for (let i = 0; i < list.length; i++) {
            const a = list[i];
            for (let j = i + 1; j < list.length; j++) {
                const c = list[j];
                if ((a.asleep || a.held) && (c.asleep || c.held)) continue;
                _d.subVectors(c.obj.position, a.obj.position);
                const rr = a.r + c.r;
                const d2 = _d.lengthSq();
                if (d2 >= rr * rr || d2 < 1e-10) continue;
                const d = Math.sqrt(d2);
                _n.copy(_d).divideScalar(d);
                const wa = a.held ? 0 : 1 / a.m;
                const wc = c.held ? 0 : 1 / c.m;
                const w = wa + wc;
                if (w === 0) continue;
                const overlap = rr - d;
                a.obj.position.addScaledVector(_n, -overlap * (wa / w));
                c.obj.position.addScaledVector(_n, overlap * (wc / w));
                const vr = _q.subVectors(c.v, a.v).dot(_n);
                if (vr < 0) {
                    const e = Math.min(a.e, c.e);
                    const J = (-(1 + e) * vr) / w;
                    a.v.addScaledVector(_n, -J * wa);
                    c.v.addScaledVector(_n, J * wc);
                }
                // Resting neighbours stay asleep; only a real knock wakes them.
                if (vr < -0.05 || overlap > 0.003) {
                    if (!a.held && wa) this._wake(a);
                    if (!c.held && wc) this._wake(c);
                }
            }
        }
    }
}
