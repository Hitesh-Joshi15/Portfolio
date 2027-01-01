// ===================================
// WORLD — CANVAS SCREEN (base for the in-room apps)
// A 2D canvas drawn onto a monitor/TV as a texture, with clickable regions so
// the screen can be used without leaving the room:
//   pointer uv (from the raycast)  ->  canvas pixel  ->  region under it.
// Subclasses implement render(ctx, w, h) and call this.region() for anything
// clickable while drawing. Redraws only happen when something changed.
// ===================================

const THREE = window.THREE;

export const FONT = "'Rajdhani', 'Segoe UI', system-ui, sans-serif";
export const MONO = "'Share Tech Mono', Consolas, monospace";
export const DISPLAY = "'Orbitron', 'Segoe UI', sans-serif";
export const FA = '"Font Awesome 6 Free"';
export const FAB = '"Font Awesome 6 Brands"';

let faReady = null;
/** Resolves once the Font Awesome / page webfonts can be drawn on a canvas. */
export function fontsReady() {
    if (faReady) return faReady;
    if (!document.fonts || !document.fonts.load) return (faReady = Promise.resolve());
    faReady = Promise.all([
        document.fonts.load(`900 20px ${FA}`, '\uf007'),
        document.fonts.load(`400 20px ${FAB}`, '\uf09b'),
        document.fonts.load(`600 20px ${FONT}`),
        document.fonts.load(`400 20px ${MONO}`),
        document.fonts.load(`700 20px ${DISPLAY}`),
    ]).catch(() => {});
    return faReady;
}

export class CanvasScreen {
    /**
     * @param {number} width   logical width (drawing units)
     * @param {number} height  logical height
     * @param {number} ss      supersampling (canvas pixels per unit)
     */
    constructor(width, height, ss = 1.5) {
        this.w = Math.round(width);
        this.h = Math.round(height);
        this.ss = ss;
        this.canvas = document.createElement('canvas');
        this.canvas.width = Math.round(this.w * ss);
        this.canvas.height = Math.round(this.h * ss);
        this.ctx = this.canvas.getContext('2d');
        this.texture = new THREE.CanvasTexture(this.canvas);
        this.texture.anisotropy = 8;
        if ('sRGBEncoding' in THREE) this.texture.encoding = THREE.sRGBEncoding;

        this.regions = [];
        this.hoverId = null;
        this.animating = false; // subclasses set while something moves (caret, spinner…)
        this.frameInterval = 0.12;
        this._acc = 0;
        this._dirty = true;
        this.onChange = null;   // (screen) — lets the room refresh hover after a redraw

        fontsReady().then(() => this.invalidate());
        // Web fonts (incl. the lazily-applied Font Awesome sheet) may finish later: redraw then.
        this._onFonts = () => this.invalidate();
        if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', this._onFonts);
    }

    invalidate() {
        this._dirty = true;
    }

    /** Called every frame by the room. */
    update(dt) {
        if (this.tick) this.tick(dt);
        if (this.animating) {
            this._acc += dt;
            if (this._acc >= this.frameInterval) {
                this._acc = 0;
                this._dirty = true;
            }
        }
        if (!this._dirty) return;
        this._dirty = false;
        this.draw();
    }

    draw() {
        const { ctx } = this;
        this.regions = [];
        ctx.setTransform(this.ss, 0, 0, this.ss, 0, 0);
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        this.render(ctx, this.w, this.h);
        this.texture.needsUpdate = true;
        if (this.onChange) this.onChange(this);
    }

    // Subclasses draw here.
    render() {}

    /** Register a clickable rectangle (drawing units) during render(). */
    region(x, y, w, h, onClick, { id = null, cursor = true, clip = null } = {}) {
        if (clip) {
            // Inside a scrolled viewport, only the visible part is clickable.
            const x0 = Math.max(x, clip.x);
            const y0 = Math.max(y, clip.y);
            const x1 = Math.min(x + w, clip.x + clip.w);
            const y1 = Math.min(y + h, clip.y + clip.h);
            if (x1 <= x0 || y1 <= y0) return;
            x = x0; y = y0; w = x1 - x0; h = y1 - y0;
        }
        this.regions.push({ x, y, w, h, onClick, id, cursor });
    }

    toCanvas(uv) {
        return { x: uv.x * this.w, y: (1 - uv.y) * this.h };
    }

    _regionAt(uv) {
        if (!uv) return null;
        const p = this.toCanvas(uv);
        for (let i = this.regions.length - 1; i >= 0; i--) {
            const r = this.regions[i];
            if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return r;
        }
        return null;
    }

    /** Pointer moved over the screen; returns true if something clickable is under it. */
    hover(uv) {
        const r = this._regionAt(uv);
        const id = r ? (r.id || `${Math.round(r.x)},${Math.round(r.y)}`) : null;
        if (id !== this.hoverId) {
            this.hoverId = id;
            this.invalidate();
        }
        return !!(r && r.cursor && r.onClick);
    }

    leave() {
        if (this.hoverId !== null) {
            this.hoverId = null;
            this.invalidate();
        }
    }

    /** True if a click at uv would land on something clickable. */
    hits(uv) {
        const r = this._regionAt(uv);
        return !!(r && r.onClick);
    }

    /** A click/tap at uv. Returns true if it hit something clickable. */
    click(uv) {
        const r = this._regionAt(uv);
        if (r && r.onClick) {
            r.onClick(this.toCanvas(uv));
            this.invalidate();
            return true;
        }
        return false;
    }

    /** Mouse wheel (pixels). Subclasses scroll something; true = used. */
    wheel() { return false; }

    /** Touch/mouse drag while zoomed in — dy in drawing units; true = used. */
    drag() { return false; }

    isHover(id) {
        return this.hoverId === id;
    }

    // ---- drawing helpers ----
    roundRect(x, y, w, h, r) {
        const { ctx } = this;
        const rr = Math.max(0, Math.min(r, w / 2, h / 2));
        ctx.beginPath();
        ctx.moveTo(x + rr, y);
        ctx.arcTo(x + w, y, x + w, y + h, rr);
        ctx.arcTo(x + w, y + h, x, y + h, rr);
        ctx.arcTo(x, y + h, x, y, rr);
        ctx.arcTo(x, y, x + w, y, rr);
        ctx.closePath();
    }

    /** Word-wrap `text` into lines no wider than maxW (current ctx font). */
    wrap(text, maxW, maxLines = Infinity) {
        const { ctx } = this;
        const out = [];
        for (const para of String(text).split('\n')) {
            const words = para.split(/\s+/).filter(Boolean);
            let line = '';
            for (const word of words) {
                const test = line ? `${line} ${word}` : word;
                if (ctx.measureText(test).width <= maxW || !line) {
                    line = test;
                    // A single word wider than the line: hard-break it.
                    while (ctx.measureText(line).width > maxW && line.length > 1) {
                        let cut = line.length - 1;
                        while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > maxW) cut--;
                        out.push(line.slice(0, cut));
                        line = line.slice(cut);
                    }
                } else {
                    out.push(line);
                    line = word;
                }
            }
            out.push(line);
        }
        if (out.length > maxLines) {
            const cut = out.slice(0, maxLines);
            let last = cut[maxLines - 1];
            while (last && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
            cut[maxLines - 1] = `${last}…`;
            return cut;
        }
        return out;
    }

    /** Text cut to maxW with an ellipsis. */
    fit(text, maxW) {
        const { ctx } = this;
        let t = String(text);
        if (ctx.measureText(t).width <= maxW) return t;
        while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
        return `${t}…`;
    }

    /** A Font Awesome glyph by its unicode character. */
    glyph(code, x, y, size, color, { brand = false, align = 'center' } = {}) {
        const { ctx } = this;
        ctx.save();
        ctx.font = brand ? `400 ${size}px ${FAB}` : `900 ${size}px ${FA}`;
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        ctx.fillText(code, x, y);
        ctx.restore();
    }

    /** Draw an image to cover a rectangle (cropping the overflow). */
    cover(img, x, y, w, h) {
        const s = Math.max(w / img.width, h / img.height);
        const sw = w / s;
        const sh = h / s;
        this.ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
    }

    dispose() {
        if (document.fonts && document.fonts.removeEventListener) document.fonts.removeEventListener('loadingdone', this._onFonts);
        this.texture.dispose();
    }
}

/** Fetch JSON once per URL (shared by the screens and the info panels). */
const jsonCache = new Map();
export function loadJSON(url) {
    if (!jsonCache.has(url)) {
        jsonCache.set(url, fetch(url, { credentials: 'same-origin' })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null));
    }
    return jsonCache.get(url);
}

/** Open a link (inside the click's user gesture so pop-up blockers allow it). */
export function openLink(url) {
    if (!url) return;
    if (/^(mailto:|tel:)/i.test(url)) {
        window.location.href = url;
        return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
}

/** Load an image once; resolves to HTMLImageElement or null. */
const imgCache = new Map();
export function loadImage(src) {
    if (!imgCache.has(src)) {
        imgCache.set(src, new Promise((resolve) => {
            const img = new Image();
            img.decoding = 'async';
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = src;
        }));
    }
    return imgCache.get(src);
}
