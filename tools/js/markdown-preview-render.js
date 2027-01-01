/* Small CommonMark/GFM renderer that builds DOM nodes directly.
   Raw HTML is never interpreted: it is shown as literal text, and every URL is checked against an allow-list. */

const MAX_BLOCK_DEPTH = 24;
const MAX_INLINE_DEPTH = 30;
const MAX_PARENS = 32;

const SAFE_LINK = new Set(['http:', 'https:', 'mailto:', 'tel:']);
const SAFE_IMAGE = new Set(['http:', 'https:']);
const DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/]+=*$/i;
const PROBE_BASE = 'https://probe.invalid/';

const ENTITIES = new Map(Object.entries({
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '\u00a9', reg: '\u00ae',
    trade: '\u2122', hellip: '\u2026', mdash: '\u2014', ndash: '\u2013', laquo: '\u00ab', raquo: '\u00bb',
    ldquo: '\u201c', rdquo: '\u201d', lsquo: '\u2018', rsquo: '\u2019', bull: '\u2022', middot: '\u00b7',
    times: '\u00d7', divide: '\u00f7', deg: '\u00b0', plusmn: '\u00b1', euro: '\u20ac', pound: '\u00a3',
    yen: '\u00a5', cent: '\u00a2', sect: '\u00a7', para: '\u00b6', larr: '\u2190', rarr: '\u2192',
    uarr: '\u2191', darr: '\u2193', hearts: '\u2665',
}));

const ASCII_PUNCT = /[!-/:-@[-`{-~]/;
const UNICODE_PUNCT = /[\p{P}\p{S}]/u;
const SPECIAL = /[\\`*_~&<![\]\n]|https?:\/\/|www\./gi;
const ENTITY = /&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/y;
const URL_AUTOLINK = /<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*)>/y;
const EMAIL_AUTOLINK = /<([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*)>/y;
const BARE_URL = /(?:https?:\/\/|www\.)[^\s<]{1,2048}/iy;

const FENCE = /^( {0,3})(`{3,}|~{3,})[ \t]*([^\n]*)$/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const QUOTE = /^ {0,3}>/;
const TABLE_DELIM = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const DEFINITION = /^ {0,3}\[((?:[^\]\\]|\\.){1,999})\]:[ \t]*(?:<([^<>\n]*)>|(\S+))(?:[ \t]+(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|\(((?:[^)\\]|\\.)*)\)))?[ \t]*$/;

const make = (tag, text) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
};

/* ---------- URLs ---------- */

// Returns the trimmed URL when its scheme is allowed, or '' when it must not be linked.
export function safeUrl(raw, image = false) {
    const url = raw.trim();
    if (!url) return '';
    if (image && DATA_IMAGE.test(url)) return url;
    try {
        return (image ? SAFE_IMAGE : SAFE_LINK).has(new URL(url, PROBE_BASE).protocol) ? url : '';
    } catch {
        return '';
    }
}

function decodeEntity(body) {
    if (body[0] !== '#') return ENTITIES.get(body);
    const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\ufffd';
    return String.fromCodePoint(code);
}

const unescapeText = (text) => text.replace(
    /\\([!-/:-@[-`{-~])|&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/g,
    (match, escaped, entity) => escaped ?? decodeEntity(entity) ?? match,
);

const normalizeLabel = (label) => label.trim().replace(/\s+/g, ' ').toLowerCase();

/* ---------- Inline ---------- */

function skipSpace(src, from) {
    let i = from;
    while (i < src.length && (src[i] === ' ' || src[i] === '\t' || src[i] === '\n')) i++;
    return i;
}

// Parses the "(destination "title")" part that follows a link label; p is just after the "(".
function parseTarget(src, p) {
    let i = skipSpace(src, p);
    let url;
    if (src[i] === '<') {
        let j = i + 1;
        while (j < src.length && src[j] !== '>' && src[j] !== '<' && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
        if (src[j] !== '>') return null;
        url = src.slice(i + 1, j);
        i = j + 1;
    } else {
        let depth = 0;
        let j = i;
        while (j < src.length) {
            const c = src[j];
            if (c === '\\' && j + 1 < src.length) { j += 2; continue; }
            if (c <= ' ' || c === '\u007f') break;
            if (c === '(') {
                if (++depth > MAX_PARENS) return null;
            } else if (c === ')') {
                if (depth === 0) break;
                depth--;
            }
            j++;
        }
        if (depth !== 0) return null;
        url = src.slice(i, j);
        i = j;
    }
    const gap = i;
    i = skipSpace(src, i);
    let title = null;
    const quote = src[i];
    if (i > gap && (quote === '"' || quote === "'" || quote === '(')) {
        const closing = quote === '(' ? ')' : quote;
        let j = i + 1;
        while (j < src.length && src[j] !== closing) j += src[j] === '\\' ? 2 : 1;
        if (j >= src.length) return null;
        title = unescapeText(src.slice(i + 1, j));
        i = skipSpace(src, j + 1);
    }
    if (src[i] !== ')') return null;
    return { url: unescapeText(url), title, end: i + 1 };
}

function parseLinkTail(src, p, label, defs) {
    if (src[p] === '(') {
        const inline = parseTarget(src, p + 1);
        if (inline) return inline;
    }
    let key = label;
    let end = p;
    if (src[p] === '[') {
        let close = p + 1;
        while (close < src.length && close - p < 1000 && src[close] !== ']' && src[close] !== '[') close += src[close] === '\\' ? 2 : 1;
        if (src[close] !== ']') return null;
        if (close > p + 1) key = src.slice(p + 1, close);
        end = close + 1;
    }
    const definition = defs.get(normalizeLabel(key));
    return definition ? { ...definition, end } : null;
}

function buildLink(link, kids, image) {
    const fragment = document.createDocumentFragment();
    for (const kid of kids) fragment.append(kid);
    if (image) {
        const alt = fragment.textContent;
        const src = safeUrl(link.url, true);
        if (!src) return document.createTextNode(alt);
        const img = make('img');
        img.alt = alt;
        img.src = src;
        img.loading = 'lazy';
        img.decoding = 'async';
        img.referrerPolicy = 'no-referrer';
        if (link.title) img.title = link.title;
        return img;
    }
    for (const nested of fragment.querySelectorAll('a')) nested.replaceWith(...nested.childNodes);
    const href = safeUrl(link.url);
    if (!href) return fragment;
    return linkElement(href, link.title, fragment);
}

function linkElement(href, title, content) {
    const anchor = make('a');
    anchor.setAttribute('href', href);
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    if (title) anchor.title = title;
    anchor.append(content);
    return anchor;
}

function scanBareUrl(src, start) {
    BARE_URL.lastIndex = start;
    const match = BARE_URL.exec(src);
    if (!match) return null;
    let text = match[0];
    for (;;) {
        const last = text[text.length - 1];
        if ('?!.,:*_~\'"'.includes(last)) {
            text = text.slice(0, -1);
        } else if (last === ')' && text.split(')').length > text.split('(').length) {
            text = text.slice(0, -1);
        } else if (last === ';' && /&[a-z0-9]+;$/i.test(text)) {
            text = text.replace(/&[a-z0-9]+;$/i, '');
        } else {
            break;
        }
    }
    const href = /^www\./i.test(text) ? `http://${text}` : text;
    try {
        const host = new URL(href).hostname;
        if (!host.includes('.') && host !== 'localhost') return null;
    } catch {
        return null;
    }
    return safeUrl(href) ? { text, href } : null;
}

const tokenNode = (token) => {
    if (token.t === 'node') return token.n;
    return document.createTextNode(token.t === 'delim' ? token.ch.repeat(token.n) : token.s);
};

function matchesOpener(opener, closer) {
    if (opener.t !== 'delim' || opener.ch !== closer.ch || !opener.open || opener.n === 0) return false;
    if (closer.ch === '~') return opener.n === closer.n;
    const sum = opener.orig + closer.orig;
    return !((opener.close || closer.open) && sum % 3 === 0 && !(opener.orig % 3 === 0 && closer.orig % 3 === 0));
}

// Pairs emphasis delimiters (CommonMark algorithm on a linked list) and returns the resulting DOM nodes.
function resolveEmphasis(tokens) {
    const head = { next: null };
    let tail = head;
    for (const token of tokens) {
        token.prev = tail;
        tail.next = token;
        tail = token;
    }
    const bottoms = new Map();
    const unlink = (token) => {
        token.prev.next = token.next;
        if (token.next) token.next.prev = token.prev;
    };
    let closer = head.next;
    while (closer) {
        if (closer.t !== 'delim' || !closer.close) {
            closer = closer.next;
            continue;
        }
        const key = closer.ch + (closer.open ? 1 : 0) + (closer.ch === '~' ? closer.n : closer.orig % 3);
        const bottom = bottoms.get(key) ?? head;
        let opener = closer.prev;
        while (opener !== bottom && opener !== head && !matchesOpener(opener, closer)) opener = opener.prev;
        if (opener === bottom || opener === head) {
            bottoms.set(key, closer.prev);
            if (!closer.open) {
                closer.t = 'text';
                closer.s = closer.ch.repeat(closer.n);
            }
            closer = closer.next;
            continue;
        }
        let depth = 0;
        for (let t = opener.next; t !== closer; t = t.next) depth = Math.max(depth, t.d ?? 0);
        if (depth >= MAX_INLINE_DEPTH) {
            opener.open = false;
            continue;
        }
        const use = closer.ch === '~' ? closer.n : opener.n >= 2 && closer.n >= 2 ? 2 : 1;
        const wrapper = make(closer.ch === '~' ? 'del' : use === 2 ? 'strong' : 'em');
        for (let t = opener.next; t !== closer; t = t.next) wrapper.append(tokenNode(t));
        opener.n -= use;
        closer.n -= use;
        const wrapped = { t: 'node', n: wrapper, d: depth + 1, prev: opener, next: closer };
        opener.next = wrapped;
        closer.prev = wrapped;
        if (opener.n === 0) unlink(opener);
        if (closer.n === 0) {
            const after = closer.next;
            unlink(closer);
            closer = after;
        }
    }
    const nodes = [];
    for (let t = head.next; t; t = t.next) nodes.push(tokenNode(t));
    return nodes;
}

function parseInline(src, defs) {
    const tokens = [];
    const brackets = [];
    const noCloser = new Set();
    let buffer = '';
    let i = 0;
    const flush = () => {
        if (buffer) tokens.push({ t: 'text', s: buffer });
        buffer = '';
    };
    const pushNode = (node, depth = 1) => {
        flush();
        tokens.push({ t: 'node', n: node, d: depth });
    };
    const findBacktickClose = (from, count) => {
        let p = from;
        while ((p = src.indexOf('`', p)) !== -1) {
            let run = 1;
            while (src[p + run] === '`') run++;
            if (run === count) return p;
            p += run;
        }
        return -1;
    };

    while (i < src.length) {
        SPECIAL.lastIndex = i;
        const found = SPECIAL.exec(src);
        if (!found) {
            buffer += src.slice(i);
            break;
        }
        buffer += src.slice(i, found.index);
        i = found.index;
        const ch = src[i];

        if (found[0].length > 1) {
            const boundary = i === 0 || /[\s*_~(]/.test(src[i - 1]);
            const bare = boundary ? scanBareUrl(src, i) : null;
            if (bare) {
                flush();
                pushNode(linkElement(bare.href, null, document.createTextNode(bare.text)));
                i += bare.text.length;
            } else {
                buffer += found[0];
                i += found[0].length;
            }
        } else if (ch === '\\') {
            const next = src[i + 1];
            if (next === '\n') {
                pushNode(make('br'));
                i += 2;
            } else if (next && ASCII_PUNCT.test(next)) {
                buffer += next;
                i += 2;
            } else {
                buffer += '\\';
                i++;
            }
        } else if (ch === '`') {
            let count = 1;
            while (src[i + count] === '`') count++;
            const close = noCloser.has(count) ? -1 : findBacktickClose(i + count, count);
            if (close < 0) {
                noCloser.add(count);
                buffer += src.slice(i, i + count);
                i += count;
            } else {
                let code = src.slice(i + count, close).replace(/\n/g, ' ');
                if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1);
                pushNode(make('code', code));
                i = close + count;
            }
        } else if (ch === '&') {
            ENTITY.lastIndex = i;
            const entity = ENTITY.exec(src);
            const decoded = entity ? decodeEntity(entity[1]) : undefined;
            if (decoded === undefined) {
                buffer += '&';
                i++;
            } else {
                buffer += decoded;
                i += entity[0].length;
            }
        } else if (ch === '<') {
            URL_AUTOLINK.lastIndex = i;
            EMAIL_AUTOLINK.lastIndex = i;
            const urlMatch = URL_AUTOLINK.exec(src);
            const emailMatch = urlMatch ? null : EMAIL_AUTOLINK.exec(src);
            const href = urlMatch ? safeUrl(urlMatch[1]) : emailMatch ? `mailto:${emailMatch[1]}` : '';
            if (href) {
                const match = urlMatch ?? emailMatch;
                pushNode(linkElement(href, null, document.createTextNode(match[1])));
                i += match[0].length;
            } else {
                buffer += '<';
                i++;
            }
        } else if (ch === '[' || (ch === '!' && src[i + 1] === '[')) {
            const image = ch === '!';
            flush();
            brackets.push({ at: tokens.length, image, active: true, from: i + (image ? 2 : 1) });
            tokens.push({ t: 'text', s: image ? '![' : '[' });
            i += image ? 2 : 1;
        } else if (ch === ']') {
            const opener = brackets.pop();
            const link = opener?.active ? parseLinkTail(src, i + 1, src.slice(opener.from, i), defs) : null;
            if (!link) {
                buffer += ']';
                i++;
            } else {
                flush();
                const inner = tokens.splice(opener.at + 1);
                tokens.pop();
                const depth = 1 + inner.reduce((max, token) => Math.max(max, token.d ?? 0), 0);
                pushNode(buildLink(link, resolveEmphasis(inner), opener.image), depth);
                if (!opener.image) for (const earlier of brackets) if (!earlier.image) earlier.active = false;
                i = link.end;
            }
        } else if (ch === '\n') {
            const trimmed = buffer.replace(/ +$/, '');
            const hard = buffer.length - trimmed.length >= 2;
            buffer = trimmed;
            if (hard) pushNode(make('br'));
            else buffer += '\n';
            i++;
        } else if (ch === '!') {
            buffer += '!';
            i++;
        } else {
            let count = 1;
            while (src[i + count] === ch) count++;
            if (ch === '~' && count > 2) {
                buffer += src.slice(i, i + count);
            } else {
                const before = i === 0 ? ' ' : src[i - 1];
                const after = i + count >= src.length ? ' ' : src[i + count];
                const spaceBefore = /\s/.test(before);
                const spaceAfter = /\s/.test(after);
                const punctBefore = UNICODE_PUNCT.test(before);
                const punctAfter = UNICODE_PUNCT.test(after);
                const left = !spaceAfter && (!punctAfter || spaceBefore || punctBefore);
                const right = !spaceBefore && (!punctBefore || spaceAfter || punctAfter);
                flush();
                tokens.push({
                    t: 'delim',
                    ch,
                    n: count,
                    orig: count,
                    open: ch === '_' ? left && (!right || punctBefore) : left,
                    close: ch === '_' ? right && (!left || punctAfter) : right,
                });
            }
            i += count;
        }
    }
    flush();
    return resolveEmphasis(tokens);
}

function inlineInto(parent, src, defs) {
    for (const node of parseInline(src, defs)) parent.append(node);
}

/* ---------- Blocks ---------- */

const leadingSpaces = (line) => line.length - line.trimStart().length;

function expandIndent(line) {
    return line.replace(/^[ \t]+/, (space) => {
        let column = 0;
        for (const c of space) column += c === '\t' ? 4 - (column % 4) : 1;
        return ' '.repeat(column);
    });
}

function listMarker(line) {
    let m = /^( {0,3})([-+*])(?:( +)(.*))?$/.exec(line);
    let ordered = false;
    if (!m) {
        m = /^( {0,3})(\d{1,9})([.)])(?:( +)(.*))?$/.exec(line);
        if (!m) return null;
        ordered = true;
    }
    const indent = m[1].length;
    const markerWidth = ordered ? m[2].length + 1 : 1;
    const spaces = (ordered ? m[4] : m[3])?.length ?? 0;
    const rest = (ordered ? m[5] : m[4]) ?? '';
    const empty = !rest.trim();
    const codeStart = spaces >= 5;
    return {
        ordered,
        delim: ordered ? m[3] : m[2],
        start: ordered ? Number(m[2]) : 1,
        empty,
        first: empty ? '' : codeStart ? ' '.repeat(spaces - 1) + rest : rest,
        contentIndent: indent + markerWidth + (empty || codeStart ? 1 : spaces),
    };
}

function isFence(match) {
    return match && !(match[2][0] === '`' && match[3].includes('`'));
}

function startsBlock(line) {
    if (isFence(FENCE.exec(line)) || ATX.test(line) || HR.test(line) || QUOTE.test(line)) return true;
    const marker = listMarker(line);
    return !!marker && !marker.empty && (!marker.ordered || marker.start === 1);
}

function splitRow(line) {
    let row = line.trim();
    if (row.startsWith('|')) row = row.slice(1);
    if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
    const cells = [];
    let cell = '';
    for (let i = 0; i < row.length; i++) {
        if (row[i] === '\\' && row[i + 1] === '|') {
            cell += '|';
            i++;
        } else if (row[i] === '|') {
            cells.push(cell.trim());
            cell = '';
        } else {
            cell += row[i];
        }
    }
    cells.push(cell.trim());
    return cells;
}

function tableAt(lines, i) {
    if (i + 1 >= lines.length || !lines[i].includes('|') || !TABLE_DELIM.test(lines[i + 1])) return null;
    const head = splitRow(lines[i]);
    const aligns = splitRow(lines[i + 1]).map((cell) => {
        const left = cell.startsWith(':');
        const right = cell.endsWith(':');
        return left && right ? 'center' : left ? 'left' : right ? 'right' : '';
    });
    return aligns.length === head.length ? { head, aligns } : null;
}

function buildTable(table, lines, start, defs) {
    const element = make('table');
    const headRow = make('tr');
    table.head.forEach((text, col) => {
        const th = make('th');
        if (table.aligns[col]) th.style.textAlign = table.aligns[col];
        inlineInto(th, text, defs);
        headRow.append(th);
    });
    const thead = make('thead');
    thead.append(headRow);
    element.append(thead);
    let i = start;
    let body = null;
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) {
        const cells = splitRow(lines[i]);
        const row = make('tr');
        table.head.forEach((_, col) => {
            const td = make('td');
            if (table.aligns[col]) td.style.textAlign = table.aligns[col];
            inlineInto(td, cells[col] ?? '', defs);
            row.append(td);
        });
        body ??= element.appendChild(make('tbody'));
        body.append(row);
        i++;
    }
    return { element, next: i };
}

function parseList(lines, start, depth, defs) {
    const first = listMarker(lines[start]);
    const list = make(first.ordered ? 'ol' : 'ul');
    if (first.ordered && first.start !== 1) list.start = first.start;
    const items = [];
    let loose = false;
    let i = start;
    let end = start;
    while (i < lines.length) {
        let j = i;
        while (j < lines.length && !lines[j].trim()) j++;
        const marker = j < lines.length && !HR.test(lines[j]) ? listMarker(lines[j]) : null;
        if (!marker || marker.ordered !== first.ordered || marker.delim !== first.delim) break;
        if (j > i && items.length) loose = true;
        const content = [marker.first];
        let blanks = 0;
        i = j + 1;
        end = i;
        while (i < lines.length) {
            const line = lines[i];
            if (!line.trim()) {
                blanks++;
                i++;
            } else if (leadingSpaces(line) >= marker.contentIndent) {
                for (; blanks > 0; blanks--) content.push('');
                content.push(line.slice(marker.contentIndent));
                i++;
                end = i;
            } else if (!blanks && content[content.length - 1].trim() && !startsBlock(line) && !listMarker(line)) {
                content.push(line.trimStart());
                i++;
                end = i;
            } else {
                break;
            }
        }
        i = end;
        const task = /^\[([ xX])\](?:[ \t]+|$)/.exec(content[0]);
        if (task) content[0] = content[0].slice(task[0].length);
        const parsed = parseBlocks(content, depth + 1, defs);
        loose ||= parsed.gap;
        const item = make('li');
        for (const node of parsed.nodes) item.append(node);
        items.push({ item, task: task ? task[1] !== ' ' : null });
    }
    for (const { item, task } of items) {
        if (!loose) {
            for (const child of [...item.children]) if (child.tagName === 'P') child.replaceWith(...child.childNodes);
        }
        if (task !== null) {
            const box = make('input');
            box.type = 'checkbox';
            box.disabled = true;
            box.defaultChecked = task;
            (loose && item.firstElementChild?.tagName === 'P' ? item.firstElementChild : item).prepend(box);
            item.className = 'task-list-item';
            list.classList.add('contains-task-list');
        }
        list.append(item);
    }
    return { element: list, next: end };
}

function codeBlock(text, lang) {
    const pre = make('pre');
    const code = make('code', text);
    if (/^[\w+#.-]{1,32}$/.test(lang)) code.className = `language-${lang}`;
    pre.append(code);
    return pre;
}

function parseBlocks(lines, depth, defs) {
    const nodes = [];
    let gap = false;
    if (depth > MAX_BLOCK_DEPTH) {
        nodes.push(make('p', lines.join('\n').trim()));
        return { nodes, gap };
    }
    let blank = false;
    const push = (node) => {
        if (blank && nodes.length) gap = true;
        blank = false;
        nodes.push(node);
    };
    let i = 0;
    while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) {
            blank = true;
            i++;
            continue;
        }
        const fence = FENCE.exec(line);
        if (isFence(fence)) {
            const indent = fence[1].length;
            const body = [];
            i++;
            while (i < lines.length) {
                const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[i]);
                if (closing && closing[1][0] === fence[2][0] && closing[1].length >= fence[2].length) {
                    i++;
                    break;
                }
                body.push(lines[i].slice(Math.min(indent, leadingSpaces(lines[i]))));
                i++;
            }
            push(codeBlock(body.join('\n'), fence[3].trim().split(/\s+/)[0]));
            continue;
        }
        const atx = ATX.exec(line);
        if (atx) {
            const heading = make(`h${atx[1].length}`);
            inlineInto(heading, (atx[2] ?? '').replace(/(?:^|[ \t]+)#+[ \t]*$/, '').trim(), defs);
            push(heading);
            i++;
            continue;
        }
        if (HR.test(line)) {
            push(make('hr'));
            i++;
            continue;
        }
        if (QUOTE.test(line)) {
            const inner = [];
            while (i < lines.length) {
                const current = lines[i];
                const previous = inner[inner.length - 1];
                if (QUOTE.test(current)) {
                    inner.push(current.replace(/^ {0,3}> ?/, ''));
                } else if (current.trim() && previous?.trim() && !ATX.test(previous) && !HR.test(previous) && !startsBlock(current)) {
                    inner.push(current);
                } else {
                    break;
                }
                i++;
            }
            const parsed = parseBlocks(inner, depth + 1, defs);
            const quote = make('blockquote');
            for (const node of parsed.nodes) quote.append(node);
            push(quote);
            continue;
        }
        if (listMarker(line)) {
            const list = parseList(lines, i, depth, defs);
            push(list.element);
            i = list.next;
            continue;
        }
        if (line.startsWith('    ')) {
            const body = [];
            while (i < lines.length && (!lines[i].trim() || lines[i].startsWith('    '))) {
                body.push(lines[i].slice(4));
                i++;
            }
            while (body.length && !body[body.length - 1].trim()) body.pop();
            push(codeBlock(body.join('\n'), ''));
            continue;
        }
        const table = tableAt(lines, i);
        if (table) {
            const built = buildTable(table, lines, i + 2, defs);
            push(built.element);
            i = built.next;
            continue;
        }
        const paragraph = [line];
        let setext = 0;
        i++;
        while (i < lines.length && lines[i].trim()) {
            const underline = SETEXT.exec(lines[i]);
            if (underline) {
                setext = underline[1][0] === '=' ? 1 : 2;
                i++;
                break;
            }
            if (startsBlock(lines[i]) || tableAt(lines, i)) break;
            paragraph.push(lines[i]);
            i++;
        }
        const text = paragraph.map((l) => l.trimStart()).join('\n').trimEnd();
        const block = make(setext ? `h${setext}` : 'p');
        inlineInto(block, text, defs);
        push(block);
    }
    return { nodes, gap };
}

function collectDefinitions(lines, defs) {
    const out = [];
    let fence = null;
    for (const line of lines) {
        const match = FENCE.exec(line);
        if (fence) {
            if (match && match[2][0] === fence[0] && match[2].length >= fence.length && !match[3].trim()) fence = null;
            out.push(line);
            continue;
        }
        if (isFence(match)) {
            fence = match[2];
            out.push(line);
            continue;
        }
        const def = DEFINITION.exec(line);
        if (def && !def[1].includes('[') && !def[1].startsWith('^')) {
            const key = normalizeLabel(def[1]);
            if (!defs.has(key)) {
                defs.set(key, { url: unescapeText(def[2] ?? def[3]), title: unescapeText(def[4] ?? def[5] ?? def[6] ?? '') || null });
            }
            out.push('');
        } else {
            out.push(line);
        }
    }
    return out;
}

export function renderMarkdown(source) {
    const defs = new Map();
    const lines = source.replace(/\u0000/g, '\ufffd').replace(/\r\n?/g, '\n').split('\n').map(expandIndent);
    const { nodes } = parseBlocks(collectDefinitions(lines, defs), 0, defs);
    const fragment = document.createDocumentFragment();
    for (const node of nodes) fragment.append(node);
    fragment.normalize();
    return fragment;
}
