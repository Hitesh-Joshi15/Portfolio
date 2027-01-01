// ===================================
// WORLD — MOVABLE CHAIR
// The gaming chair is a real object on the floor: walk into it and it rolls away (and spins a
// little), it stops against walls, the desk and furniture, and it can't be walked through.
// While you are seated it follows the screen you are using (it glides along the desk and turns
// to face the monitor); sitting down from the floor rolls it back to its spot at the desk.
// It is a circle on the floor (x / z) plus a swivel (yaw) about its own centre, applied on top of
// wherever the model was placed, so the room editor's placement stays the "home" pose.
// ===================================

import { BOUNDS, DESK, OBSTACLES } from '../config/layout.js';

const THREE = window.THREE;

const RADIUS = 0.3;        // the chair's footprint
const WALKER_R = 0.24;     // the walker's body
const TUCK = 0.1;          // how far the seat may slide under the desk's front edge
const WALL_PAD = 0.06;
const FRICTION = 3.4;      // rolling, per second
const SPIN_DAMP = 2.6;
const MAX_SPEED = 3;
const TURN_RATE = 5;       // rad/s while facing a monitor

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function shortest(d) {
    d = (d + Math.PI) % (Math.PI * 2);
    if (d < 0) d += Math.PI * 2;
    return d - Math.PI;
}

export class MovableChair {
    /**
     * @param {THREE.Object3D} obj        the placed chair model
     * @param {() => Array} getObstacles  the walker's obstacle boxes { minX, maxX, minZ, maxZ }
     */
    constructor(obj, getObstacles) {
        obj.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(obj);
        this.obj = obj;
        this.getObstacles = getObstacles;
        this.home = { x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2 };
        this.baseYaw = obj.rotation.y;
        this.offset = { x: obj.position.x - this.home.x, z: obj.position.z - this.home.z }; // centre -> origin
        this.x = this.home.x;
        this.z = this.home.z;
        this.vx = 0;
        this.vz = 0;
        this.yaw = 0;
        this.spin = 0;
        this.goal = null;      // { x, z, yaw, speed } while it is gliding somewhere
        this.frozen = false;   // the room editor is moving things: leave the model alone
        this._lastWalker = null;
        this._desk = OBSTACLES[0];
        // The desk box, a little shorter at the front so the seat can tuck in.
        this._tucked = {
            minX: DESK.position.x - DESK.size.w / 2,
            maxX: DESK.position.x + DESK.size.w / 2,
            minZ: DESK.position.z - DESK.size.d / 2,
            maxZ: DESK.position.z + DESK.size.d / 2 - TUCK,
        };
    }

    /** How far the chair is from where it was placed (for the seated camera and "Tidy up"). */
    get shift() {
        return { x: this.x - this.home.x, z: this.z - this.home.z, yaw: this.yaw };
    }

    get displaced() {
        return Math.hypot(this.x - this.home.x, this.z - this.home.z) > 0.05 || Math.abs(this.yaw) > 0.1;
    }

    get moving() {
        return !!this.goal || Math.abs(this.vx) + Math.abs(this.vz) > 0.03 || Math.abs(this.spin) > 0.05;
    }

    /** Straight to (x, z) and yaw (relative to the placed pose) — no glide. */
    snapTo(x, z, yaw = 0) {
        this.goal = null;
        this.x = x;
        this.z = z;
        this.vx = this.vz = this.spin = 0;
        this.yaw = yaw;
        this._place();
    }

    /** Glide to (x, z) and turn to `yaw` (relative to how it was placed). `seconds` is the rough travel time. */
    rollTo(x, z, yaw = 0, seconds = 0.9) {
        const dist = Math.hypot(x - this.x, z - this.z);
        this.goal = { x, z, yaw, speed: Math.max(1.6, dist / seconds) };
        this.vx = this.vz = this.spin = 0;
    }

    rollHome(seconds) {
        this.rollTo(this.home.x, this.home.z, 0, seconds);
    }

    /** Straight back to the placed pose (Tidy up). */
    reset() {
        this.goal = null;
        this.x = this.home.x;
        this.z = this.home.z;
        this.vx = this.vz = this.spin = 0;
        this.yaw = 0;
        this._place();
    }

    /** Is the chair at (x) along the desk row, facing roughly forward? */
    isAt(x, tol = 0.25) {
        return !this.goal && Math.abs(this.x - x) < tol && Math.abs(this.z - this.home.z) < 0.3;
    }

    /**
     * @param {number} dt
     * @param {{ x:number, z:number }|null} walker  the walker's floor position, or null (seated, in a panel…)
     * @param {(dx:number, dz:number) => void} pushWalker  moves the walker back if the chair can't give way
     * @returns {boolean} whether the pose changed
     */
    update(dt, walker, pushWalker) {
        if (this.frozen) return false;
        let changed = false;
        if (this.goal) {
            changed = this._glide(dt);
            this._lastWalker = null;
        } else {
            if (walker) changed = this._pushedBy(walker, dt, pushWalker);
            else this._lastWalker = null;
            if (this._roll(dt)) changed = true;
            if (Math.abs(this.spin) > 0.02) {
                this.yaw = shortest(this.yaw + this.spin * dt);
                this.spin *= Math.exp(-SPIN_DAMP * dt);
                changed = true;
            } else {
                this.spin = 0;
            }
        }
        if (changed) this._place();
        return changed;
    }

    // ---- motion ----
    _glide(dt) {
        const g = this.goal;
        const dx = g.x - this.x;
        const dz = g.z - this.z;
        const dist = Math.hypot(dx, dz);
        const dyaw = shortest(g.yaw - this.yaw);
        if (dist < 1e-3 && Math.abs(dyaw) < 1e-3) {
            this.x = g.x;
            this.z = g.z;
            this.yaw = g.yaw;
            this.goal = null;
            return true;
        }
        if (dist > 1e-3) {
            const step = Math.min(dist, Math.min(g.speed, 0.25 + dist * 4.5) * dt);
            this.x += (dx / dist) * step;
            this.z += (dz / dist) * step;
        }
        this.yaw = shortest(this.yaw + clamp(dyaw, -TURN_RATE * dt, TURN_RATE * dt));
        return true;
    }

    _roll(dt) {
        if (Math.abs(this.vx) + Math.abs(this.vz) < 0.03) {
            this.vx = this.vz = 0;
            return false;
        }
        const f = (dx, dz) => this._moveBy(dx, dz);
        if (f(this.vx * dt, 0) < 0.5) this.vx *= -0.25;   // bumped: most of the speed is lost
        if (f(0, this.vz * dt) < 0.5) this.vz *= -0.25;
        const k = Math.exp(-FRICTION * dt);
        this.vx *= k;
        this.vz *= k;
        return true;
    }

    _pushedBy(w, dt, pushWalker) {
        const last = this._lastWalker;
        this._lastWalker = { x: w.x, z: w.z };
        const dx = this.x - w.x;
        const dz = this.z - w.z;
        const d = Math.hypot(dx, dz);
        const minD = RADIUS + WALKER_R;
        if (d >= minD) return false;
        const nx = d > 1e-4 ? dx / d : 1;
        const nz = d > 1e-4 ? dz / d : 0;
        const pen = minD - d;

        const x0 = this.x, z0 = this.z;
        this._moveBy(nx * pen, nz * pen);
        const got = (this.x - x0) * nx + (this.z - z0) * nz;
        const left = pen - got;
        // Against a wall, the desk or furniture: the chair can't give way, so the walker stops.
        if (left > 1e-3 && pushWalker) pushWalker(-nx * left, -nz * left);

        if (last && dt > 0 && got > 1e-4) {
            const wvx = (w.x - last.x) / dt;
            const wvz = (w.z - last.z) / dt;
            const toward = wvx * nx + wvz * nz;
            if (toward > 0.15) {
                const sp = Math.min(MAX_SPEED, toward * 0.85 + 0.35);
                this.vx = nx * sp;
                this.vz = nz * sp;
                this.spin = clamp(this.spin + (wvx * -nz + wvz * nx) * 0.9, -4, 4);
            }
        }
        return got > 1e-4;
    }

    /** Move by (dx, dz) as far as the space allows; returns the fraction that was possible (0..1). */
    _moveBy(dx, dz) {
        for (const f of [1, 0.5, 0.25, 0.1]) {
            const nx = this.x + dx * f;
            const nz = this.z + dz * f;
            if (this._free(nx, nz)) {
                this.x = nx;
                this.z = nz;
                return f;
            }
        }
        return 0;
    }

    _free(x, z) {
        const m = RADIUS + WALL_PAD;
        if (x < BOUNDS.minX + m || x > BOUNDS.maxX - m || z < BOUNDS.minZ + m || z > BOUNDS.maxZ - m) return false;
        const hits = (o) => {
            const cx = clamp(x, o.minX, o.maxX);
            const cz = clamp(z, o.minZ, o.maxZ);
            return (x - cx) * (x - cx) + (z - cz) * (z - cz) < RADIUS * RADIUS;
        };
        if (hits(this._tucked)) return false;
        for (const o of this.getObstacles()) {
            if (o !== this._desk && hits(o)) return false;
        }
        return true;
    }

    /** Put the model where the chair is: its centre at (x, z), turned by yaw about that centre. */
    _place() {
        const c = Math.cos(this.yaw);
        const s = Math.sin(this.yaw);
        const o = this.offset;
        this.obj.position.x = this.x + o.x * c + o.z * s;
        this.obj.position.z = this.z - o.x * s + o.z * c;
        this.obj.rotation.y = this.baseYaw + this.yaw;
    }
}
