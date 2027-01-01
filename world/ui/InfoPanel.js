// ===================================
// WORLD — INFO PANEL
// A glass card over the room for the things you click: shelf books (skills,
// experience, projects…), trophies, the gym corner, a poster's full view and
// the "leave the room?" question at the door. Built with textContent only —
// no HTML strings from data ever reach the DOM.
// ===================================

const SAFE_URL = /^(https?:|mailto:|tel:|\.{0,2}\/|[\w-]+\.(html|pdf|vcf)\b|[\w-]+\/)/i;

function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
}

function icon(name) {
    const i = el('i', name || 'fas fa-circle-info');
    i.setAttribute('aria-hidden', 'true');
    return i;
}

export class InfoPanel {
    /**
     * @param {HTMLElement} container
     * @param {{ onOpen?: () => void, onClose?: () => void }} hooks
     */
    constructor(container, { onOpen, onClose } = {}) {
        this.container = container;
        this.onOpen = onOpen;
        this.onClose = onClose;
        this._resolve = null;
        this._returnFocus = null;

        this.root = el('div', 'world-panel');
        this.root.setAttribute('role', 'dialog');
        this.root.setAttribute('aria-modal', 'true');
        this.root.hidden = true;
        this.card = el('div', 'world-panel-card');
        this.root.appendChild(this.card);
        this.container.appendChild(this.root);

        this.root.addEventListener('pointerdown', (e) => {
            if (e.target === this.root) this.close(false);
        });
        this._onKey = (e) => {
            if (this.root.hidden) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopImmediatePropagation();
                this.close(false);
            } else if (e.key === 'Tab') {
                this._trapFocus(e);
            }
        };
        window.addEventListener('keydown', this._onKey, true);
    }

    get isOpen() {
        return !this.root.hidden;
    }

    /**
     * @param {object} o {
     *   title, subtitle, icon ('fas fa-…'), accent ('#hex'),
     *   intro: string,
     *   sections: [{ heading, items: [{ title, meta, text, tags[], link: { href, label } | links: [{ href, label }] }] }],
     *   chips: string[],         (a simple tag cloud)
     *   image: { src, alt, fallback: () => HTMLCanvasElement },
     *   quote: { text, by },     (a pull-quote under the image)
     *   actions: [{ label, icon, href, onClick, primary }]
     * }
     */
    open(o) {
        this._finishConfirm(false);
        this._render(o);
        this._show();
    }

    /** Yes / no question. Resolves true when confirmed. */
    confirm({ title, text, icon: ic = 'fas fa-door-open', okLabel = 'Yes', cancelLabel = 'Stay' }) {
        this._finishConfirm(false);
        return new Promise((resolve) => {
            this._render({
                title,
                icon: ic,
                intro: text,
                actions: [
                    { label: cancelLabel, onClick: () => this.close(false) },
                    { label: okLabel, primary: true, onClick: () => this.close(true) },
                ],
            });
            this._resolve = resolve;
            this._show();
        });
    }

    close(result = false) {
        if (this.root.hidden) return;
        this.root.classList.remove('visible');
        this.root.hidden = true;
        this.card.replaceChildren();
        this._finishConfirm(result);
        if (this.onClose) this.onClose();
        const back = this._returnFocus;
        this._returnFocus = null;
        if (back && typeof back.focus === 'function' && document.contains(back)) back.focus({ preventScroll: true });
    }

    _finishConfirm(result) {
        const r = this._resolve;
        this._resolve = null;
        if (r) r(result);
    }

    _show() {
        const wasOpen = !this.root.hidden;
        if (!wasOpen) this._returnFocus = document.activeElement;
        this.root.hidden = false;
        requestAnimationFrame(() => this.root.classList.add('visible'));
        const first = this.card.querySelector('.world-panel-actions .is-primary') || this.card.querySelector('.world-panel-close');
        if (first) first.focus({ preventScroll: true });
        if (!wasOpen && this.onOpen) this.onOpen();
    }

    _trapFocus(e) {
        const f = [...this.card.querySelectorAll('button, a[href]')].filter((n) => !n.disabled);
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }

    _render(o) {
        const card = this.card;
        card.replaceChildren();
        card.style.setProperty('--panel-accent', o.accent || '');
        if (o.image) card.classList.add('has-image');
        else card.classList.remove('has-image');

        const head = el('div', 'world-panel-head');
        const badge = el('span', 'world-panel-icon');
        badge.appendChild(icon(o.icon));
        const titles = el('div', 'world-panel-titles');
        const h = el('h2', 'world-panel-title', o.title || '');
        h.id = 'world-panel-title';
        this.root.setAttribute('aria-labelledby', h.id);
        titles.appendChild(h);
        if (o.subtitle) titles.appendChild(el('p', 'world-panel-sub', o.subtitle));
        const x = el('button', 'world-panel-close');
        x.type = 'button';
        x.setAttribute('aria-label', 'Close');
        x.appendChild(icon('fas fa-xmark'));
        x.addEventListener('click', () => this.close(false));
        head.append(badge, titles, x);
        card.appendChild(head);

        const body = el('div', 'world-panel-body');
        if (o.image) body.appendChild(this._image(o.image));
        if (o.quote && o.quote.text) {
            const q = el('blockquote', 'world-panel-quote');
            q.appendChild(el('p', null, o.quote.text));
            if (o.quote.by) q.appendChild(el('cite', null, o.quote.by));
            body.appendChild(q);
        }
        if (o.intro) {
            for (const para of String(o.intro).split(/\n{2,}/)) body.appendChild(el('p', 'world-panel-intro', para));
        }
        if (o.chips && o.chips.length) {
            const wrap = el('div', 'world-panel-chips');
            for (const c of o.chips) wrap.appendChild(el('span', 'world-panel-chip', c));
            body.appendChild(wrap);
        }
        for (const s of o.sections || []) {
            const sec = el('section', 'world-panel-section');
            if (s.heading) sec.appendChild(el('h3', null, s.heading));
            if (s.chips) {
                const wrap = el('div', 'world-panel-chips');
                for (const c of s.chips) wrap.appendChild(el('span', 'world-panel-chip', c));
                sec.appendChild(wrap);
            }
            for (const it of s.items || []) sec.appendChild(this._item(it));
            body.appendChild(sec);
        }
        card.appendChild(body);

        if (o.actions && o.actions.length) {
            const row = el('div', 'world-panel-actions');
            for (const a of o.actions) {
                const safe = a.href && SAFE_URL.test(a.href);
                const b = safe ? el('a') : el('button');
                b.className = `world-panel-btn${a.primary ? ' is-primary' : ''}`;
                if (safe) {
                    b.href = a.href;
                    if (!/^(mailto:|tel:)/i.test(a.href)) {
                        b.target = '_blank';
                        b.rel = 'noopener noreferrer';
                    }
                } else {
                    b.type = 'button';
                }
                if (a.icon) b.appendChild(icon(a.icon));
                b.appendChild(el('span', null, a.label));
                if (a.onClick) b.addEventListener('click', (e) => { if (!safe) e.preventDefault(); a.onClick(); });
                row.appendChild(b);
            }
            card.appendChild(row);
        }
    }

    _item(it) {
        const box = el('article', 'world-panel-item');
        if (it.title || it.meta) {
            const top = el('div', 'world-panel-item-top');
            top.appendChild(el('h4', null, it.title || ''));
            if (it.meta) top.appendChild(el('span', 'world-panel-meta', it.meta));
            box.appendChild(top);
        }
        if (it.text) box.appendChild(el('p', null, it.text));
        if (it.points && it.points.length) {
            const ul = el('ul');
            for (const p of it.points) ul.appendChild(el('li', null, p));
            box.appendChild(ul);
        }
        if (it.tags && it.tags.length) {
            const wrap = el('div', 'world-panel-chips is-small');
            for (const t of it.tags) wrap.appendChild(el('span', 'world-panel-chip', t));
            box.appendChild(wrap);
        }
        const links = (it.links || (it.link ? [it.link] : [])).filter((l) => l && l.href && SAFE_URL.test(l.href));
        if (links.length) {
            const row = el('div', 'world-panel-links');
            for (const l of links) {
                const a = el('a', 'world-panel-link');
                a.href = l.href;
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                a.appendChild(el('span', null, l.label || 'Open'));
                a.appendChild(icon('fas fa-arrow-up-right-from-square'));
                row.appendChild(a);
            }
            box.appendChild(row);
        }
        return box;
    }

    _image({ src, alt, fallback }) {
        const fig = el('figure', 'world-panel-figure');
        const img = new Image();
        img.alt = alt || '';
        img.decoding = 'async';
        img.addEventListener('error', () => {
            if (!fallback) { fig.remove(); return; }
            const c = fallback();
            c.className = 'world-panel-canvas';
            c.setAttribute('role', 'img');
            c.setAttribute('aria-label', alt || '');
            img.replaceWith(c);
        }, { once: true });
        img.src = src;
        fig.appendChild(img);
        return fig;
    }

    dispose() {
        window.removeEventListener('keydown', this._onKey, true);
        this.root.remove();
    }
}
