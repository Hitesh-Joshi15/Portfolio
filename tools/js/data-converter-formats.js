// Parsing and formatting helpers for the data converter. Pure functions, no DOM.

export class ConvertError extends Error {
    constructor(message, { offset = null, line = null, column = null } = {}) {
        super(message);
        Object.assign(this, { offset, line, column });
    }
}

export function locate(text, offset) {
    const before = text.slice(0, offset).split('\n');
    return { line: before.length, column: before[before.length - 1].length + 1 };
}

const failAt = (text, offset, message) => {
    throw new ConvertError(message, { offset, ...locate(text, offset) });
};

// Defines an own property so keys such as "__proto__" can never touch a prototype.
function put(target, key, value) {
    Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/* ---------- JSON ---------- */

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const WHOLE_NUMBER = new RegExp(`^${NUMBER.source}$`);

// Browsers word JSON errors differently (and often omit the position), so a small
// scanner finds the exact offset of the first problem.
function findJsonError(text) {
    let i = 0;
    const fail = (message) => { throw { offset: i, message }; };
    const found = () => (i < text.length ? JSON.stringify(text[i]) : 'the end of the input');
    const space = () => { while (i < text.length && ' \t\n\r'.includes(text[i])) i++; };
    const word = (literal) => {
        if (!text.startsWith(literal, i)) fail(`unexpected ${found()}`);
        i += literal.length;
    };
    const string = () => {
        for (i++; i < text.length && text[i] !== '"'; i++) {
            if (text[i] === '\\') {
                i++;
                const valid = text[i] === 'u' ? /^[0-9a-fA-F]{4}/.test(text.slice(i + 1, i + 5)) : '"\\/bfnrt'.includes(text[i] ?? ' ');
                if (!valid) fail('invalid escape sequence');
            } else if (text[i] < ' ') {
                fail('line breaks inside strings must be written as \\n');
            }
        }
        if (i >= text.length) fail('unterminated string');
        i++;
    };
    const list = (close, item) => {
        i++;
        space();
        if (text[i] === close) { i++; return; }
        for (;;) {
            space();
            if (text[i] === close) fail(`trailing comma before "${close}"`);
            item();
            space();
            if (text[i] === close) { i++; return; }
            if (text[i] !== ',') fail(`expected "," or "${close}", found ${found()}`);
            i++;
        }
    };
    const value = () => {
        space();
        const ch = text[i];
        if (ch === '{') {
            list('}', () => {
                if (text[i] !== '"') fail(`object keys must be "quoted" strings, found ${found()}`);
                string();
                space();
                if (text[i] !== ':') fail(`expected ":" after the key, found ${found()}`);
                i++;
                value();
            });
        } else if (ch === '[') list(']', value);
        else if (ch === '"') string();
        else if (ch === 't') word('true');
        else if (ch === 'f') word('false');
        else if (ch === 'n') word('null');
        else {
            NUMBER.lastIndex = i;
            const number = NUMBER.exec(text);
            if (!number) fail(ch === "'" ? 'strings must use double quotes' : `unexpected ${found()}`);
            i += number[0].length;
        }
    };
    try {
        value();
        space();
        if (i < text.length) fail(`unexpected ${found()} after the end of the JSON`);
    } catch (error) {
        return 'offset' in error ? error : null;
    }
    return null;
}

export function parseJson(text) {
    try {
        return JSON.parse(text);
    } catch (error) {
        const found = findJsonError(text);
        if (found) failAt(text, found.offset, found.message);
        throw new ConvertError(error.message);
    }
}

/* ---------- Format and delimiter detection ---------- */

export function detectFormat(text) {
    const trimmed = text.trimStart();
    if (/^[[{]/.test(trimmed)) return 'json';
    const first = /^[ \t]*([^\s#].*)$/m.exec(trimmed)?.[1] ?? '';
    return /^(---|%YAML|- )/.test(first) || /^[^\s,;|"'#][^,;|"':]*:(\s|$)/.test(first) ? 'yaml' : 'csv';
}

const DELIMITERS = [',', ';', '\t', '|'];

// Picks the delimiter that appears the same number of times on most of the first lines.
export function detectDelimiter(text) {
    const counts = DELIMITERS.map(() => [0]);
    let quoted = false;
    for (let i = 0, lines = 0; i < text.length && lines < 10; i++) {
        const ch = text[i];
        if (ch === '"') quoted = !quoted;
        else if (quoted) continue;
        else if (ch === '\n') {
            lines++;
            for (const perLine of counts) perLine.push(0);
        } else {
            const k = DELIMITERS.indexOf(ch);
            if (k >= 0) counts[k][counts[k].length - 1]++;
        }
    }
    let best = ',';
    let bestScore = 0;
    DELIMITERS.forEach((delimiter, k) => {
        const used = counts[k].filter(Boolean);
        if (!used.length) return;
        const frequency = new Map();
        for (const count of used) frequency.set(count, (frequency.get(count) ?? 0) + 1);
        const [mode, lines] = [...frequency].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
        const score = lines * 1000 + mode;
        if (score > bestScore) [best, bestScore] = [delimiter, score];
    });
    return best;
}

/* ---------- CSV (RFC 4180) ---------- */

// Returns the rows plus the offset where each row starts, so callers can report line numbers.
export function parseCsv(text, delimiter) {
    const rows = [];
    const starts = [];
    let row = [];
    let field = '';
    let rowStart = 0;
    let atFieldStart = true;
    let quoteOpenedAt = -1;
    const endRow = (next) => {
        if (row.length || field !== '') {
            row.push(field);
            rows.push(row);
            starts.push(rowStart);
        }
        row = [];
        field = '';
        atFieldStart = true;
        rowStart = next;
    };
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoteOpenedAt >= 0) {
            if (ch !== '"') field += ch;
            else if (text[i + 1] === '"') { field += '"'; i++; }
            else quoteOpenedAt = -1;
        } else if (ch === '"' && atFieldStart) {
            quoteOpenedAt = i;
            atFieldStart = false;
        } else if (ch === delimiter) {
            row.push(field);
            field = '';
            atFieldStart = true;
        } else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            endRow(i + 1);
        } else {
            field += ch;
            atFieldStart = false;
        }
    }
    if (quoteOpenedAt >= 0) failAt(text, quoteOpenedAt, 'a quoted field is never closed (missing closing ")');
    endRow(text.length);
    return { rows, starts };
}

export function formatCsv(rows, delimiter) {
    const quote = cell => (cell.includes(delimiter) || /["\r\n]|^\s|\s$/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);
    return rows
        .map(row => row.map(cell => (row.length === 1 && cell === '' ? '""' : quote(cell))).join(delimiter))
        .join('\n');
}

/* ---------- Tables <-> data ---------- */

// Only values that survive a round trip are converted, so ZIP codes (01234) and long IDs stay text.
export function inferValue(text) {
    const trimmed = text.trim();
    if (/^(true|false)$/i.test(trimmed)) return trimmed.toLowerCase() === 'true';
    if (trimmed === 'null') return null;
    if (WHOLE_NUMBER.test(trimmed)) {
        const digits = trimmed.replace(/[eE].*$/, '').replace(/\D/g, '').replace(/^0+/, '');
        if (digits.length <= 15) return Number(trimmed);
    } else if (/^\{[\s\S]*\}$|^\[[\s\S]*\]$/.test(trimmed)) {
        try { return JSON.parse(trimmed); } catch { /* not JSON, keep as text */ }
    }
    return text;
}

function uniqueNames(head) {
    const used = new Set();
    return head.map((name, index) => {
        const base = name.trim() || `column${index + 1}`;
        let unique = base;
        for (let n = 2; used.has(unique); n++) unique = `${base}_${n}`;
        used.add(unique);
        return unique;
    });
}

function setPath(target, path, value) {
    const keys = path.split('.');
    let node = target;
    keys.forEach((key, index) => {
        if (index === keys.length - 1) return put(node, key, value);
        const existing = Object.hasOwn(node, key) ? node[key] : undefined;
        if (existing === null || typeof existing !== 'object') {
            put(node, key, /^\d+$/.test(keys[index + 1]) ? [] : Object.create(null));
        }
        node = node[key];
    });
}

// badRows lists the indexes (into rows) whose field count differs from the header.
export function rowsToData(rows, { header, infer, unflatten }) {
    const convert = infer ? inferValue : cell => cell;
    if (!header) return { data: rows.map(row => row.map(convert)), badRows: [] };
    const [head = [], ...body] = rows;
    const names = uniqueNames(head);
    const badRows = [];
    const data = body.map((row, index) => {
        if (row.length !== names.length) badRows.push(index + 1);
        const record = Object.create(null);
        for (let col = 0; col < Math.max(row.length, names.length); col++) {
            const name = names[col] ?? `column${col + 1}`;
            const value = convert(row[col] ?? '');
            if (unflatten && name.includes('.')) setPath(record, name, value);
            else put(record, name, value);
        }
        return record;
    });
    return { data, badRows };
}

function flattenObject(value, prefix = '', out = Object.create(null)) {
    for (const [key, child] of Object.entries(value)) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (child && typeof child === 'object' && Object.keys(child).length) flattenObject(child, path, out);
        else put(out, path, child);
    }
    return out;
}

const cellText = value => (value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value));

export function dataToRows(data, { header, flatten }) {
    const items = Array.isArray(data) ? data : [data];
    if (items.length && items.every(Array.isArray)) return items.map(row => row.map(cellText));
    const records = items.map(item => (isObject(item) ? item : { value: item }));
    const flat = flatten ? records.map(record => flattenObject(record)) : records;
    const columns = new Set();
    for (const record of flat) for (const key of Object.keys(record)) columns.add(key);
    const names = [...columns];
    const body = flat.map(record => names.map(name => cellText(record[name])));
    return header ? [names, ...body] : body;
}
