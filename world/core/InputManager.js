// ===================================
// WORLD — INPUT MANAGER
// Unified keyboard + pointer (mouse & touch) input.
// WASD movement, drag-to-look, Shift sprint, Esc to come back out.
// Hooks set by WorldApp:
//   onEscape()                    — Esc pressed (not while typing in a field)
//   keyHandler(e, down) -> bool   — claim a key (e.g. the TV arcade); true = handled
//   onPress(ndc, e) -> bool       — true turns this press into a "grab" (no look):
//   onGrabMove(ndc, e, samples)     the pointer moves while grabbing; samples =
//                                   [{x, y, t}] NDC per raw (coalesced) move, t = event time
//   onGrabEnd(ndc, info) -> bool    released; true = consumed (no click); info.t = event time
//   onPointerRelease()            — after a release, so clicks run inside the
//                                   user gesture (pop-ups, keyboard focus)
//   onWheel(deltaY, e) -> bool    — true = handled (page doesn't scroll)
// ===================================

const isTyping = (t) => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));

export class InputManager {
    constructor(domElement) {
        this.dom = domElement;
        this.enabled = true;

        this.keys = new Set();
        this._look = { dx: 0, dy: 0 };   // accumulated since last consumeLook()
        this._dragging = false;
        this._dragPointerId = null;      // the one pointer that owns the look drag
        this._joystick = null;           // optional TouchJoystick (movement on touch)
        this._lastX = 0;
        this._lastY = 0;

        // Pointer position (hover) + click detection.
        this.pointerNDC = { x: 0, y: 0 };
        this.pointerClient = { x: 0, y: 0 };
        this.hasPointer = false;
        this._downX = 0;
        this._downY = 0;
        this._downT = 0;
        this._moved = false;
        this._downValid = false;
        this._pendingClick = null;
        this._pendingDoubleClick = null;
        this._lastClickT = 0;
        this._lastClickPos = { x: 0, y: 0 };

        this.onEscape = null;            // set by WorldApp
        this.keyHandler = null;
        this.onPress = null;
        this.onGrabMove = null;
        this.onGrabEnd = null;
        this.onPointerRelease = null;
        this.onWheel = null;
        this._grab = false;

        // Bind once so add/removeEventListener match.
        this._onKeyDown = this._onKeyDown.bind(this);
        this._onKeyUp = this._onKeyUp.bind(this);
        this._onPointerDown = this._onPointerDown.bind(this);
        this._onPointerMove = this._onPointerMove.bind(this);
        this._onPointerUp = this._onPointerUp.bind(this);
        this._onPointerCancel = this._onPointerCancel.bind(this);
        this._onWheel = this._onWheel.bind(this);

        this._attach();
    }

    _attach() {
        window.addEventListener('keydown', this._onKeyDown);
        window.addEventListener('keyup', this._onKeyUp);
        this.dom.addEventListener('pointerdown', this._onPointerDown);
        window.addEventListener('pointermove', this._onPointerMove);
        window.addEventListener('pointerup', this._onPointerUp);
        window.addEventListener('pointercancel', this._onPointerCancel);
        this.dom.addEventListener('wheel', this._onWheel, { passive: false });
        this.dom.style.touchAction = 'none'; // stop touch scrolling over the canvas
    }

    dispose() {
        window.removeEventListener('keydown', this._onKeyDown);
        window.removeEventListener('keyup', this._onKeyUp);
        this.dom.removeEventListener('pointerdown', this._onPointerDown);
        window.removeEventListener('pointermove', this._onPointerMove);
        window.removeEventListener('pointerup', this._onPointerUp);
        window.removeEventListener('pointercancel', this._onPointerCancel);
        this.dom.removeEventListener('wheel', this._onWheel);
    }

    // ---- keyboard ----
    _onKeyDown(e) {
        // Typing in a text field (e.g. the chat on the desk screen) must not walk
        // the camera; Esc just leaves the field.
        if (isTyping(e.target)) {
            if (e.key === 'Escape') e.target.blur();
            return;
        }
        if (!this.enabled) return;
        const k = e.key.toLowerCase();
        if (k === 'escape') {
            if (typeof this.onEscape === 'function') this.onEscape();
            return;
        }
        if (this.keyHandler && this.keyHandler(e, true)) {
            e.preventDefault();
            return;
        }
        this.keys.add(k);
    }

    _onKeyUp(e) {
        this.keys.delete(e.key.toLowerCase());
        if (this.keyHandler && this.enabled && !isTyping(e.target)) this.keyHandler(e, false);
    }

    _onWheel(e) {
        if (!this.enabled || !this.onWheel) return;
        if (this.onWheel(e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY, e)) e.preventDefault();
    }

    // ---- pointer (look / grab) ----
    _onPointerDown(e) {
        if (!this.enabled) return;
        if (this._dragPointerId !== null) return; // a finger already owns the drag
        // A tap on the canvas leaves any focused text field (the on-screen chat).
        if (isTyping(document.activeElement)) document.activeElement.blur();
        this._dragPointerId = e.pointerId;
        this._dragging = true;
        this._lastX = e.clientX;
        this._lastY = e.clientY;
        this._downX = e.clientX;
        this._downY = e.clientY;
        this._downT = performance.now();
        this._moved = false;
        this._downValid = true;
        this._grab = !!(this.onPress && this.onPress(this._toNDC(e.clientX, e.clientY), e));
        if (!this._grab) this.dom.classList.add('world-grabbing');
    }

    _onPointerMove(e) {
        this.pointerClient.x = e.clientX;
        this.pointerClient.y = e.clientY;
        const ndc = this._toNDC(e.clientX, e.clientY);
        this.pointerNDC.x = ndc.x;
        this.pointerNDC.y = ndc.y;
        this.hasPointer = true;

        if (!this._dragging || !this.enabled) return;
        if (e.pointerId !== this._dragPointerId) return; // other fingers don't steer the look
        if (Math.abs(e.clientX - this._downX) > 6 || Math.abs(e.clientY - this._downY) > 6) {
            this._moved = true;
        }
        if (this._grab) {
            if (this.onGrabMove) {
                // The browser merges moves per frame; the raw ones keep a fast flick measurable.
                const raw = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
                const samples = (raw.length ? raw : [e]).map((m) => ({ ...this._toNDC(m.clientX, m.clientY), t: m.timeStamp }));
                this.onGrabMove(ndc, e, samples);
            }
        } else {
            this._look.dx += e.clientX - this._lastX;
            this._look.dy += e.clientY - this._lastY;
        }
        this._lastX = e.clientX;
        this._lastY = e.clientY;
    }

    _onPointerUp(e) {
        if (e.pointerId !== this._dragPointerId) return;
        const grab = this._grab;
        this._grab = false;
        this._dragPointerId = null;
        this._dragging = false;
        this.dom.classList.remove('world-grabbing');
        if (!this.enabled || !this._downValid) return;
        this._downValid = false;
        const dt = performance.now() - this._downT;
        const ndc = this._toNDC(e.clientX, e.clientY);
        if (grab && this.onGrabEnd && this.onGrabEnd(ndc, { dt, moved: this._moved, t: e.timeStamp })) {
            this._release();
            return;
        }
        if (!this._moved && dt < 450) {
            const now = performance.now();
            const isDouble = now - this._lastClickT < 350 &&
                Math.abs(e.clientX - this._lastClickPos.x) < 14 &&
                Math.abs(e.clientY - this._lastClickPos.y) < 14;
            if (isDouble) {
                this._pendingDoubleClick = { x: ndc.x, y: ndc.y };
                this._pendingClick = null; // 2nd click of a double: don't also fire a single
                this._lastClickT = 0;
            } else {
                this._pendingClick = { x: ndc.x, y: ndc.y };
                this._lastClickT = now;
                this._lastClickPos = { x: e.clientX, y: e.clientY };
            }
        }
        this._release();
    }

    _onPointerCancel(e) {
        if (e.pointerId !== this._dragPointerId) return;
        if (this._grab && this.onGrabEnd) {
            this.onGrabEnd(this._toNDC(e.clientX, e.clientY), { dt: 0, moved: true, cancelled: true });
        }
        this._grab = false;
        this._dragPointerId = null;
        this._dragging = false;
        this._downValid = false;
        this.dom.classList.remove('world-grabbing');
    }

    _release() {
        if (typeof this.onPointerRelease === 'function') this.onPointerRelease();
    }

    // ---- per-frame reads ----

    /** Returns accumulated look delta in pixels and resets it. */
    consumeLook() {
        const out = { dx: this._look.dx, dy: this._look.dy };
        this._look.dx = 0;
        this._look.dy = 0;
        return out;
    }

    /** Returns {x,y} NDC of a click since last frame, or null. */
    consumeClick() {
        const c = this._pendingClick;
        this._pendingClick = null;
        return c;
    }

    /** Returns {x,y} NDC of a double-click since last frame, or null. */
    consumeDoubleClick() {
        const c = this._pendingDoubleClick;
        this._pendingDoubleClick = null;
        return c;
    }

    get isDragging() {
        return this._dragging;
    }

    _toNDC(clientX, clientY) {
        const rect = this.dom.getBoundingClientRect();
        return {
            x: ((clientX - rect.left) / rect.width) * 2 - 1,
            y: -((clientY - rect.top) / rect.height) * 2 + 1,
        };
    }

    /** Normalised movement intent from WASD / arrow keys + optional joystick. */
    getMove() {
        let forward = 0;
        let right = 0;
        if (this.keys.has('w') || this.keys.has('arrowup')) forward += 1;
        if (this.keys.has('s') || this.keys.has('arrowdown')) forward -= 1;
        if (this.keys.has('d') || this.keys.has('arrowright')) right += 1;
        if (this.keys.has('a') || this.keys.has('arrowleft')) right -= 1;
        if (this._joystick && this._joystick.active) {
            forward += this._joystick.vector.forward;
            right += this._joystick.vector.right;
        }
        return { forward, right };
    }

    /** Merge a TouchJoystick's analog vector into getMove(). */
    attachJoystick(joystick) {
        this._joystick = joystick;
    }

    get sprinting() {
        return this.keys.has('shift');
    }

    /** Clear any held keys (e.g. when switching modes). */
    resetKeys() {
        this.keys.clear();
    }
}
