// ===================================
// WORLD — INTERACTABLES
// Raycasts the pointer against registered objects to drive hover highlight,
// a floating prompt label, and click dispatch. Reads pointer state from the
// InputManager (single source of truth), so it never fights drag-to-look:
//   pointer move (no button) -> hover
//   pointer down+up, no drag  -> click
//   pointer down+drag         -> look (handled by InputManager)
// Only objects whose `states` include the current state are considered.
// ===================================

const THREE = window.THREE;

export class Interactables {
    constructor(camera, container, getState) {
        this.camera = camera;
        this.container = container;
        this.getState = getState;
        this.items = [];
        this.hovered = null;
        this.raycaster = new THREE.Raycaster();

        this._prompt = document.createElement('div');
        this._prompt.className = 'world-interact-prompt';
        this.container.appendChild(this._prompt);
    }

    /**
     * @param {object} cfg {
     *   object3D, prompt (string or () => string), states[], highlight,
     *   onClick(hit), onDoubleClick(point), onHoverEnter(), onHoverLeave(),
     *   onHoverMove(hit) -> bool   (true = show the hand cursor, e.g. over a button),
     *   onWheel(deltaY, hit) -> bool,
     *   onPress(hit, ndc) -> bool   (true = start a grab; then onGrabMove / onGrabEnd),
     *   onGrabMove({ ndc, hit, samples }), onGrabEnd({ ndc, hit }, info) -> bool,
     *   accept(hit) -> bool         (false = ignore this hit, e.g. part of a bigger model)
     * }
     * `hit` = { point, uv, object, distance } of the nearest intersection.
     */
    register(cfg) {
        cfg.highlight = cfg.highlight !== false;
        cfg._baseScale = cfg.object3D.scale.clone();
        this.items.push(cfg);
        return cfg;
    }

    _activeItems(state) {
        return this.items.filter((i) => !i.states || i.states.includes(state));
    }

    _pick(ndc, state) {
        this.raycaster.setFromCamera(ndc, this.camera);
        let nearest = null;
        let nearestDist = Infinity;
        this._pickPoint = null;
        this._hit = null;
        for (const item of this._activeItems(state)) {
            const hits = this.raycaster.intersectObject(item.object3D, true);
            if (!hits.length || hits[0].distance >= nearestDist) continue;
            if (item.accept && !item.accept(hits[0])) continue;
            nearestDist = hits[0].distance;
            nearest = item;
            this._hit = hits[0];
            this._pickPoint = hits[0].point;
        }
        return nearest;
    }

    /** Raycast at an NDC point: { item, hit } or null. */
    pickAt(ndc) {
        const item = this._pick(ndc, this.getState());
        return item ? { item, hit: this._hit } : null;
    }

    // ---- grabs (InputManager.onPress / onGrabMove / onGrabEnd) ----
    press(ndc) {
        this._grabbed = null;
        const item = this._pick(ndc, this.getState());
        if (item && item.onPress && item.onPress(this._hit, ndc)) {
            this._grabbed = item;
            this._setHover(null, null);
            return true;
        }
        return false;
    }

    grabMove(ndc, samples) {
        const g = this._grabbed;
        if (!g || !g.onGrabMove) return;
        g.onGrabMove({ ndc, hit: this._hitOn(g, ndc), samples });
    }

    grabEnd(ndc, info) {
        const g = this._grabbed;
        this._grabbed = null;
        if (!g || !g.onGrabEnd) return false;
        return !!g.onGrabEnd({ ndc, hit: this._hitOn(g, ndc) }, info);
    }

    _hitOn(item, ndc) {
        this.raycaster.setFromCamera(ndc, this.camera);
        return this.raycaster.intersectObject(item.object3D, true)[0] || null;
    }

    /** Mouse wheel over the hovered item. */
    wheel(deltaY, input) {
        const item = input && input.hasPointer ? this._pick(input.pointerNDC, this.getState()) : null;
        return !!(item && item.onWheel && item.onWheel(deltaY, this._hit));
    }

    update(input) {
        const state = this.getState();

        // Double-click first (e.g. opening the sliding door).
        const dbl = input.consumeDoubleClick ? input.consumeDoubleClick() : null;
        if (dbl) {
            const hit = this._pick(dbl, state);
            const h = this._hit;
            this._setHover(null, input);
            if (hit && hit.onDoubleClick) hit.onDoubleClick(this._pickPoint, h);
            this._hoverKey = null;
            return;
        }

        // Click takes priority and is resolved at the click point.
        const click = input.consumeClick ? input.consumeClick() : null;
        if (click) {
            const hit = this._pick(click, state);
            const h = this._hit;
            this._setHover(null, input);
            if (hit && hit.onClick) hit.onClick(h);
            this._hoverKey = null;
            return;
        }

        // No hover while dragging (that's a look) or without a pointer (touch).
        if (input.isDragging || !input.hasPointer) {
            this._setHover(null, input);
            this._hoverKey = null;
            return;
        }

        // Re-pick only when the pointer, the camera or the state changed.
        const e = this.camera.matrixWorld.elements;
        const key = `${state}|${input.pointerNDC.x.toFixed(4)},${input.pointerNDC.y.toFixed(4)}|` +
            `${e[12].toFixed(4)},${e[13].toFixed(4)},${e[14].toFixed(4)},${e[8].toFixed(4)},${e[9].toFixed(4)},${e[10].toFixed(4)}|${this.items.length}`;
        if (key === this._hoverKey && !this._hoverDirty) {
            if (this.hovered) this._positionPrompt(input);
            return;
        }
        this._hoverKey = key;
        this._hoverDirty = false;
        this._setHover(this._pick(input.pointerNDC, state), input);
        if (this.hovered && this.hovered.onHoverMove) {
            document.body.classList.toggle('world-hovering', !!this.hovered.onHoverMove(this._hit) || !!this._promptText(this.hovered));
        }
    }

    /** Force the next update() to re-pick (e.g. a screen's content changed under the pointer). */
    invalidateHover() {
        this._hoverDirty = true;
    }

    _promptText(item) {
        return typeof item.prompt === 'function' ? item.prompt() : item.prompt;
    }

    _setHover(item, input) {
        if (this.hovered === item) {
            if (item && input) this._positionPrompt(input);
            return;
        }

        if (this.hovered) {
            if (this.hovered.highlight) this.hovered.object3D.scale.copy(this.hovered._baseScale);
            if (this.hovered.onHoverLeave) this.hovered.onHoverLeave();
        }

        this.hovered = item;

        if (item) {
            if (item.highlight) item.object3D.scale.copy(item._baseScale).multiplyScalar(1.04);
            if (item.onHoverEnter) item.onHoverEnter();
        }
        const text = item ? this._promptText(item) : null;
        if (text) {
            this._prompt.textContent = text;
            this._prompt.classList.add('visible');
            if (input) this._positionPrompt(input);
            document.body.classList.add('world-hovering');
        } else {
            this._prompt.classList.remove('visible');
            document.body.classList.remove('world-hovering');
        }
    }

    _positionPrompt(input) {
        const c = input.pointerClient;
        if (!c) return;
        this._prompt.style.left = `${c.x + 18}px`;
        this._prompt.style.top = `${c.y + 18}px`;
    }

    dispose() {
        if (this.hovered && this.hovered.highlight) {
            this.hovered.object3D.scale.copy(this.hovered._baseScale);
        }
        this.hovered = null;
        this._prompt.remove();
        document.body.classList.remove('world-hovering');
        this.items = [];
    }
}
