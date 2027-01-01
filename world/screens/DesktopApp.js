// ===================================
// WORLD — DESKTOP APP (curved monitor)
// A small "HiteshOS" running on the big curved screen: a sidebar of apps and a
// scrollable page — Home (id card), About, Skills, Experience, Education,
// Awards, Contact and Apps (links into the rest of the site). Everything is
// drawn on a canvas; clicks arrive as texture uv from the room's raycast.
// ===================================

import { CanvasScreen, FONT, MONO, DISPLAY, loadImage, openLink } from './CanvasScreen.js';
import { loadPortfolio, groupSkills } from './portfolioData.js';
import { PROFILE } from '../config/profile.js';

const C = {
    bg0: '#0a0b14', bg1: '#141127', side: 'rgba(255,255,255,0.035)', line: 'rgba(255,255,255,0.08)',
    text: '#eef1ff', dim: '#a9adc8', faint: '#6c7090', cyan: '#00f0ff', violet: '#a78bfa',
    card: 'rgba(255,255,255,0.045)', cardHover: 'rgba(0,240,255,0.12)', chip: 'rgba(167,139,250,0.16)',
};

const STATUS_DOT = { current: '#34d399', occasional: '#60a5fa', exploring: '#fbbf24', past: '#8b8fa8' };

// Sidebar entries: [id, label, Font Awesome glyph]
const PAGES = [
    ['home', 'Home', '\uf015'],
    ['about', 'About', '\uf007'],
    ['skills', 'Skills', '\uf7d9'],
    ['experience', 'Experience', '\uf0b1'],
    ['education', 'Education', '\uf19d'],
    ['awards', 'Awards', '\uf091'],
    ['contact', 'Contact', '\uf0e0'],
    ['apps', 'Apps', '\uf009'],
];

const APPS = [
    { label: 'AI tools & utilities', sub: 'Converters, OCR, AI helpers…', glyph: '\uf0d0', href: 'tools/index.html' },
    { label: 'Games', sub: 'Snake, Breakout, Minesweeper…', glyph: '\uf11b', href: 'tools/games.html' },
    { label: 'Chat with my AI', sub: 'Full-page assistant', glyph: '\uf086', href: 'tools/portfolio-chat.html' },
    { label: 'News', sub: 'India & world, all sides', glyph: '\uf1ea', href: 'tools/news.html' },
    { label: 'Main site', sub: 'Formal & Creative views', glyph: '\uf015', href: 'index.html' },
];

export class DesktopApp extends CanvasScreen {
    /**
     * @param {number} aspect  the glass's width / height
     * @param {{ onZoom?: () => void, isZoomed?: () => boolean, onPower?: () => void }} hooks
     */
    constructor(aspect, hooks = {}) {
        const h = 600;
        const w = Math.round(h * aspect);
        super(w, h, Math.min(2, 4096 / w));
        this.hooks = hooks;
        this.page = 'home';
        this.scroll = 0;
        this.maxScroll = 0;
        this.data = null;
        this.avatar = null;
        this._minute = -1;

        loadPortfolio().then((d) => { this.data = d; this.invalidate(); });
        loadImage(PROFILE.avatar).then((img) => { this.avatar = img; this.invalidate(); });
    }

    tick() {
        const m = new Date().getMinutes();
        if (m !== this._minute) {
            this._minute = m;
            this.invalidate();
        }
    }

    go(page) {
        if (this.page === page) return;
        this.page = page;
        this.scroll = 0;
        this.invalidate();
    }

    wheel(dy, uv) {
        const p = uv ? this.toCanvas(uv) : null;
        if (!this.maxScroll || (p && p.x < this._contentX)) return false;
        this.scroll = Math.max(0, Math.min(this.maxScroll, this.scroll + dy * 0.6));
        this.invalidate();
        return true;
    }

    drag(dy) {
        if (!this.maxScroll) return false;
        this.scroll = Math.max(0, Math.min(this.maxScroll, this.scroll - dy));
        this.invalidate();
        return true;
    }

    // ---- frame ----
    render(ctx, w, h) {
        const bg = ctx.createLinearGradient(0, 0, w, h);
        bg.addColorStop(0, C.bg0);
        bg.addColorStop(1, C.bg1);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        // soft glow blobs (wallpaper)
        const glow = (x, y, r, col) => {
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, col);
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = g;
            ctx.fillRect(x - r, y - r, r * 2, r * 2);
        };
        glow(w * 0.82, h * 0.2, h * 0.7, 'rgba(82,0,255,0.16)');
        glow(w * 0.3, h * 1.05, h * 0.6, 'rgba(0,240,255,0.08)');

        this._topBar(ctx, w);
        this._sidebar(ctx, h);

        const x = this._contentX = 236;
        const area = { x, y: 44, w: w - x, h: h - 44 };
        ctx.save();
        ctx.beginPath();
        ctx.rect(area.x, area.y, area.w, area.h);
        ctx.clip();
        const pad = 34;
        const colW = Math.min(area.w - pad * 2, 1180);
        const left = area.x + pad + Math.max(0, (area.w - pad * 2 - colW) / 2);
        const top = area.y + 26 - this.scroll;
        const end = this[`_page_${this.page}`](ctx, left, top, colW, area);
        ctx.restore();

        const contentH = end + this.scroll - area.y + 24;
        this.maxScroll = Math.max(0, contentH - area.h);
        if (this.scroll > this.maxScroll) this.scroll = this.maxScroll;
        if (this.maxScroll > 0) {
            const trackH = area.h - 16;
            const barH = Math.max(40, trackH * (area.h / contentH));
            const barY = area.y + 8 + (trackH - barH) * (this.scroll / this.maxScroll);
            ctx.fillStyle = 'rgba(255,255,255,0.18)';
            this.roundRect(w - 10, barY, 5, barH, 3);
            ctx.fill();
        }
    }

    _topBar(ctx, w) {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(0, 0, w, 44);
        ctx.fillStyle = C.line;
        ctx.fillRect(0, 43, w, 1);

        ctx.font = `700 17px ${DISPLAY}`;
        ctx.fillStyle = C.cyan;
        ctx.textBaseline = 'middle';
        ctx.fillText('HiteshOS', 20, 23);
        ctx.font = `500 18px ${FONT}`;
        ctx.fillStyle = C.dim;
        const label = (PAGES.find((p) => p[0] === this.page) || PAGES[0])[1];
        ctx.fillText(`·  ${label}`, 128, 23);

        const now = new Date();
        const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const date = now.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
        ctx.textAlign = 'right';
        ctx.font = `500 18px ${MONO}`;
        ctx.fillStyle = C.text;
        ctx.fillText(`${date}  ${time}`, w - 118, 23);

        // shut the computer down (all desk screens + the tower's fan LEDs)
        const px = w - 102;
        const phov = this.isHover('power');
        ctx.fillStyle = phov ? 'rgba(248,113,113,0.18)' : 'rgba(255,255,255,0.06)';
        this.roundRect(px, 7, 40, 30, 8);
        ctx.fill();
        this.glyph('\uf011', px + 20, 22, 16, phov ? '#f87171' : C.dim);
        this.region(px, 7, 40, 30, () => this.hooks.onPower && this.hooks.onPower(), { id: 'power' });

        // zoom in / out of the screen
        const zoomed = this.hooks.isZoomed && this.hooks.isZoomed();
        const bx = w - 54;
        const hov = this.isHover('zoom');
        ctx.fillStyle = hov ? C.cardHover : 'rgba(255,255,255,0.06)';
        this.roundRect(bx, 7, 40, 30, 8);
        ctx.fill();
        this.glyph(zoomed ? '\uf066' : '\uf065', bx + 20, 22, 16, hov ? C.cyan : C.dim);
        this.region(bx, 7, 40, 30, () => this.hooks.onZoom && this.hooks.onZoom(), { id: 'zoom' });
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
    }

    _sidebar(ctx, h) {
        ctx.fillStyle = C.side;
        ctx.fillRect(0, 44, 220, h - 44);
        ctx.fillStyle = C.line;
        ctx.fillRect(220, 44, 1, h - 44);
        const rowH = Math.min(58, (h - 44 - 24) / PAGES.length);
        PAGES.forEach(([id, label, glyph], i) => {
            const y = 56 + i * rowH;
            const active = this.page === id;
            const hov = this.isHover(`nav-${id}`);
            if (active || hov) {
                ctx.fillStyle = active ? 'rgba(0,240,255,0.14)' : 'rgba(255,255,255,0.06)';
                this.roundRect(12, y, 196, rowH - 8, 10);
                ctx.fill();
            }
            if (active) {
                ctx.fillStyle = C.cyan;
                this.roundRect(12, y + 10, 4, rowH - 28, 2);
                ctx.fill();
            }
            this.glyph(glyph, 46, y + (rowH - 8) / 2, 19, active ? C.cyan : C.dim);
            ctx.font = `${active ? 700 : 600} 21px ${FONT}`;
            ctx.fillStyle = active ? C.text : C.dim;
            ctx.textBaseline = 'middle';
            ctx.fillText(label, 74, y + (rowH - 8) / 2 + 1);
            ctx.textBaseline = 'alphabetic';
            this.region(12, y, 196, rowH - 8, () => this.go(id), { id: `nav-${id}` });
        });
    }

    // ---- building blocks (all return the next free y) ----
    _heading(ctx, x, y, text, sub) {
        ctx.font = `700 30px ${DISPLAY}`;
        ctx.fillStyle = C.text;
        ctx.fillText(text, x, y + 30);
        let ny = y + 44;
        if (sub) {
            ctx.font = `500 20px ${FONT}`;
            ctx.fillStyle = C.dim;
            ny += 4;
            ctx.fillText(sub, x, ny + 14);
            ny += 26;
        }
        return ny + 12;
    }

    _para(ctx, x, y, w, text, { size = 21, color = C.text, weight = 400, lineH = 1.38, maxLines } = {}) {
        ctx.font = `${weight} ${size}px ${FONT}`;
        ctx.fillStyle = color;
        const lines = this.wrap(text, w, maxLines);
        lines.forEach((l, i) => ctx.fillText(l, x, y + size + i * size * lineH));
        return y + lines.length * size * lineH + 6;
    }

    _chips(ctx, x, y, w, list, { size = 18, dot = null } = {}) {
        ctx.font = `600 ${size}px ${FONT}`;
        const hgt = size + 14;
        let cx = x;
        let cy = y;
        for (const item of list) {
            const label = typeof item === 'string' ? item : item.label;
            const d = dot && typeof item !== 'string' ? item.dot : null;
            const tw = ctx.measureText(label).width + 24 + (d ? 16 : 0);
            if (cx + tw > x + w && cx > x) {
                cx = x;
                cy += hgt + 8;
            }
            ctx.fillStyle = C.chip;
            this.roundRect(cx, cy, tw, hgt, hgt / 2);
            ctx.fill();
            let tx = cx + 12;
            if (d) {
                ctx.fillStyle = d;
                ctx.beginPath();
                ctx.arc(tx + 5, cy + hgt / 2, 5, 0, Math.PI * 2);
                ctx.fill();
                tx += 16;
            }
            ctx.fillStyle = C.text;
            ctx.textBaseline = 'middle';
            ctx.fillText(label, tx, cy + hgt / 2 + 1);
            ctx.textBaseline = 'alphabetic';
            cx += tw + 8;
        }
        return list.length ? cy + hgt + 12 : y;
    }

    _button(ctx, x, y, label, glyph, onClick, area, { brand = false, primary = false, id } = {}) {
        ctx.font = `700 19px ${FONT}`;
        const w = ctx.measureText(label).width + (glyph ? 62 : 36);
        const h = 44;
        const key = id || `btn-${label}`;
        const hov = this.isHover(key);
        ctx.fillStyle = primary ? (hov ? '#33f4ff' : C.cyan) : (hov ? C.cardHover : 'rgba(255,255,255,0.07)');
        this.roundRect(x, y, w, h, 12);
        ctx.fill();
        if (!primary) {
            ctx.strokeStyle = hov ? C.cyan : 'rgba(255,255,255,0.14)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
        }
        const fg = primary ? '#061018' : C.text;
        if (glyph) this.glyph(glyph, x + 26, y + h / 2, 18, fg, { brand });
        ctx.fillStyle = fg;
        ctx.textBaseline = 'middle';
        ctx.fillText(label, x + (glyph ? 46 : 18), y + h / 2 + 1);
        ctx.textBaseline = 'alphabetic';
        this.region(x, y, w, h, onClick, { id: key, clip: area });
        return w;
    }

    _buttons(ctx, x, y, w, list, area) {
        let cx = x;
        let cy = y;
        for (const b of list) {
            ctx.font = `700 19px ${FONT}`;
            const bw = ctx.measureText(b.label).width + (b.glyph ? 62 : 36);
            if (cx + bw > x + w && cx > x) { cx = x; cy += 54; }
            this._button(ctx, cx, cy, b.label, b.glyph, b.onClick, area, b);
            cx += bw + 12;
        }
        return cy + 58;
    }

    _card(ctx, x, y, w, draw) {
        // Card bodies only draw (no click regions), so an invisible pass measures them.
        ctx.save();
        ctx.globalAlpha = 0;
        const h = draw(x + 22, y + 18, w - 44) - y + 8;
        ctx.restore();
        ctx.fillStyle = C.card;
        this.roundRect(x, y, w, h, 16);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        ctx.stroke();
        draw(x + 22, y + 18, w - 44);
        return y + h + 16;
    }

    _loading(ctx, x, y) {
        ctx.font = `500 21px ${FONT}`;
        ctx.fillStyle = C.dim;
        ctx.fillText(this.data ? 'Nothing to show here yet.' : 'Loading…', x, y + 24);
        return y + 40;
    }

    // ---- pages ----
    _page_home(ctx, x, y, w, area) {
        const r = 92;
        const cx = x + r + 6;
        const cy = y + r + 10;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.clip();
        if (this.avatar) {
            this.cover(this.avatar, cx - r, cy - r, r * 2, r * 2);
        } else {
            ctx.fillStyle = '#5200ff';
            ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
            ctx.fillStyle = '#fff';
            ctx.font = `700 64px ${DISPLAY}`;
            ctx.textAlign = 'center';
            ctx.fillText('HJ', cx, cy + 22);
            ctx.textAlign = 'left';
        }
        ctx.restore();
        ctx.strokeStyle = C.cyan;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
        ctx.stroke();

        const tx = x + r * 2 + 48;
        const tw = w - (tx - x);
        ctx.font = `700 46px ${DISPLAY}`;
        ctx.fillStyle = C.text;
        ctx.fillText(PROFILE.name, tx, y + 60);
        const role = this.data && this.data.profile && this.data.profile.currentRole;
        ctx.font = `600 25px ${FONT}`;
        ctx.fillStyle = C.cyan;
        ctx.fillText(this.fit(role ? `${role.title} · ${role.organization}` : PROFILE.role, tw), tx, y + 98);
        ctx.font = `500 21px ${FONT}`;
        ctx.fillStyle = C.dim;
        ctx.fillText(this.fit(PROFILE.tagline, tw), tx, y + 130);

        ctx.font = `400 20px ${MONO}`;
        ctx.fillStyle = '#cfe9ff';
        [`email     ${PROFILE.email}`, `phone     ${PROFILE.phone}`, `location  ${PROFILE.location}`]
            .forEach((t, i) => ctx.fillText(this.fit(t, tw), tx, y + 172 + i * 30));

        let ny = Math.max(cy + r + 30, y + 250);
        const links = (this.data && this.data.profile && this.data.profile.publicLinks) || {};
        ny = this._buttons(ctx, x, ny, w, [
            { label: 'Email me', glyph: '\uf0e0', primary: true, onClick: () => openLink(`mailto:${PROFILE.email}`) },
            { label: 'GitHub', glyph: '\uf09b', brand: true, onClick: () => openLink(links.github || PROFILE.github) },
            { label: 'LinkedIn', glyph: '\uf08c', brand: true, onClick: () => openLink(links.linkedin || PROFILE.linkedin) },
            links.resume ? { label: 'Résumé', glyph: '\uf56d', onClick: () => openLink(links.resume) } : null,
            { label: 'Save contact', glyph: '\uf2bb', onClick: () => openLink('contact.vcf') },
        ].filter(Boolean), area);

        ny += 6;
        ctx.font = `500 19px ${FONT}`;
        ctx.fillStyle = C.faint;
        ctx.fillText('Tip: the screens on the right work too — chat with my AI assistant, or browse my projects.', x, ny + 18);
        return ny + 34;
    }

    _page_about(ctx, x, y, w, area) {
        let ny = this._heading(ctx, x, y, 'About me');
        const p = this.data && this.data.profile;
        if (!p) return this._loading(ctx, x, ny);
        ny = this._para(ctx, x, ny, Math.min(w, 1000), p.summary || '');
        if (p.currentRole) {
            ny = this._para(ctx, x, ny + 6, w, `Now: ${p.currentRole.title} at ${p.currentRole.organization}, ${p.currentRole.location || ''}`.replace(/, $/, ''), { color: C.cyan, weight: 600 });
        }
        if (p.focusAreas && p.focusAreas.length) {
            ctx.font = `700 20px ${FONT}`;
            ctx.fillStyle = C.dim;
            ctx.fillText('FOCUS AREAS', x, ny + 26);
            ny = this._chips(ctx, x, ny + 40, w, p.focusAreas);
        }
        return this._buttons(ctx, x, ny + 8, w, [
            { label: 'Read more on the main site', glyph: '\uf35d', onClick: () => openLink('index.html#about') },
        ], area);
    }

    _page_skills(ctx, x, y, w, area) {
        let ny = this._heading(ctx, x, y, 'Skills', 'Green = using now · blue = now and then · amber = learning · grey = used before');
        if (!this.data || !this.data.skills.length) return this._loading(ctx, x, ny);
        for (const g of groupSkills(this.data.skills)) {
            ctx.font = `700 20px ${FONT}`;
            ctx.fillStyle = C.violet;
            ctx.fillText(g.label.toUpperCase(), x, ny + 20);
            ny = this._chips(ctx, x, ny + 32, w, g.skills.map((s) => ({ label: s.name, dot: STATUS_DOT[s.status] || C.faint })), { dot: true });
        }
        return this._buttons(ctx, x, ny + 4, w, [
            { label: 'Ask the chatbot about a skill', glyph: '\uf086', onClick: () => openLink('tools/portfolio-chat.html') },
        ], area);
    }

    _page_experience(ctx, x, y, w) {
        let ny = this._heading(ctx, x, y, 'Experience');
        if (!this.data || !this.data.experience.length) return this._loading(ctx, x, ny);
        for (const r of this.data.experience) {
            ny = this._card(ctx, x, ny, w, (cx, cy, cw) => {
                ctx.font = `700 25px ${FONT}`;
                ctx.fillStyle = C.text;
                ctx.fillText(this.fit(r.title, cw), cx, cy + 24);
                ctx.font = `600 19px ${FONT}`;
                ctx.fillStyle = C.cyan;
                ctx.fillText(this.fit(`${r.organization} · ${r.dateLabel || ''}`, cw), cx, cy + 52);
                let by = this._para(ctx, cx, cy + 62, cw, r.summary || '', { size: 20, color: C.dim });
                ctx.font = `400 19px ${FONT}`;
                for (const pt of (r.contributions || []).slice(0, 6)) {
                    const lines = this.wrap(pt, cw - 22);
                    ctx.fillStyle = C.cyan;
                    ctx.fillText('•', cx + 2, by + 20);
                    ctx.fillStyle = C.text;
                    lines.forEach((l, i) => ctx.fillText(l, cx + 22, by + 20 + i * 26));
                    by += lines.length * 26 + 4;
                }
                return this._chips(ctx, cx, by + 8, cw, (r.technologies || []).slice(0, 10), { size: 16 });
            });
        }
        return ny;
    }

    _page_education(ctx, x, y, w) {
        let ny = this._heading(ctx, x, y, 'Education');
        if (!this.data || !this.data.education.length) return this._loading(ctx, x, ny);
        for (const r of this.data.education) {
            ny = this._card(ctx, x, ny, w, (cx, cy, cw) => {
                ctx.font = `700 24px ${FONT}`;
                ctx.fillStyle = C.text;
                ctx.fillText(this.fit(r.title, cw - 200), cx, cy + 24);
                if (r.grade) {
                    ctx.textAlign = 'right';
                    ctx.font = `700 20px ${MONO}`;
                    ctx.fillStyle = '#fbbf24';
                    ctx.fillText(r.grade, cx + cw, cy + 24);
                    ctx.textAlign = 'left';
                }
                ctx.font = `600 19px ${FONT}`;
                ctx.fillStyle = C.cyan;
                const when = r.dateLabel || [String(r.startDate || '').slice(0, 4), String(r.endDate || r.expectedEndDate || '').slice(0, 4)].filter(Boolean).join(' – ');
                ctx.fillText(this.fit([r.institution, when].filter(Boolean).join(' · '), cw), cx, cy + 52);
                let by = cy + 60;
                if (r.description) by = this._para(ctx, cx, by, cw, r.description, { size: 19, color: C.dim });
                if (r.details && r.details.length) by = this._para(ctx, cx, by, cw, r.details.slice(0, 3).join(' · '), { size: 18, color: C.dim });
                if (r.focus && r.focus.length) by = this._chips(ctx, cx, by + 6, cw, r.focus, { size: 16 });
                return by;
            });
        }
        return ny;
    }

    _page_awards(ctx, x, y, w, area) {
        let ny = this._heading(ctx, x, y, 'Awards & certificates');
        if (!this.data || (!this.data.recognitions.length && !this.data.credentials.length)) return this._loading(ctx, x, ny);
        for (const r of this.data.recognitions) {
            ny = this._card(ctx, x, ny, w, (cx, cy, cw) => {
                this.glyph('\uf091', cx + 14, cy + 18, 22, '#fbbf24');
                ctx.font = `700 23px ${FONT}`;
                ctx.fillStyle = C.text;
                ctx.fillText(this.fit(r.title, cw - 40), cx + 40, cy + 26);
                ctx.font = `600 18px ${FONT}`;
                ctx.fillStyle = C.cyan;
                ctx.fillText(this.fit([r.issuer, r.date].filter(Boolean).join(' · '), cw - 40), cx + 40, cy + 52);
                return r.description ? this._para(ctx, cx + 40, cy + 58, cw - 40, r.description, { size: 18, color: C.dim, maxLines: 3 }) : cy + 64;
            });
        }
        ctx.font = `700 20px ${FONT}`;
        ctx.fillStyle = C.violet;
        ctx.fillText('CERTIFICATES', x, ny + 18);
        ny += 32;
        const list = this.data.credentials.map((c) => ({
            label: c.status === 'in_progress' ? `${c.title} (in progress)` : c.title,
            glyph: c.certificateUrl ? '\uf0a3' : '\uf252',
            onClick: c.certificateUrl ? () => openLink(c.certificateUrl) : () => {},
            id: `cert-${c.id}`,
        }));
        return this._buttons(ctx, x, ny, w, list, area);
    }

    _page_contact(ctx, x, y, w, area) {
        let ny = this._heading(ctx, x, y, 'Get in touch', 'Happy to talk about roles, projects or AI.');
        const links = (this.data && this.data.profile && this.data.profile.publicLinks) || {};
        const rows = [
            ['\uf0e0', 'Email', PROFILE.email, `mailto:${PROFILE.email}`, false],
            ['\uf095', 'Phone', PROFILE.phone, `tel:${PROFILE.phone.replace(/\s+/g, '')}`, false],
            ['\uf09b', 'GitHub', (links.github || PROFILE.github).replace(/^https?:\/\//, ''), links.github || PROFILE.github, true],
            ['\uf08c', 'LinkedIn', (links.linkedin || PROFILE.linkedin).replace(/^https?:\/\//, ''), links.linkedin || PROFILE.linkedin, true],
            ['\uf3c5', 'Location', PROFILE.location, null, false],
        ];
        const colW = Math.min(w, 900);
        for (const [glyph, label, value, href, brand] of rows) {
            const id = `contact-${label}`;
            const hov = href && this.isHover(id);
            ctx.fillStyle = hov ? C.cardHover : C.card;
            this.roundRect(x, ny, colW, 56, 14);
            ctx.fill();
            this.glyph(glyph, x + 32, ny + 28, 21, hov ? C.cyan : C.violet, { brand });
            ctx.font = `700 18px ${FONT}`;
            ctx.fillStyle = C.dim;
            ctx.textBaseline = 'middle';
            ctx.fillText(label.toUpperCase(), x + 62, ny + 29);
            ctx.font = `500 21px ${MONO}`;
            ctx.fillStyle = C.text;
            ctx.fillText(this.fit(value, colW - 220), x + 190, ny + 29);
            ctx.textBaseline = 'alphabetic';
            if (href) {
                this.glyph('\uf35d', x + colW - 28, ny + 28, 15, hov ? C.cyan : C.faint);
                this.region(x, ny, colW, 56, () => openLink(href), { id, clip: area });
            }
            ny += 66;
        }
        return this._buttons(ctx, x, ny + 8, w, [
            { label: 'Send a message', glyph: '\uf1d8', primary: true, onClick: () => openLink('index.html#contact') },
            links.resume ? { label: 'Résumé (PDF)', glyph: '\uf56d', onClick: () => openLink(links.resume) } : null,
            { label: 'Save contact card', glyph: '\uf2bb', onClick: () => openLink('contact.vcf') },
        ].filter(Boolean), area);
    }

    _page_apps(ctx, x, y, w, area) {
        let ny = this._heading(ctx, x, y, 'Apps', 'Opens in a new tab — the room stays here.');
        const cols = w > 900 ? 3 : 2;
        const gap = 16;
        const tw = (w - gap * (cols - 1)) / cols;
        const th = 112;
        APPS.forEach((a, i) => {
            const tx = x + (i % cols) * (tw + gap);
            const ty = ny + Math.floor(i / cols) * (th + gap);
            const id = `app-${i}`;
            const hov = this.isHover(id);
            ctx.fillStyle = hov ? C.cardHover : C.card;
            this.roundRect(tx, ty, tw, th, 18);
            ctx.fill();
            ctx.strokeStyle = hov ? C.cyan : 'rgba(255,255,255,0.08)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.fillStyle = 'rgba(0,240,255,0.12)';
            this.roundRect(tx + 18, ty + 22, 68, 68, 16);
            ctx.fill();
            this.glyph(a.glyph, tx + 52, ty + 56, 28, C.cyan);
            ctx.font = `700 23px ${FONT}`;
            ctx.fillStyle = C.text;
            ctx.fillText(this.fit(a.label, tw - 120), tx + 104, ty + 50);
            ctx.font = `500 18px ${FONT}`;
            ctx.fillStyle = C.dim;
            ctx.fillText(this.fit(a.sub, tw - 120), tx + 104, ty + 78);
            this.region(tx, ty, tw, th, () => openLink(a.href), { id, clip: area });
        });
        return ny + Math.ceil(APPS.length / cols) * (th + gap);
    }
}
