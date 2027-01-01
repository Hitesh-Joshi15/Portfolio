// ===================================
// WORLD — CAMERA RIG
// Owns the camera's yaw/pitch/position and the sit<->stand tween.
// Two modes:
//   seated  — swivel within a limited arc, no walking
//   walking — full look + WASD movement with simple AABB collision
// Uses the global THREE (r128) already loaded by index.html.
// ===================================

import { TUNING } from '../config/theme.js';
import { BOUNDS, BALCONY, OBSTACLES, CAMERA_PRESETS } from '../config/layout.js';

const THREE = window.THREE;

function shortestAngleDelta(from, to) {
    let d = (to - from) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
}

function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class CameraRig {
    constructor(camera) {
        this.camera = camera;
        this.mode = 'seated';
        this.balconyOpen = false; // the sliding door starts closed
        this.doorGapMinZ = 0;     // world-Z span you can pass while the door is open
        this.doorGapMaxZ = 0;

        this.yaw = 0;    // radians, 0 = facing the monitor (-Z)
        this.pitch = 0;
        this.position = new THREE.Vector3();

        // Seated swivel is measured relative to this base yaw.
        this.seatedBaseYaw = 0;

        // Where the chair is right now ({ x, z, yaw, homeX, homeZ }); the seated camera rides with it.
        this.seatProvider = null;
        this._seatYaw = 0;

        this._tween = null;
        this.obstacles = OBSTACLES.slice(); // per-instance; RoomScene adds solid models
        this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
        this._fwd = new THREE.Vector3();
        this._right = new THREE.Vector3();

        this._applyPreset(CAMERA_PRESETS.seated);
        this._commit();
    }

    get isTweening() {
        return this._tween !== null;
    }

    // ---- public transitions ----
    sit(onComplete) {
        this._startTween(CAMERA_PRESETS.seated, 'seated', onComplete, true);
    }

    stand(onComplete) {
        this._startTween(CAMERA_PRESETS.standing, 'walking', onComplete);
    }

    focusMonitor(onComplete) {
        this._startTween(CAMERA_PRESETS.monitorFocus, 'monitor', onComplete);
    }

    /**
     * Tween to any preset { position, lookAt }. Modes: 'seated' | 'walking' |
     * 'monitor' / 'focus' (no look, no walk) | 'lying' (look around a little).
     */
    goTo(preset, mode, onComplete) {
        this._startTween(preset, mode, onComplete);
    }

    /** Where the camera is and what it looks at (a preset goTo() can return to). */
    snapshot() {
        const look = new THREE.Vector3(0, 0, -1).applyEuler(this._euler.set(this.pitch, this.yaw, 0, 'YXZ'));
        return {
            position: this.position.clone(),
            lookAt: this.position.clone().add(look),
        };
    }

    /** Snap instantly to the (possibly updated) seated preset, wherever the chair is. */
    reseat() {
        this._tween = null;
        const p = this._seatPose();
        this.position.copy(p.position);
        this.yaw = p.yaw;
        this.pitch = p.pitch;
        this.seatedBaseYaw = p.yaw;
        this._seatYaw = p.yaw;
        this.mode = 'seated';
        this._commit();
    }

    /** Push the walker by (dx, dz) — e.g. a chair that can't roll any further — without entering walls or furniture. */
    nudge(dx, dz) {
        const x = this.position.x + dx;
        const z = this.position.z + dz;
        if (this._walkable(x, this.position.z) && !this._blocked(x, this.position.z)) this.position.x = x;
        if (this._walkable(this.position.x, z) && !this._blocked(this.position.x, z)) this.position.z = z;
    }

    // ---- per-frame ----
    update(dt, input) {
        if (this._tween) {
            this._updateTween(dt);
            this._commit();
            return;
        }
        if (this.mode === 'seated') this._followSeat(dt);
        this._applyLook(input);
        if (this.mode === 'walking') this._applyMove(dt, input);
        this._commit();
    }

    // ---- seat ----
    /** The seated eye: the seated preset, carried along with the chair (it slides and swivels about its centre). */
    _seatPose() {
        const base = CAMERA_PRESETS.seated;
        const yp = this._presetToYawPitch(base);
        const pos = new THREE.Vector3(base.position.x, base.position.y, base.position.z);
        const s = this.seatProvider ? this.seatProvider() : null;
        if (!s) return { position: pos, yaw: yp.yaw, pitch: yp.pitch };
        const rx = base.position.x - s.homeX;
        const rz = base.position.z - s.homeZ;
        const c = Math.cos(s.yaw);
        const sn = Math.sin(s.yaw);
        pos.x = s.x + rx * c + rz * sn;
        pos.z = s.z - rx * sn + rz * c;
        return { position: pos, yaw: yp.yaw + s.yaw, pitch: yp.pitch };
    }

    _followSeat(dt = 0) {
        if (!this.seatProvider) return;
        const p = this._seatPose();
        const moved = p.position.distanceToSquared(this.position) > 1e-8;
        this.position.copy(p.position);
        const dy = shortestAngleDelta(this._seatYaw, p.yaw);
        if (dy !== 0) {
            this.yaw += dy;
            this.seatedBaseYaw += dy;
        }
        this._seatYaw = p.yaw;
        // A swivel left over from looking across at a side screen eases away while the chair rolls,
        // so the screen that was clicked ends up straight ahead instead of overshooting.
        if (dt > 0 && (moved || dy !== 0)) {
            const off = shortestAngleDelta(this.seatedBaseYaw, this.yaw);
            this.yaw -= off * (1 - Math.exp(-4 * Math.min(dt, 0.05)));
        }
    }

    // ---- look ----
    _applyLook(input) {
        const look = input.consumeLook();
        if (this.mode !== 'seated' && this.mode !== 'walking' && this.mode !== 'lying') return;
        if (look.dx === 0 && look.dy === 0) return;

        // LOOK DIRECTION — INVERTED (FPS style, changed by request 2026-08-17):
        //   drag right => you look right   drag down => you look down
        // (the camera follows the cursor; the room moves opposite the drag.)
        this.yaw -= look.dx * TUNING.lookSensitivity;
        this.pitch -= look.dy * TUNING.lookSensitivity;
        this.pitch = THREE.MathUtils.clamp(this.pitch, -TUNING.pitchLimit, TUNING.pitchLimit);

        if (this.mode === 'seated') {
            const min = this.seatedBaseYaw - TUNING.seatedYawLimit;
            const max = this.seatedBaseYaw + TUNING.seatedYawLimit;
            this.yaw = THREE.MathUtils.clamp(this.yaw, min, max);
        } else if (this.mode === 'lying') {
            // Lying on your back: turn your head, but not all the way round.
            this.yaw = THREE.MathUtils.clamp(this.yaw, this.seatedBaseYaw - 0.6 * Math.PI, this.seatedBaseYaw + 0.6 * Math.PI);
            this.pitch = THREE.MathUtils.clamp(this.pitch, -0.1 * Math.PI, 0.42 * Math.PI);
        }
    }

    // ---- movement ----
    _applyMove(dt, input) {
        const mv = input.getMove();
        if (mv.forward === 0 && mv.right === 0) return;

        this._directions();
        const speed = TUNING.walkSpeed * (input.sprinting ? TUNING.sprintMultiplier : 1) * dt;

        let dx = this._fwd.x * mv.forward + this._right.x * mv.right;
        let dz = this._fwd.z * mv.forward + this._right.z * mv.right;
        const len = Math.hypot(dx, dz);
        if (len > 0) {
            // Analog magnitude: half-tilted joystick walks at half speed
            // (keyboard input is always magnitude >= 1, so it's unaffected).
            const mag = Math.min(1, Math.hypot(mv.forward, mv.right));
            dx = (dx / len) * speed * mag;
            dz = (dz / len) * speed * mag;
        }

        // Axis-separated so you slide along walls/desk; the region test keeps you
        // inside the room OR out on the balcony (through the wall opening).
        const tryX = this.position.x + dx;
        if (this._walkable(tryX, this.position.z) && !this._blocked(tryX, this.position.z)) this.position.x = tryX;
        const tryZ = this.position.z + dz;
        if (this._walkable(this.position.x, tryZ) && !this._blocked(this.position.x, tryZ)) this.position.z = tryZ;
    }

    _directions() {
        this._euler.set(0, this.yaw, 0, 'YXZ'); // horizontal only for movement
        this._fwd.set(0, 0, -1).applyEuler(this._euler);
        this._right.set(1, 0, 0).applyEuler(this._euler);
    }

    _walkable(x, z) {
        const p = TUNING.collisionPadding;
        const inRoom = x >= BOUNDS.minX + p && x <= BOUNDS.maxX - p &&
                       z >= BOUNDS.minZ + p && z <= BOUNDS.maxZ - p;
        if (inRoom) return true;
        // The balcony platform is a physical area (only reachable via the door gap).
        const inBalcony = x > BOUNDS.maxX + p && x <= BALCONY.maxX - p &&
                          z >= BALCONY.minZ + p && z <= BALCONY.maxZ - p;
        if (inBalcony) return true;
        // The doorway threshold only lets you through the OPENED section of the door.
        return this.balconyOpen &&
               x > BOUNDS.maxX - p && x <= BOUNDS.maxX + p &&
               z >= this.doorGapMinZ + p && z <= this.doorGapMaxZ - p;
    }

    /** Open/close the door gap for the walker. gapMin/Max = world-Z of the opening. */
    setBalcony(open, gapMinZ = 0, gapMaxZ = 0) {
        this.balconyOpen = !!open;
        this.doorGapMinZ = gapMinZ;
        this.doorGapMaxZ = gapMaxZ;
    }

    /** Register an extra axis-aligned footprint { minX, maxX, minZ, maxZ } to collide with. */
    addObstacle(box) {
        this.obstacles.push(box);
    }

    _blocked(x, z) {
        const p = TUNING.collisionPadding;
        for (const o of this.obstacles) {
            if (x > o.minX - p && x < o.maxX + p && z > o.minZ - p && z < o.maxZ + p) return true;
        }
        return false;
    }

    // ---- tween ----
    _startTween(preset, afterMode, onComplete = null, seat = false) {
        const target = seat ? this._seatPose() : this._presetToYawPitch(preset);
        const to = seat ? target.position : new THREE.Vector3(preset.position.x, preset.position.y, preset.position.z);
        this._tween = {
            t: 0,
            duration: TUNING.transitionDuration,
            fromPos: this.position.clone(),
            toPos: to,
            fromYaw: this.yaw,
            yawDelta: shortestAngleDelta(this.yaw, target.yaw),
            fromPitch: this.pitch,
            toPitch: target.pitch,
            afterMode,
            onComplete,
            seat,   // the target follows the chair while it rolls into place
        };
    }

    _updateTween(dt) {
        const tw = this._tween;
        tw.t = Math.min(1, tw.t + dt / tw.duration);
        const e = easeInOutCubic(tw.t);

        if (tw.seat) {
            const p = this._seatPose();
            tw.toPos.copy(p.position);
            tw.yawDelta = shortestAngleDelta(tw.fromYaw, p.yaw);
            tw.toPitch = p.pitch;
        }
        this.position.lerpVectors(tw.fromPos, tw.toPos, e);
        this.yaw = tw.fromYaw + tw.yawDelta * e;
        this.pitch = tw.fromPitch + (tw.toPitch - tw.fromPitch) * e;

        if (tw.t >= 1) {
            this.mode = tw.afterMode;
            if (tw.afterMode === 'seated' || tw.afterMode === 'lying') this.seatedBaseYaw = this.yaw;
            if (tw.afterMode === 'seated') this._seatYaw = this._seatPose().yaw;
            const done = tw.onComplete;
            this._tween = null;
            if (done) done();
        }
    }

    // ---- helpers ----
    _applyPreset(preset) {
        this.position.set(preset.position.x, preset.position.y, preset.position.z);
        const yp = this._presetToYawPitch(preset);
        this.yaw = yp.yaw;
        this.pitch = yp.pitch;
        this.seatedBaseYaw = yp.yaw;
    }

    _presetToYawPitch(preset) {
        const dir = new THREE.Vector3(
            preset.lookAt.x - preset.position.x,
            preset.lookAt.y - preset.position.y,
            preset.lookAt.z - preset.position.z,
        ).normalize();
        return {
            yaw: Math.atan2(-dir.x, -dir.z),
            pitch: Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)),
        };
    }

    _commit() {
        this._euler.set(this.pitch, this.yaw, 0, 'YXZ');
        this.camera.quaternion.setFromEuler(this._euler);
        this.camera.position.copy(this.position);
    }
}
