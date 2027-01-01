// ===================================
// WORLD — CHAT APP (portrait monitor)
// The portfolio chatbot running on the tall desk screen. Same backend, model
// list and saved conversation as the site's chat widget (tools/js/chat-core.js,
// sessionStorage "pcwChat" / "pcwModel"), so a chat started here continues on
// the main site and back. Typing goes through a hidden real <input> (TextProxy)
// and is mirrored on the canvas with a blinking caret.
// ===================================

import { CanvasScreen, FONT, DISPLAY, loadImage, loadJSON, openLink } from './CanvasScreen.js';
import { sendChat, loadConfig, PREVIEW_PROVIDERS, MAX_INPUT } from '../../tools/js/chat-core.js';

const HISTORY_KEY = 'pcwChat';
const MODEL_KEY = 'pcwModel';
const MAX_SAVED = 20;
const AVATAR = 'images/Hitesh-icon-ai.webp';

const C = {
    bg: '#0b0d16', head: '#11142a', line: 'rgba(255,255,255,0.08)', text: '#eef1ff', dim: '#a3a8c6',
    faint: '#666b8c', cyan: '#00f0ff', user: '#1b6f8a', bot: 'rgba(255,255,255,0.07)', err: 'rgba(248,113,113,0.18)',
};

const store = {
    get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* storage blocked */ } },
};

/** Canvas can't show links/markdown: keep the words, show URLs in brackets. */
function plain(text) {
    return String(text)
        .replace(/\r/g, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/__(.+?)__/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
        .replace(/^#{1,6}\s*/gm, '')
        .replace(/^\s*[-*]\s+/gm, '• ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

export class ChatApp extends CanvasScreen {
    /**
     * @param {number} aspect  glass width / height (portrait, < 1)
     * @param {{ textProxy: import('../ui/TextProxy.js').TextProxy }} deps
     */
    constructor(aspect, { textProxy } = {}) {
        const w = 540;
        const h = Math.round(w / aspect);
        super(w, h, 1.5);
        this.proxy = textProxy;
        this.history = this._loadHistory();
        this.view = this.history.map((m) => ({ role: m.role, text: plain(m.content) }));
        this.models = [];
        this.model = '';
        this.modelLabel = 'Loading…';
        this.suggestions = [];
        this.input = '';
        this.caret = 0;
        this.focused = false;
        this.busy = false;
        this.scrollUp = 0;     // distance scrolled up from the newest message
        this.maxScroll = 0;
        this._layoutCache = new WeakMap();
        this._controller = null;

        loadImage(AVATAR).then((img) => { this.avatar = img; this.invalidate(); });
        // The live model list is fetched on first use, not for every room visitor.
        this._modelsLoad = null;
        this._setModels(PREVIEW_PROVIDERS);
        loadJSON('data/chatbot/faq.json').then((d) => {
            this.suggestions = ((d && d.entries) || []).filter((e) => e.suggested).map((e) => e.question).slice(0, 4);
            this.invalidate();
        });
    }

    _loadHistory() {
        try {
            const raw = JSON.parse(store.get(HISTORY_KEY) || '[]');
            return Array.isArray(raw)
                ? raw.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
                : [];
        } catch {
            return [];
        }
    }

    _setModels(providers) {
        this.models = providers.flatMap((p) => p.models.map((m) => ({ value: `${p.id}|${m.id}`, label: m.label })));
        const saved = store.get(MODEL_KEY);
        const pick = this.models.find((m) => m.value === saved) || this.models[0];
        if (pick) {
            this.model = pick.value;
            this.modelLabel = pick.label;
        }
        this.invalidate();
    }

    /** Swap the preview list for the providers that actually have keys (once). */
    _ensureModels() {
        if (!this._modelsLoad) {
            this._modelsLoad = loadConfig().then((config) => {
                const listed = config && config.providers;
                if (listed && listed.length) this._setModels(listed);
            });
        }
        return this._modelsLoad;
    }

    click(uv) {
        this._ensureModels();
        return super.click(uv);
    }

    _cycleModel() {
        if (!this.models.length || this.busy) return;
        const i = this.models.findIndex((m) => m.value === this.model);
        const next = this.models[(i + 1) % this.models.length];
        this.model = next.value;
        this.modelLabel = next.label;
        store.set(MODEL_KEY, this.model);
    }

    _focus() {
        if (!this.proxy) return;
        this.proxy.focus({
            onInput: (value, caret) => {
                this.focused = true;
                this.input = value;
                this.caret = caret;
                this._updateAnim();
                this.invalidate();
            },
            onSubmit: (value) => this.send(value),
            onBlur: () => {
                this.focused = false;
                this._updateAnim();
                this.invalidate();
            },
        }, { value: this.input, placeholder: 'Ask about my work…', maxLength: MAX_INPUT });
    }

    _updateAnim() {
        this.animating = this.busy || this.focused;
        this.frameInterval = this.busy ? 0.3 : 0.5;
    }

    async send(text) {
        text = String(text || '').trim();
        if (this.busy || !text || !this.model) return;
        this.busy = true;
        this.scrollUp = 0;
        this.input = '';
        if (this.proxy) this.proxy.setValue('');
        const asked = { role: 'user', text };
        const pending = { role: 'assistant', pending: true };
        this.view = this.view.filter((m) => !m.error);
        this.view.push(asked, pending);
        this._updateAnim();
        this.invalidate();
        this._controller = new AbortController();
        try {
            await this._ensureModels();
            const result = await sendChat({
                model: this.model,
                messages: [...this.history, { role: 'user', content: text }],
                signal: this._controller.signal,
            });
            this.history.push({ role: 'user', content: text }, { role: 'assistant', content: result.reply });
            store.set(HISTORY_KEY, JSON.stringify(this.history.slice(-MAX_SAVED)));
            pending.pending = false;
            pending.text = plain(result.reply);
            pending.meta = result.fallback ? `Answered by ${result.label}` : '';
        } catch (error) {
            this.view = this.view.filter((m) => m !== pending && m !== asked);
            if (error.name !== 'AbortError') {
                this.view.push({
                    role: 'assistant',
                    error: true,
                    text: error instanceof TypeError
                        ? 'Could not reach the chat service. It runs on the live site — please try again there.'
                        : error.message,
                });
            }
            if (!this.input) {
                this.input = text;
                if (this.proxy && this.focused) this.proxy.setValue(text);
            }
        } finally {
            this.busy = false;
            this._controller = null;
            this._updateAnim();
            this.invalidate();
        }
    }

    _reset() {
        if (this._controller) this._controller.abort();
        this.history = [];
        this.view = [];
        this.scrollUp = 0;
        store.set(HISTORY_KEY, '[]');
    }

    wheel(dy) {
        if (!this.maxScroll) return false;
        this.scrollUp = Math.max(0, Math.min(this.maxScroll, this.scrollUp - dy * 0.6));
        this.invalidate();
        return true;
    }

    drag(dy) {
        if (!this.maxScroll) return false;
        this.scrollUp = Math.max(0, Math.min(this.maxScroll, this.scrollUp + dy));
        this.invalidate();
        return true;
    }

    // ---- drawing ----
    render(ctx, w, h) {
        ctx.fillStyle = C.bg;
        ctx.fillRect(0, 0, w, h);
        const headH = 96;
        const barH = 92;
        this._header(ctx, w, headH);

        const area = { x: 0, y: headH, w, h: h - headH - barH };
        ctx.save();
        ctx.beginPath();
        ctx.rect(area.x, area.y, area.w, area.h);
        ctx.clip();
        if (!this.view.length) this._empty(ctx, w, area);
        else this._log(ctx, w, area);
        ctx.restore();

        this._inputBar(ctx, w, h - barH, barH);
    }

    _header(ctx, w, hh) {
        ctx.fillStyle = C.head;
        ctx.fillRect(0, 0, w, hh);
        ctx.fillStyle = C.line;
        ctx.fillRect(0, hh - 1, w, 1);
        this._avatar(ctx, 46, hh / 2, 28);

        ctx.font = `700 24px ${FONT}`;
        ctx.fillStyle = C.text;
        ctx.fillText('Ask my AI', 86, 40);
        const hov = this.isHover('model');
        ctx.font = `600 18px ${FONT}`;
        const label = this.fit(`${this.modelLabel}  ▾`, w - 86 - 120);
        const lw = ctx.measureText(label).width;
        ctx.beginPath();
        ctx.arc(92, 63, 4, 0, Math.PI * 2);
        ctx.fillStyle = this.models.length ? '#34d399' : C.faint;
        ctx.fill();
        ctx.fillStyle = hov ? C.cyan : C.dim;
        ctx.fillText(label, 102, 69);
        this.region(86, 48, lw + 24, 32, () => this._cycleModel(), { id: 'model' });

        const btn = (x, glyph, id, onClick) => {
            const hv = this.isHover(id);
            ctx.fillStyle = hv ? 'rgba(0,240,255,0.14)' : 'rgba(255,255,255,0.06)';
            this.roundRect(x, 26, 44, 44, 12);
            ctx.fill();
            this.glyph(glyph, x + 22, 48, 18, hv ? C.cyan : C.dim);
            this.region(x, 26, 44, 44, onClick, { id });
        };
        btn(w - 108, '\uf2f9', 'new', () => this._reset());
        btn(w - 56, '\uf35d', 'full', () => openLink('tools/portfolio-chat.html'));
    }

    _avatar(ctx, cx, cy, r) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.clip();
        if (this.avatar) this.cover(this.avatar, cx - r, cy - r, r * 2, r * 2);
        else {
            ctx.fillStyle = '#5200ff';
            ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        }
        ctx.restore();
        ctx.strokeStyle = 'rgba(0,240,255,0.7)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, r + 1, 0, Math.PI * 2);
        ctx.stroke();
    }

    _empty(ctx, w, area) {
        let y = area.y + 50;
        this._avatar(ctx, w / 2, y + 56, 56);
        y += 140;
        ctx.textAlign = 'center';
        ctx.font = `700 26px ${DISPLAY}`;
        ctx.fillStyle = C.text;
        ctx.fillText('Hi there!', w / 2, y + 10);
        ctx.font = `500 21px ${FONT}`;
        ctx.fillStyle = C.dim;
        const intro = this.wrap('I’m Hitesh’s AI assistant. Ask me about his work, projects or skills.', w - 80);
        intro.forEach((l, i) => ctx.fillText(l, w / 2, y + 48 + i * 28));
        ctx.textAlign = 'left';
        y += 48 + intro.length * 28 + 20;

        ctx.font = `600 19px ${FONT}`;
        for (const q of this.suggestions) {
            const lines = this.wrap(q, w - 96, 2);
            const ch = 20 + lines.length * 24;
            const id = `sug-${q}`;
            const hov = this.isHover(id);
            ctx.fillStyle = hov ? 'rgba(0,240,255,0.14)' : 'rgba(167,139,250,0.12)';
            this.roundRect(32, y, w - 64, ch, 14);
            ctx.fill();
            ctx.fillStyle = hov ? C.cyan : C.text;
            lines.forEach((l, i) => ctx.fillText(l, 48, y + 28 + i * 24));
            this.region(32, y, w - 64, ch, () => this.send(q), { id, clip: area });
            y += ch + 10;
        }
        this.maxScroll = 0;
    }

    _layout(ctx, m, maxW) {
        let c = this._layoutCache.get(m);
        if (!c || c.w !== maxW || c.text !== m.text) {
            ctx.font = `500 20px ${FONT}`;
            c = { w: maxW, text: m.text, lines: m.pending ? [] : this.wrap(m.text || '', maxW) };
            this._layoutCache.set(m, c);
        }
        return c.lines;
    }

    _log(ctx, w, area) {
        const pad = 22;
        const maxW = w * 0.74;
        const lineH = 27;
        // Measure everything, newest at the bottom.
        const blocks = this.view.map((m) => {
            const lines = this._layout(ctx, m, maxW - 32);
            const h = m.pending ? 52 : 22 + lines.length * lineH + (m.meta ? 22 : 0);
            return { m, lines, h };
        });
        const total = blocks.reduce((s, b) => s + b.h + 14, 0) + 16;
        this.maxScroll = Math.max(0, total - area.h);
        if (this.scrollUp > this.maxScroll) this.scrollUp = this.maxScroll;
        let y = total <= area.h ? area.y + 16 : area.y + area.h - total + 16 + this.scrollUp;

        ctx.font = `500 20px ${FONT}`;
        for (const { m, lines, h } of blocks) {
            const isUser = m.role === 'user';
            const textW = m.pending ? 70 : Math.max(...lines.map((l) => ctx.measureText(l).width), m.meta ? 120 : 0);
            const bw = Math.min(maxW, textW + 32);
            const bx = isUser ? w - pad - bw : pad;
            if (y + h > area.y - 40 && y < area.y + area.h + 40) {
                ctx.fillStyle = m.error ? C.err : isUser ? C.user : C.bot;
                this.roundRect(bx, y, bw, h, 18);
                ctx.fill();
                if (m.pending) {
                    const phase = Math.floor(performance.now() / 300) % 3;
                    for (let i = 0; i < 3; i++) {
                        ctx.fillStyle = i === phase ? C.cyan : 'rgba(255,255,255,0.3)';
                        ctx.beginPath();
                        ctx.arc(bx + 22 + i * 14, y + 26, 5, 0, Math.PI * 2);
                        ctx.fill();
                    }
                } else {
                    ctx.fillStyle = m.error ? '#fecaca' : C.text;
                    ctx.font = `500 20px ${FONT}`;
                    lines.forEach((l, i) => ctx.fillText(l, bx + 16, y + 32 + i * lineH));
                    if (m.meta) {
                        ctx.font = `500 15px ${FONT}`;
                        ctx.fillStyle = C.faint;
                        ctx.fillText(m.meta, bx + 16, y + 26 + lines.length * lineH + 10);
                    }
                }
            }
            y += h + 14;
        }
        if (this.scrollUp > 0) {
            // "jump to newest"
            const id = 'newest';
            const hov = this.isHover(id);
            ctx.fillStyle = hov ? C.cyan : 'rgba(0,240,255,0.75)';
            ctx.beginPath();
            ctx.arc(w / 2, area.y + area.h - 30, 20, 0, Math.PI * 2);
            ctx.fill();
            this.glyph('\uf063', w / 2, area.y + area.h - 30, 16, '#061018');
            this.region(w / 2 - 22, area.y + area.h - 52, 44, 44, () => { this.scrollUp = 0; }, { id });
        }
    }

    _inputBar(ctx, w, y, bh) {
        ctx.fillStyle = C.head;
        ctx.fillRect(0, y, w, bh);
        ctx.fillStyle = C.line;
        ctx.fillRect(0, y, w, 1);

        const fx = 18;
        const fw = w - 18 - 18 - 64;
        const fy = y + 18;
        const fh = 56;
        const hov = this.isHover('field');
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        this.roundRect(fx, fy, fw, fh, 16);
        ctx.fill();
        ctx.strokeStyle = this.focused ? C.cyan : hov ? 'rgba(0,240,255,0.5)' : 'rgba(255,255,255,0.12)';
        ctx.lineWidth = this.focused ? 2 : 1.5;
        ctx.stroke();

        ctx.save();
        ctx.beginPath();
        ctx.rect(fx + 14, fy, fw - 28, fh);
        ctx.clip();
        ctx.font = `500 21px ${FONT}`;
        ctx.textBaseline = 'middle';
        const midY = fy + fh / 2 + 1;
        if (this.input) {
            // Keep the caret in view: scroll the text left when it's long.
            const before = ctx.measureText(this.input.slice(0, this.caret)).width;
            const shift = Math.max(0, before - (fw - 40));
            ctx.fillStyle = C.text;
            ctx.fillText(this.input, fx + 16 - shift, midY);
            if (this.focused && Math.floor(performance.now() / 500) % 2 === 0) {
                ctx.fillStyle = C.cyan;
                ctx.fillRect(fx + 16 - shift + before, fy + 15, 2, fh - 30);
            }
        } else {
            ctx.fillStyle = C.faint;
            ctx.fillText(this.focused ? '' : 'Click here to type a question…', fx + 16, midY);
            if (this.focused && Math.floor(performance.now() / 500) % 2 === 0) {
                ctx.fillStyle = C.cyan;
                ctx.fillRect(fx + 16, fy + 15, 2, fh - 30);
            }
        }
        ctx.restore();
        ctx.textBaseline = 'alphabetic';
        this.region(fx, fy, fw, fh, () => this._focus(), { id: 'field' });

        const sx = w - 18 - 56;
        const sh = this.isHover('send');
        const can = this.busy || this.input.trim();
        ctx.fillStyle = this.busy ? 'rgba(248,113,113,0.85)' : can ? (sh ? '#33f4ff' : C.cyan) : 'rgba(255,255,255,0.1)';
        this.roundRect(sx, fy, 56, fh, 16);
        ctx.fill();
        this.glyph(this.busy ? '\uf04d' : '\uf1d8', sx + 28, fy + fh / 2, 20, can ? '#061018' : C.faint);
        this.region(sx, fy, 56, fh, () => {
            if (this.busy) {
                if (this._controller) this._controller.abort();
            } else {
                this.send(this.input);
            }
        }, { id: 'send' });
    }

    dispose() {
        if (this._controller) this._controller.abort();
        super.dispose();
    }
}
