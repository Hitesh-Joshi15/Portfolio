import { tokenize } from './code-to-image-tokenizer.js';

export const FONT_STACK = "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace";
const TITLE_FONT = "13px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export const LIMITS = { rows: 1000, chars: 200000, clipCols: 300, side: 16384, area: 16777216, previewArea: 8000000 };

const DARK_EDGE = 'rgba(255,255,255,0.1)';

export const THEMES = {
    midnight: {
        name: 'Midnight', bg: '#1a1b26', bar: '#16161e', edge: DARK_EDGE, fg: '#c0caf5', gutter: '#565f89', title: '#787c99',
        comment: '#6b7394', keyword: '#bb9af7', string: '#9ece6a', number: '#ff9e64', function: '#7aa2f7', type: '#2ac3de',
        builtin: '#7dcfff', property: '#73daca', variable: '#c0caf5', operator: '#89ddff', punct: '#9aa5ce', tag: '#f7768e',
        attr: '#e0af68', meta: '#e0af68'
    },
    aurora: {
        name: 'Aurora', bg: '#2e3440', bar: '#272c36', edge: DARK_EDGE, fg: '#d8dee9', gutter: '#667086', title: '#8a94a8',
        comment: '#7b88a1', keyword: '#81a1c1', string: '#a3be8c', number: '#b48ead', function: '#88c0d0', type: '#8fbcbb',
        builtin: '#8fbcbb', property: '#88c0d0', variable: '#d8dee9', operator: '#81a1c1', punct: '#9aa5b8', tag: '#81a1c1',
        attr: '#8fbcbb', meta: '#d08770'
    },
    ember: {
        name: 'Ember', bg: '#282828', bar: '#1d2021', edge: DARK_EDGE, fg: '#ebdbb2', gutter: '#7c6f64', title: '#a89984',
        comment: '#928374', keyword: '#fb4934', string: '#b8bb26', number: '#d3869b', function: '#fabd2f', type: '#fe8019',
        builtin: '#83a598', property: '#8ec07c', variable: '#ebdbb2', operator: '#fe8019', punct: '#a89984', tag: '#fb4934',
        attr: '#fabd2f', meta: '#8ec07c'
    },
    terminal: {
        name: 'Terminal', bg: '#0a0e0a', bar: '#111811', edge: 'rgba(120,255,120,0.18)', fg: '#c8f7c8', gutter: '#3f7a3f', title: '#6fae6f',
        comment: '#5f8f5f', keyword: '#5af78e', string: '#f3f99d', number: '#ff9ac1', function: '#57c7ff', type: '#9aedfe',
        builtin: '#5af78e', property: '#9aedfe', variable: '#c8f7c8', operator: '#ff6ac1', punct: '#7fae7f', tag: '#ff6ac1',
        attr: '#f3f99d', meta: '#ff9f43'
    },
    paper: {
        name: 'Paper', bg: '#fafafa', bar: '#ececec', edge: 'rgba(0,0,0,0.12)', fg: '#383a42', gutter: '#9a9ca5', title: '#6b6d76',
        comment: '#80838f', keyword: '#a626a4', string: '#3f8f3e', number: '#986801', function: '#4078f2', type: '#a06a00',
        builtin: '#0b7fa8', property: '#0b7a75', variable: '#383a42', operator: '#0b7fa8', punct: '#5c6370', tag: '#d03e32',
        attr: '#986801', meta: '#a626a4'
    }
};

export const BACKGROUNDS = {
    sunset: { name: 'Sunset', stops: ['#ff9966', '#ff5e62'] },
    ocean: { name: 'Ocean', stops: ['#2193b0', '#6dd5ed'] },
    violet: { name: 'Violet', stops: ['#8e2de2', '#4a00e0'] },
    forest: { name: 'Forest', stops: ['#11998e', '#38ef7d'] },
    candy: { name: 'Candy', stops: ['#fc5c7d', '#6a82fb'] },
    slate: { name: 'Slate', stops: ['#232526', '#5a5d60'] }
};

const DOTS = ['#ff5f57', '#febc2e', '#28c840'];
const CODE_PAD_X = 24;
const CHROME_H = 44;
const MIN_WIN_W = 320;
const SHADOW = { blur: 40, offsetY: 16, opacity: 0.45 };

const WIDE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6\u{1F300}-\u{1FAFF}]/u;
const ZERO_WIDTH = /[\p{M}\u200B-\u200D\uFE0F]/u;
const SIMPLE_ASCII = /^[\x20-\x7e]*$/;

const cellWidth = (ch) => {
    if (ch.charCodeAt(0) < 0x300) return 1;
    if (ZERO_WIDTH.test(ch)) return 0;
    return WIDE.test(ch) ? 2 : 1;
};

let measureCtx;
const getMeasureCtx = () => (measureCtx ??= document.createElement('canvas').getContext('2d'));

function measureCharWidth(fontSize) {
    const ctx = getMeasureCtx();
    ctx.font = `${fontSize}px ${FONT_STACK}`;
    return ctx.measureText('0').width;
}

function fitTitle(title, maxWidth) {
    const ctx = getMeasureCtx();
    ctx.font = TITLE_FONT;
    if (ctx.measureText(title).width <= maxWidth) return title;
    const text = Array.from(title);
    while (text.length > 1 && ctx.measureText(`${text.join('')}…`).width > maxWidth) text.pop();
    return `${text.join('')}…`;
}

// Turns one tokenised line into visual rows, expanding tabs and wrapping or clipping by columns.
function layoutLine(tokens, { tabSize, wrap, limit }) {
    const rows = [{ segs: [], cols: 0 }];
    let row = rows[0];
    let col = 0;
    let clipped = false;
    scan: for (const { type, text } of tokens) {
        if (SIMPLE_ASCII.test(text) && col + text.length <= limit) {
            row.segs.push({ type, text, col });
            col += text.length;
            continue;
        }
        let buf = '';
        let start = col;
        const flush = () => {
            if (buf) row.segs.push({ type, text: buf, col: start });
            buf = '';
        };
        for (const ch of text) {
            const tab = ch === '\t';
            const w = tab ? tabSize - (col % tabSize) : cellWidth(ch);
            if (col + w > limit) {
                flush();
                if (!wrap) {
                    row.segs.push({ type: 'comment', text: '…', col });
                    col += 1;
                    clipped = true;
                    break scan;
                }
                row.cols = col;
                row = { segs: [], cols: 0 };
                rows.push(row);
                col = 0;
                start = 0;
            }
            buf += tab ? ' '.repeat(w) : ch;
            col += w;
        }
        flush();
    }
    row.cols = col;
    return { rows, clipped };
}

const prepare = (code) => code
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/^\n+/, '')
    .trimEnd();

export function buildModel(code, language, o) {
    let src = prepare(code);
    let truncated = false;
    if (src.length > LIMITS.chars) {
        src = src.slice(0, LIMITS.chars);
        truncated = true;
    }
    const fontSize = o.fontSize;
    const charW = measureCharWidth(fontSize);
    const lineH = Math.round(fontSize * 1.6);
    const limit = o.wrap ? o.wrapCols : LIMITS.clipCols;

    const rows = [];
    let lineCount = 0;
    let clippedLines = 0;
    for (const [i, tokens] of tokenize(src, language).entries()) {
        const laid = layoutLine(tokens, { tabSize: o.tabSize, wrap: o.wrap, limit });
        if (laid.clipped) clippedLines++;
        laid.rows.forEach((r, k) => rows.push({ ...r, num: k === 0 ? i + 1 : null }));
        lineCount = i + 1;
        if (rows.length >= LIMITS.rows) {
            truncated = true;
            break;
        }
    }
    if (rows.length > LIMITS.rows) rows.length = LIMITS.rows;

    const theme = THEMES[o.theme];
    const maxCols = rows.reduce((m, r) => Math.max(m, r.cols), 0);
    const gutterW = o.lineNumbers ? Math.max(2, String(lineCount).length) * charW + 20 : 0;
    const chromeH = o.chrome === 'mac' ? CHROME_H : 0;
    const codeTop = chromeH + (chromeH ? 8 : 24);
    const win = {
        x: o.padding,
        y: o.padding,
        w: Math.max(MIN_WIN_W, Math.ceil(CODE_PAD_X * 2 + gutterW + maxCols * charW)),
        h: codeTop + rows.length * lineH + 24,
        r: o.radius
    };
    const title = chromeH && o.title.trim() ? fitTitle(o.title.trim(), win.w - 2 * 90) : '';

    return {
        o, theme, rows, win, title, charW, lineH, fontSize, gutterW, chromeH, codeTop,
        width: win.w + 2 * o.padding,
        height: win.h + 2 * o.padding,
        lineCount,
        truncated,
        clippedLines,
        empty: rows.every((r) => !r.segs.length) && lineCount <= 1
    };
}

export function maxScale(m) {
    return Math.min(LIMITS.side / m.width, LIMITS.side / m.height, Math.sqrt(LIMITS.area / (m.width * m.height)));
}

const num = (n) => +n.toFixed(2);

function roundedRect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
}

function topBarPath({ x, y, w, r }, h) {
    r = Math.min(r, w / 2, h);
    return `M${x} ${y + h}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h}Z`;
}

const colorOf = (theme, type) => theme[type] ?? theme.fg;

function geometry(m) {
    const { win, o, lineH, fontSize, charW, gutterW, codeTop } = m;
    const codeX = win.x + CODE_PAD_X + gutterW;
    const baseline = (i) => num(win.y + codeTop + i * lineH + lineH / 2 + fontSize * 0.34);
    return {
        codeX,
        baseline,
        gutterRight: num(win.x + CODE_PAD_X + gutterW - 20),
        dots: DOTS.map((color, i) => ({ color, x: win.x + 22 + i * 20, y: win.y + CHROME_H / 2 })),
        barPath: m.chromeH ? topBarPath(win, m.chromeH) : '',
        winPath: roundedRect(win.x, win.y, win.w, win.h, o.radius),
        titleX: win.x + win.w / 2,
        titleY: win.y + CHROME_H / 2 + 4.5,
        col: (c) => num(codeX + c * charW)
    };
}

function backgroundOf(o) {
    if (o.background === 'transparent') return null;
    if (o.background === 'solid') return { solid: o.solidColor };
    return { stops: (BACKGROUNDS[o.background] ?? BACKGROUNDS.sunset).stops };
}

export function drawCanvas(canvas, m, scale) {
    const { o, theme, win } = m;
    canvas.width = Math.max(1, Math.round(m.width * scale));
    canvas.height = Math.max(1, Math.round(m.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, m.width, m.height);
    const g = geometry(m);

    const bg = backgroundOf(o);
    if (bg) {
        if (bg.solid) ctx.fillStyle = bg.solid;
        else {
            const grad = ctx.createLinearGradient(0, 0, m.width, m.height);
            grad.addColorStop(0, bg.stops[0]);
            grad.addColorStop(1, bg.stops[1]);
            ctx.fillStyle = grad;
        }
        ctx.fillRect(0, 0, m.width, m.height);
    }

    const winPath = new Path2D(g.winPath);
    if (o.shadow) {
        ctx.shadowColor = `rgba(0,0,0,${SHADOW.opacity})`;
        ctx.shadowBlur = SHADOW.blur * scale;
        ctx.shadowOffsetY = SHADOW.offsetY * scale;
    }
    ctx.fillStyle = theme.bg;
    ctx.fill(winPath);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    ctx.save();
    ctx.clip(winPath);
    if (m.chromeH) {
        ctx.fillStyle = theme.bar;
        ctx.fill(new Path2D(g.barPath));
        for (const d of g.dots) {
            ctx.fillStyle = d.color;
            ctx.beginPath();
            ctx.arc(d.x, d.y, 6, 0, Math.PI * 2);
            ctx.fill();
        }
        if (m.title) {
            ctx.font = TITLE_FONT;
            ctx.textAlign = 'center';
            ctx.fillStyle = theme.title;
            ctx.fillText(m.title, g.titleX, g.titleY);
        }
    }
    ctx.font = `${m.fontSize}px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    m.rows.forEach((row, i) => {
        const y = g.baseline(i);
        if (o.lineNumbers && row.num) {
            ctx.textAlign = 'right';
            ctx.fillStyle = theme.gutter;
            ctx.fillText(String(row.num), g.gutterRight, y);
            ctx.textAlign = 'left';
        }
        for (const seg of row.segs) {
            ctx.fillStyle = colorOf(theme, seg.type);
            ctx.fillText(seg.text, g.col(seg.col), y);
        }
    });
    ctx.restore();

    ctx.strokeStyle = theme.edge;
    ctx.lineWidth = 1;
    ctx.stroke(winPath);
}

const escapeXml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function toSvg(m) {
    const { o, theme, win } = m;
    const g = geometry(m);
    const bg = backgroundOf(o);
    const W = m.width;
    const H = m.height;
    const parts = [];
    const defs = [];

    if (bg?.stops) {
        defs.push(`<linearGradient id="bg" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="${H}"><stop offset="0" stop-color="${bg.stops[0]}"/><stop offset="1" stop-color="${bg.stops[1]}"/></linearGradient>`);
    }
    if (o.shadow) {
        defs.push(`<filter id="shadow" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><feDropShadow dx="0" dy="${SHADOW.offsetY}" stdDeviation="${SHADOW.blur / 2}" flood-color="#000" flood-opacity="${SHADOW.opacity}"/></filter>`);
    }
    defs.push(`<clipPath id="win"><path d="${g.winPath}"/></clipPath>`);

    if (bg) parts.push(`<rect width="${W}" height="${H}" fill="${bg.solid ?? 'url(#bg)'}"/>`);
    parts.push(`<path d="${g.winPath}" fill="${theme.bg}"${o.shadow ? ' filter="url(#shadow)"' : ''}/>`);
    parts.push('<g clip-path="url(#win)">');
    if (m.chromeH) {
        parts.push(`<path d="${g.barPath}" fill="${theme.bar}"/>`);
        for (const d of g.dots) parts.push(`<circle cx="${d.x}" cy="${d.y}" r="6" fill="${d.color}"/>`);
        if (m.title) {
            parts.push(`<text x="${num(g.titleX)}" y="${num(g.titleY)}" text-anchor="middle" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-size="13" fill="${theme.title}">${escapeXml(m.title)}</text>`);
        }
    }
    m.rows.forEach((row, i) => {
        const y = g.baseline(i);
        if (o.lineNumbers && row.num) {
            parts.push(`<text x="${g.gutterRight}" y="${y}" text-anchor="end" fill="${theme.gutter}">${row.num}</text>`);
        }
        if (!row.segs.length) return;
        const spans = row.segs.map((s) => `<tspan x="${g.col(s.col)}" fill="${colorOf(theme, s.type)}">${escapeXml(s.text)}</tspan>`);
        parts.push(`<text y="${y}">${spans.join('')}</text>`);
    });
    parts.push('</g>');
    parts.push(`<path d="${g.winPath}" fill="none" stroke="${theme.edge}"/>`);

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT_STACK}" font-size="${m.fontSize}" xml:space="preserve">\n<defs>${defs.join('')}</defs>\n${parts.join('\n')}\n</svg>\n`;
}
