// ===================================
// WORLD — PROJECTS APP (landscape monitor)
// Two tabs on the 16:9 desk screen. Projects: browse them one at a time, with
// a picture gallery, the description and tags, and buttons for the live demo /
// source; arrows at the sides (or the dots) switch projects and the thumbnails
// switch pictures. News: the latest and big stories from the News page; a
// click opens the story there. Data: data/chatbot/projects.json via
// portfolioData.js, headlines via newsFeed.js.
// ===================================

import { CanvasScreen, FONT, DISPLAY, loadImage, openLink } from './CanvasScreen.js';
import { loadPortfolio } from './portfolioData.js';
import { loadNews, ago } from './newsFeed.js';

const C = {
    bg0: '#0c0f1a', bg1: '#101a24', text: '#eef1ff', dim: '#a3a8c6', faint: '#646a88',
    cyan: '#00f0ff', green: '#34d399', chip: 'rgba(52,211,153,0.14)', card: 'rgba(255,255,255,0.05)',
    red: '#f87171', amber: '#fbbf24',
};

const NEWS_PAGE = 'tools/news.html';
const NEWS_LISTS = [['latest', 'Latest'], ['big', 'Big stories']];

export class ProjectsApp extends CanvasScreen {
    constructor(aspect) {
        const h = 720;
        const w = Math.round(h * aspect);
        super(w, h, Math.min(1.5, 4096 / w));
        this.tab = 'projects';   // projects | news
        this.projects = [];
        this.index = 0;
        this.pic = 0;
        this.images = new Map(); // src -> HTMLImageElement | null
        this.news = { data: null, loading: false, error: '', kind: '', list: 'latest', top: 0, rows: 5 };
        loadPortfolio().then((d) => {
            this.projects = d.projects;
            this._prefetch();
            this.invalidate();
        });
    }

    setTab(tab) {
        if (tab !== 'projects' && tab !== 'news') return;
        if (tab === this.tab) return;
        this.tab = tab;
        if (tab === 'news') this._loadNews(false);
        this.invalidate();
    }

    _loadNews(force) {
        const n = this.news;
        if (n.loading) return;
        n.loading = true;
        n.error = '';
        this.invalidate();
        loadNews({ force })
            .then((data) => {
                n.data = data;
                n.top = 0;
            })
            .catch((err) => {
                n.error = err.message || 'The news could not be loaded.';
                n.kind = err.kind || 'server';
            })
            .then(() => {
                n.loading = false;
                this.invalidate();
            });
    }

    _newsList() {
        return (this.news.data && this.news.data[this.news.list]) || [];
    }

    _scrollNews(step) {
        const n = this.news;
        const top = Math.max(0, Math.min(this._newsList().length - n.rows, n.top + step));
        if (top === n.top) return;
        n.top = top;
        this.invalidate();
    }

    _pickList(id) {
        if (this.news.list === id) return;
        this.news.list = id;
        this.news.top = 0;
        this.invalidate();
    }

    _prefetch() {
        const p = this.projects[this.index];
        if (!p) return;
        for (const src of p.images) {
            if (this.images.has(src)) continue;
            this.images.set(src, undefined);
            loadImage(src).then((img) => {
                this.images.set(src, img);
                this.invalidate();
            });
        }
    }

    show(i) {
        const n = this.projects.length;
        if (!n) return;
        this.index = ((i % n) + n) % n;
        this.pic = 0;
        this._prefetch();
        this.invalidate();
    }

    wheel(dy) {
        if (Math.abs(dy) < 4) return false;
        const now = performance.now();
        if (this.tab === 'news') {
            if (now - (this._lastWheel || 0) < 140) return true;
            this._lastWheel = now;
            this._scrollNews(dy > 0 ? 1 : -1);
            return true;
        }
        // One project per notch; ignore the long tail of a fast scroll.
        if (now - (this._lastWheel || 0) < 350) return true;
        this._lastWheel = now;
        this.show(this.index + (dy > 0 ? 1 : -1));
        return true;
    }

    render(ctx, w, h) {
        const bg = ctx.createLinearGradient(0, 0, w, h);
        bg.addColorStop(0, C.bg0);
        bg.addColorStop(1, C.bg1);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        // header
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(0, 0, w, 58);
        this._tabs(ctx);
        if (this.tab === 'news') {
            this._newsRender(ctx, w, h);
            return;
        }
        const p = this.projects[this.index];
        if (p) {
            ctx.font = `600 19px ${FONT}`;
            ctx.fillStyle = C.dim;
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'right';
            ctx.fillText(`${this.index + 1} / ${this.projects.length}`, w - 30, 30);
            ctx.textAlign = 'left';
        }
        ctx.textBaseline = 'alphabetic';

        if (!p) {
            ctx.font = `500 24px ${FONT}`;
            ctx.fillStyle = C.dim;
            ctx.fillText('Loading projects…', 60, 140);
            return;
        }

        const pad = 70; // room for the side arrows
        const top = 84;
        const imgW = Math.round((w - pad * 2) * 0.54);
        const imgH = Math.round(Math.min(h - top - 150, imgW * 0.62));
        this._gallery(ctx, p, pad, top, imgW, imgH);

        const tx = pad + imgW + 40;
        const tw = w - pad - tx;
        let y = top + 6;
        ctx.font = `700 34px ${FONT}`;
        ctx.fillStyle = C.text;
        for (const line of this.wrap(p.title, tw, 2)) {
            ctx.fillText(line, tx, y + 32);
            y += 40;
        }
        ctx.font = `600 20px ${FONT}`;
        ctx.fillStyle = C.cyan;
        ctx.fillText(this.fit(p.kind || '', tw), tx, y + 22);
        y += 40;
        ctx.font = `400 21px ${FONT}`;
        ctx.fillStyle = C.dim;
        const desc = this.wrap(p.description || '', tw, 7);
        desc.forEach((l, i) => ctx.fillText(l, tx, y + 20 + i * 29));
        y += desc.length * 29 + 18;

        // tags
        ctx.font = `600 17px ${FONT}`;
        let cx = tx;
        for (const t of (p.tags || []).slice(0, 8)) {
            const cw = ctx.measureText(t).width + 22;
            if (cx + cw > tx + tw) { cx = tx; y += 38; }
            ctx.fillStyle = C.chip;
            this.roundRect(cx, y, cw, 30, 15);
            ctx.fill();
            ctx.fillStyle = C.green;
            ctx.textBaseline = 'middle';
            ctx.fillText(t, cx + 11, y + 16);
            ctx.textBaseline = 'alphabetic';
            cx += cw + 8;
        }
        y += 52;

        // actions
        let bx = tx;
        const btn = (label, glyph, onClick, primary, brand = false) => {
            ctx.font = `700 19px ${FONT}`;
            const bw = ctx.measureText(label).width + 60;
            if (bx + bw > tx + tw && bx > tx) { bx = tx; y += 56; }
            const id = `act-${label}`;
            const hov = this.isHover(id);
            ctx.fillStyle = primary ? (hov ? '#33f4ff' : C.cyan) : (hov ? 'rgba(0,240,255,0.14)' : 'rgba(255,255,255,0.07)');
            this.roundRect(bx, y, bw, 46, 12);
            ctx.fill();
            const fg = primary ? '#061018' : C.text;
            this.glyph(glyph, bx + 24, y + 23, 17, fg, { brand });
            ctx.fillStyle = fg;
            ctx.textBaseline = 'middle';
            ctx.fillText(label, bx + 44, y + 24);
            ctx.textBaseline = 'alphabetic';
            this.region(bx, y, bw, 46, onClick, { id });
            bx += bw + 12;
        };
        if (p.liveUrl) btn('Live demo', '\uf35d', () => openLink(p.liveUrl), true);
        if (p.sourceUrl) btn('Source code', '\uf09b', () => openLink(p.sourceUrl), !p.liveUrl, true);
        btn('All projects', '\uf0ca', () => openLink('index.html#projects'), !p.liveUrl && !p.sourceUrl);

        this._arrows(ctx, w, h);
        this._dots(ctx, w, h);
    }

    /** Projects / News switch in the header. */
    _tabs(ctx) {
        const tabs = [['projects', 'Projects', '\uf542'], ['news', 'News', '\uf1ea']];
        let x = 22;
        for (const [id, label, icon] of tabs) {
            ctx.font = `700 19px ${DISPLAY}`;
            const bw = Math.ceil(ctx.measureText(label).width) + 66;
            const on = this.tab === id;
            const key = `tab-${id}`;
            const hov = this.isHover(key);
            this.roundRect(x, 10, bw, 38, 19);
            ctx.fillStyle = on ? 'rgba(0,240,255,0.16)' : hov ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.04)';
            ctx.fill();
            if (on) {
                ctx.lineWidth = 1.5;
                ctx.strokeStyle = C.cyan;
                ctx.stroke();
            }
            this.glyph(icon, x + 25, 29, 17, on ? C.cyan : C.dim);
            ctx.font = `700 19px ${DISPLAY}`;
            ctx.fillStyle = on ? C.text : C.dim;
            ctx.textBaseline = 'middle';
            ctx.fillText(label, x + 46, 30);
            ctx.textBaseline = 'alphabetic';
            this.region(x, 10, bw, 38, () => this.setTab(id), { id: key });
            x += bw + 10;
        }
    }

    _pillWidth(ctx, label) {
        ctx.font = `700 18px ${FONT}`;
        return Math.ceil(ctx.measureText(label).width) + 36;
    }

    _pill(ctx, x, y, label, key, onClick, on = false) {
        const bw = this._pillWidth(ctx, label);
        const hov = this.isHover(key);
        this.roundRect(x, y, bw, 36, 18);
        ctx.fillStyle = on ? 'rgba(0,240,255,0.16)' : hov ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.05)';
        ctx.fill();
        if (on) {
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = C.cyan;
            ctx.stroke();
        }
        ctx.font = `700 18px ${FONT}`;
        ctx.fillStyle = on ? C.cyan : hov ? C.text : C.dim;
        ctx.textBaseline = 'middle';
        ctx.fillText(label, x + 18, y + 19);
        ctx.textBaseline = 'alphabetic';
        this.region(x, y, bw, 36, onClick, { id: key });
        return bw;
    }

    _newsMessage(ctx, w, h, title, sub, retry) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 28px ${FONT}`;
        ctx.fillStyle = C.text;
        ctx.fillText(this.fit(title, w - 160), w / 2, h / 2 - 50);
        if (sub) {
            ctx.font = `400 20px ${FONT}`;
            ctx.fillStyle = C.dim;
            ctx.fillText(this.fit(sub, w - 160), w / 2, h / 2 - 8);
        }
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        const open = 'Open the News page ↗';
        const again = 'Try again';
        const total = this._pillWidth(ctx, open) + (retry ? this._pillWidth(ctx, again) + 12 : 0);
        let x = w / 2 - total / 2;
        if (retry) x += this._pill(ctx, x, h / 2 + 30, again, 'news-retry', () => this._loadNews(true), true) + 12;
        this._pill(ctx, x, h / 2 + 30, open, 'news-open-msg', () => openLink(NEWS_PAGE));
    }

    /** The News tab: headlines from the News page, newest first, a click opens the story there. */
    _newsRender(ctx, w, h) {
        const n = this.news;
        const list = this._newsList();

        // refresh + status, top right
        const rx = w - 46;
        const refreshHover = this.isHover('news-refresh');
        ctx.fillStyle = refreshHover ? 'rgba(0,240,255,0.18)' : 'rgba(255,255,255,0.06)';
        ctx.beginPath();
        ctx.arc(rx, 29, 18, 0, Math.PI * 2);
        ctx.fill();
        this.glyph('\uf021', rx, 29, 16, refreshHover ? C.cyan : C.dim);
        this.region(rx - 20, 9, 40, 40, () => this._loadNews(true), { id: 'news-refresh' });
        const stamp = n.loading ? 'Loading…' : n.error && n.data ? 'Could not refresh' : n.data && n.data.generatedAt ? `Updated ${ago(n.data.generatedAt)}` : '';
        ctx.font = `500 17px ${FONT}`;
        ctx.fillStyle = n.error && n.data ? C.amber : C.faint;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(stamp, rx - 30, 30);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';

        // Latest / Big stories, and the link to the full page
        let cx = 70;
        for (const [id, label] of NEWS_LISTS) {
            const count = n.data ? n.data[id].length : 0;
            cx += this._pill(ctx, cx, 74, count ? `${label} · ${count}` : label, `news-list-${id}`, () => this._pickList(id), n.list === id) + 10;
        }
        const open = 'Open the News page ↗';
        this._pill(ctx, w - 70 - this._pillWidth(ctx, open), 74, open, 'news-open', () => openLink(NEWS_PAGE));

        const top = 128;
        const pitch = 100;
        const cardH = 92;
        n.rows = Math.max(1, Math.floor((h - top - 52) / pitch));
        if (!list.length) {
            if (n.loading && !n.data) this._newsMessage(ctx, w, h, 'Loading the latest headlines…', '', false);
            else if (n.error && !n.data) this._newsMessage(ctx, w, h, n.error, n.kind === 'local' ? '' : 'Check your connection and try again.', n.kind !== 'local');
            else this._newsMessage(ctx, w, h, 'No stories to show yet', 'The lists fill up as outlets publish. Check back in a few minutes.', true);
            return;
        }
        n.top = Math.max(0, Math.min(n.top, list.length - n.rows));

        const x = 70;
        const rw = w - 140;
        for (let i = 0; i < n.rows; i++) {
            const s = list[n.top + i];
            if (!s) break;
            const y = top + i * pitch;
            const key = `story-${i}`;
            const hov = this.isHover(key);
            this.roundRect(x, y, rw, cardH, 14);
            ctx.fillStyle = hov ? 'rgba(0,240,255,0.1)' : C.card;
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = hov ? 'rgba(0,240,255,0.5)' : 'rgba(255,255,255,0.08)';
            ctx.stroke();

            ctx.textBaseline = 'middle';
            if (s.flag) {
                const label = s.flag === 'false' ? 'Rated false' : 'Unverified claim';
                const col = s.flag === 'false' ? C.red : C.amber;
                ctx.font = `700 15px ${FONT}`;
                const bw = Math.ceil(ctx.measureText(label).width) + 24;
                const bx = x + rw - bw - 18;
                this.roundRect(bx, y + 11, bw, 26, 13);
                ctx.fillStyle = 'rgba(0,0,0,0.35)';
                ctx.fill();
                ctx.strokeStyle = col;
                ctx.stroke();
                ctx.fillStyle = col;
                ctx.fillText(label, bx + 12, y + 25);
            }
            const category = s.category.toUpperCase();
            ctx.font = `700 15px ${FONT}`;
            ctx.fillStyle = C.cyan;
            ctx.fillText(category, x + 20, y + 23);
            const catW = ctx.measureText(category).width;
            const meta = [s.outlets ? `${s.outlets} outlet${s.outlets === 1 ? '' : 's'}` : '', ago(s.publishedAt)].filter(Boolean).join('  ·  ');
            if (meta) {
                ctx.font = `500 15px ${FONT}`;
                ctx.fillStyle = C.faint;
                ctx.fillText(`  ·  ${meta}`, x + 20 + catW, y + 23);
            }
            ctx.font = `600 21px ${FONT}`;
            ctx.fillStyle = C.text;
            this.wrap(s.headline, rw - 40, 2).forEach((line, j) => ctx.fillText(line, x + 20, y + 49 + j * 26));
            ctx.textBaseline = 'alphabetic';
            this.region(x, y, rw, cardH, () => openLink(`${NEWS_PAGE}#story=${encodeURIComponent(s.id)}`), { id: key });
        }

        // scroll arrows and the position
        if (list.length > n.rows) {
            const arrow = (dir, id, y, enabled) => {
                const hov = enabled && this.isHover(id);
                ctx.fillStyle = hov ? 'rgba(0,240,255,0.18)' : 'rgba(255,255,255,0.06)';
                ctx.beginPath();
                ctx.arc(w - 34, y, 26, 0, Math.PI * 2);
                ctx.fill();
                this.glyph(dir < 0 ? '\uf077' : '\uf078', w - 34, y, 20, !enabled ? C.faint : hov ? C.cyan : C.dim);
                if (enabled) this.region(w - 66, y - 32, 64, 64, () => this._scrollNews(dir * n.rows), { id });
            };
            arrow(-1, 'news-up', h / 2 - 44, n.top > 0);
            arrow(1, 'news-down', h / 2 + 44, n.top + n.rows < list.length);
        }
        ctx.font = `500 16px ${FONT}`;
        ctx.fillStyle = C.faint;
        ctx.textBaseline = 'middle';
        ctx.fillText('Click a story to read it on the News page · scroll for more', 70, h - 26);
        ctx.textAlign = 'right';
        ctx.fillText(`${n.top + 1}–${Math.min(n.top + n.rows, list.length)} of ${list.length}`, w - 70, h - 26);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
    }

    _gallery(ctx, p, x, y, w, h) {
        const list = p.images.filter((s) => this.images.get(s) !== null);
        if (this.pic >= list.length) this.pic = 0;
        const src = list[this.pic];
        const img = src && this.images.get(src);
        ctx.save();
        this.roundRect(x, y, w, h, 18);
        ctx.clip();
        ctx.fillStyle = C.card;
        ctx.fillRect(x, y, w, h);
        if (img) {
            // contain (screenshots/illustrations shouldn't be cropped)
            const s = Math.min(w / img.width, h / img.height);
            const dw = img.width * s;
            const dh = img.height * s;
            ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
        } else {
            this.glyph('\uf03e', x + w / 2, y + h / 2, 48, C.faint);
        }
        ctx.restore();
        ctx.strokeStyle = 'rgba(255,255,255,0.1)';
        ctx.lineWidth = 1.5;
        this.roundRect(x, y, w, h, 18);
        ctx.stroke();
        if (list.length > 1) this.region(x, y, w, h, () => { this.pic = (this.pic + 1) % list.length; }, { id: 'pic' });

        // thumbnails
        const th = 64;
        const tw = Math.round(th * 1.5);
        let tx = x;
        const ty = y + h + 16;
        list.slice(0, 5).forEach((s, i) => {
            const im = this.images.get(s);
            const id = `thumb-${i}`;
            ctx.save();
            this.roundRect(tx, ty, tw, th, 10);
            ctx.clip();
            ctx.fillStyle = C.card;
            ctx.fillRect(tx, ty, tw, th);
            if (im) this.cover(im, tx, ty, tw, th);
            if (i !== this.pic) {
                ctx.fillStyle = this.isHover(id) ? 'rgba(0,0,0,0.15)' : 'rgba(0,0,0,0.45)';
                ctx.fillRect(tx, ty, tw, th);
            }
            ctx.restore();
            if (i === this.pic) {
                ctx.strokeStyle = C.cyan;
                ctx.lineWidth = 3;
                this.roundRect(tx, ty, tw, th, 10);
                ctx.stroke();
            }
            this.region(tx, ty, tw, th, () => { this.pic = i; }, { id });
            tx += tw + 10;
        });
    }

    _arrows(ctx, w, h) {
        const arrow = (x, dir, id) => {
            const hov = this.isHover(id);
            ctx.fillStyle = hov ? 'rgba(0,240,255,0.18)' : 'rgba(255,255,255,0.06)';
            ctx.beginPath();
            ctx.arc(x, h / 2, 26, 0, Math.PI * 2);
            ctx.fill();
            this.glyph(dir < 0 ? '\uf053' : '\uf054', x, h / 2, 20, hov ? C.cyan : C.dim);
            this.region(x - 32, h / 2 - 60, 64, 120, () => this.show(this.index + dir), { id });
        };
        arrow(34, -1, 'prev');
        arrow(w - 34, 1, 'next');
    }

    _dots(ctx, w, h) {
        const n = this.projects.length;
        const gap = 26;
        const x0 = w / 2 - ((n - 1) * gap) / 2;
        for (let i = 0; i < n; i++) {
            const x = x0 + i * gap;
            const id = `dot-${i}`;
            ctx.fillStyle = i === this.index ? C.cyan : this.isHover(id) ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.25)';
            ctx.beginPath();
            ctx.arc(x, h - 26, i === this.index ? 7 : 5, 0, Math.PI * 2);
            ctx.fill();
            this.region(x - 12, h - 40, 24, 28, () => this.show(i), { id });
        }
    }
}
