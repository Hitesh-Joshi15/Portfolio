// Line, word and character diffs built on Myers' O(ND) algorithm in its linear-space
// "middle snake" form. A work budget keeps pathological inputs from running away.

export const EQ = 0;
export const DEL = 1;
export const INS = 2;

const BUDGET = 40_000_000;
const MAX_TOKEN_CHARS = 1_000_000;
const MAX_TOKEN_OPS = 40_000;
const CONTEXT = 3;
const WS = /^\s+$/;
const WORDS = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu;

// An op is [type, aStart, bStart, length]; DEL and INS keep the other side's pointer.
function push(out, type, a, b, n) {
    const last = out[out.length - 1];
    if (last && last[0] === type && a === last[1] + (type === INS ? 0 : last[3]) && b === last[2] + (type === DEL ? 0 : last[3])) {
        last[3] += n;
        return;
    }
    out.push([type, a, b, n]);
}

// Collapses each changed region into one deletion followed by one insertion.
function tidy(ops) {
    const out = [];
    let i = 0;
    while (i < ops.length) {
        if (ops[i][0] === EQ) {
            out.push(ops[i++]);
            continue;
        }
        const aStart = ops[i][1];
        const bStart = ops[i][2];
        let dels = 0;
        let inss = 0;
        while (i < ops.length && ops[i][0] !== EQ) {
            if (ops[i][0] === DEL) dels += ops[i][3];
            else inss += ops[i][3];
            i++;
        }
        if (dels) out.push([DEL, aStart, bStart, dels]);
        if (inss) out.push([INS, aStart + dels, bStart, inss]);
    }
    return out;
}

// Finds a point on an optimal path by searching forwards and backwards at once.
function bisect(a, aLo, aHi, b, bLo, bHi, state) {
    const n = aHi - aLo;
    const m = bHi - bLo;
    const maxD = Math.ceil((n + m) / 2);
    const offset = maxD;
    const size = 2 * maxD + 2;
    const fwd = new Int32Array(size).fill(-1);
    const rev = new Int32Array(size).fill(-1);
    fwd[offset + 1] = 0;
    rev[offset + 1] = 0;
    const delta = n - m;
    const oddDelta = delta % 2 !== 0;
    let fStart = 0;
    let fEnd = 0;
    let rStart = 0;
    let rEnd = 0;
    for (let d = 0; d < maxD; d++) {
        state.spent += 2 * d + 2;
        if (state.spent > state.budget) {
            state.exhausted = true;
            return null;
        }
        for (let k = -d + fStart; k <= d - fEnd; k += 2) {
            const at = offset + k;
            let x = k === -d || (k !== d && fwd[at - 1] < fwd[at + 1]) ? fwd[at + 1] : fwd[at - 1] + 1;
            let y = x - k;
            const from = x;
            while (x < n && y < m && a[aLo + x] === b[bLo + y]) {
                x++;
                y++;
            }
            state.spent += x - from;
            fwd[at] = x;
            if (x > n) fEnd += 2;
            else if (y > m) fStart += 2;
            else if (oddDelta) {
                const other = offset + delta - k;
                if (other >= 0 && other < size && rev[other] !== -1 && x >= n - rev[other]) {
                    return [aLo + x, bLo + y];
                }
            }
        }
        for (let k = -d + rStart; k <= d - rEnd; k += 2) {
            const at = offset + k;
            let x = k === -d || (k !== d && rev[at - 1] < rev[at + 1]) ? rev[at + 1] : rev[at - 1] + 1;
            let y = x - k;
            const from = x;
            while (x < n && y < m && a[aHi - 1 - x] === b[bHi - 1 - y]) {
                x++;
                y++;
            }
            state.spent += x - from;
            rev[at] = x;
            if (x > n) rEnd += 2;
            else if (y > m) rStart += 2;
            else if (!oddDelta) {
                const other = offset + delta - k;
                if (other >= 0 && other < size && fwd[other] !== -1) {
                    const fx = fwd[other];
                    if (fx >= n - x) return [aLo + fx, bLo + fx - (other - offset)];
                }
            }
        }
    }
    return null;
}

function solve(a, aLo, aHi, b, bLo, bHi, state, out) {
    let head = 0;
    while (aLo + head < aHi && bLo + head < bHi && a[aLo + head] === b[bLo + head]) head++;
    if (head) push(out, EQ, aLo, bLo, head);
    aLo += head;
    bLo += head;
    let tail = 0;
    while (aHi - tail > aLo && bHi - tail > bLo && a[aHi - tail - 1] === b[bHi - tail - 1]) tail++;
    aHi -= tail;
    bHi -= tail;
    if (aLo < aHi || bLo < bHi) {
        const bothSides = aLo < aHi && bLo < bHi;
        let split = bothSides ? bisect(a, aLo, aHi, b, bLo, bHi, state) : null;
        if (split && ((split[0] === aLo && split[1] === bLo) || (split[0] === aHi && split[1] === bHi))) split = null;
        if (split) {
            solve(a, aLo, split[0], b, bLo, split[1], state, out);
            solve(a, split[0], aHi, b, split[1], bHi, state, out);
        } else {
            if (aLo < aHi) push(out, DEL, aLo, bLo, aHi - aLo);
            if (bLo < bHi) push(out, INS, aHi, bLo, bHi - bLo);
        }
    }
    if (tail) push(out, EQ, aHi, bHi, tail);
}

// Diffs two Int32Arrays of token ids. `exhausted` means part of the result was left unmatched.
export function diffSeq(a, b, budget = BUDGET) {
    const state = { spent: 0, budget, exhausted: false };
    const out = [];
    solve(a, 0, a.length, b, 0, b.length, state, out);
    return { ops: tidy(out), exhausted: state.exhausted };
}

function splitLines(text) {
    if (text === '') return [];
    const lines = text.split('\n');
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    return lines;
}

function interner() {
    const ids = new Map();
    return (key) => {
        let id = ids.get(key);
        if (id === undefined) {
            id = ids.size;
            ids.set(key, id);
        }
        return id;
    };
}

function diffLines(aLines, bLines, options) {
    const intern = interner();
    const keyOf = (line) => {
        let key = line;
        if (options.ignoreWs) key = key.trim().replace(/\s+/g, ' ');
        if (options.ignoreCase) key = key.toLowerCase();
        return key;
    };
    // Skipped (blank) lines stay out of the comparison but are kept for display.
    const sequence = (lines) => {
        const index = [];
        const keys = [];
        lines.forEach((line, i) => {
            if (options.ignoreBlank && line.trim() === '') return;
            index.push(i);
            keys.push(intern(keyOf(line)));
        });
        return { index, keys: Int32Array.from(keys) };
    };
    const left = sequence(aLines);
    const right = sequence(bLines);
    const { ops, exhausted } = diffSeq(left.keys, right.keys);

    const rows = [];
    let ai = 0;
    let bi = 0;
    const skipTo = (aTo, bTo) => {
        while (ai < aTo && bi < bTo) rows.push(EQ, ai++, bi++);
        while (ai < aTo) rows.push(EQ, ai++, -1);
        while (bi < bTo) rows.push(EQ, -1, bi++);
    };
    for (const [type, aPos, bPos, n] of ops) {
        for (let k = 0; k < n; k++) {
            if (type === EQ) {
                const a = left.index[aPos + k];
                const b = right.index[bPos + k];
                skipTo(a, b);
                rows.push(EQ, a, b);
                ai = a + 1;
                bi = b + 1;
            } else if (type === DEL) {
                const a = left.index[aPos + k];
                skipTo(a, bi);
                rows.push(DEL, a, -1);
                ai = a + 1;
            } else {
                const b = right.index[bPos + k];
                skipTo(ai, b);
                rows.push(INS, -1, b);
                bi = b + 1;
            }
        }
    }
    skipTo(aLines.length, bLines.length);

    const out = Int32Array.from(rows);
    const stats = { added: 0, removed: 0, unchanged: 0, unit: 'lines' };
    for (let i = 0; i < out.length; i += 3) {
        if (out[i] === DEL) stats.removed++;
        else if (out[i] === INS) stats.added++;
        else if (out[i + 1] >= 0 && out[i + 2] >= 0) stats.unchanged++;
    }
    return { rows: out, stats, exhausted, unified: unifiedDiff(out, aLines, bLines) };
}

function unifiedDiff(rows, aLines, bLines) {
    const count = rows.length / 3;
    const changed = [];
    for (let i = 0; i < count; i++) if (rows[i * 3] !== EQ) changed.push(i);
    if (!changed.length) return '';

    // Running line numbers; ignored blank lines count as context on both sides.
    const aNo = new Int32Array(count + 1);
    const bNo = new Int32Array(count + 1);
    aNo[0] = 1;
    bNo[0] = 1;
    for (let i = 0; i < count; i++) {
        aNo[i + 1] = aNo[i] + (rows[i * 3] === INS ? 0 : 1);
        bNo[i + 1] = bNo[i] + (rows[i * 3] === DEL ? 0 : 1);
    }

    const out = ['--- original', '+++ changed'];
    let i = 0;
    while (i < changed.length) {
        const start = Math.max(0, changed[i] - CONTEXT);
        let end = Math.min(count, changed[i] + CONTEXT + 1);
        let j = i + 1;
        while (j < changed.length && changed[j] - CONTEXT <= end) {
            end = Math.min(count, changed[j] + CONTEXT + 1);
            j++;
        }
        const aCount = aNo[end] - aNo[start];
        const bCount = bNo[end] - bNo[start];
        out.push(`@@ -${aCount ? aNo[start] : aNo[start] - 1},${aCount} +${bCount ? bNo[start] : bNo[start] - 1},${bCount} @@`);
        for (let r = start; r < end; r++) {
            const type = rows[r * 3];
            const a = rows[r * 3 + 1];
            const b = rows[r * 3 + 2];
            if (type === DEL) out.push(`-${aLines[a]}`);
            else if (type === INS) out.push(`+${bLines[b]}`);
            else out.push(` ${a >= 0 ? aLines[a] : bLines[b]}`);
        }
        i = j;
    }
    return `${out.join('\n')}\n`;
}

function tokenize(text, mode, ignoreWs) {
    if (mode === 'word') return text.match(WORDS) || [];
    return text.match(ignoreWs ? /\s+|[\s\S]/gu : /[\s\S]/gu) || [];
}

function diffTokens(a, b, mode, options) {
    const aToks = tokenize(a, mode, options.ignoreWs);
    const bToks = tokenize(b, mode, options.ignoreWs);
    const intern = interner();
    const keys = (toks) => {
        const out = new Int32Array(toks.length);
        for (let i = 0; i < toks.length; i++) {
            let key = toks[i];
            if (options.ignoreWs && WS.test(key)) key = ' ';
            if (options.ignoreCase) key = key.toLowerCase();
            out[i] = intern(key);
        }
        return out;
    };
    const { ops, exhausted } = diffSeq(keys(aToks), keys(bToks));

    // Words are counted without the whitespace between them.
    const count = (toks, from, n) => {
        if (mode !== 'word') return n;
        let total = 0;
        for (let i = from; i < from + n; i++) if (!WS.test(toks[i])) total++;
        return total;
    };
    const stats = { added: 0, removed: 0, unchanged: 0, unit: mode === 'word' ? 'words' : 'characters' };
    const segs = ops.map(([type, aPos, bPos, n]) => {
        if (type === EQ) {
            stats.unchanged += count(aToks, aPos, n);
            return [EQ, aToks.slice(aPos, aPos + n).join(''), bToks.slice(bPos, bPos + n).join('')];
        }
        if (type === DEL) {
            stats.removed += count(aToks, aPos, n);
            return [DEL, aToks.slice(aPos, aPos + n).join('')];
        }
        stats.added += count(bToks, bPos, n);
        return [INS, bToks.slice(bPos, bPos + n).join('')];
    });
    return { segs, stats, exhausted };
}

// Returns everything the page needs to draw the comparison and to export it.
export function compare(aText, bText, { mode = 'line', ignoreCase = false, ignoreWs = false, ignoreBlank = false } = {}) {
    const a = aText.replace(/\r\n?/g, '\n');
    const b = bText.replace(/\r\n?/g, '\n');
    if (a === b) {
        return { mode, same: true, empty: a === '', stats: { added: 0, removed: 0, unchanged: 0, unit: 'lines' }, unified: '', notice: '' };
    }
    const options = { ignoreCase, ignoreWs, ignoreBlank: ignoreBlank && mode === 'line' };
    const aLines = splitLines(a);
    const bLines = splitLines(b);
    const lines = diffLines(aLines, bLines, options);
    let notice = lines.exhausted ? 'These texts are very different, so some changes are shown as whole blocks.' : '';

    if (mode !== 'line') {
        const unit = mode === 'word' ? 'word' : 'character';
        if (a.length + b.length > MAX_TOKEN_CHARS) {
            notice = `This input is large, so lines are compared instead of ${unit}s.`;
        } else {
            const tokens = diffTokens(a, b, mode, options);
            if (tokens.exhausted || tokens.segs.length > MAX_TOKEN_OPS) {
                notice = `These texts differ too much for a ${unit}-level comparison, so lines are compared instead.`;
            } else {
                return {
                    mode,
                    same: tokens.stats.added + tokens.stats.removed === 0,
                    empty: false,
                    stats: tokens.stats,
                    segs: tokens.segs,
                    unified: lines.unified,
                    notice: '',
                };
            }
        }
    }
    return {
        mode: 'line',
        same: lines.stats.added + lines.stats.removed === 0,
        empty: false,
        stats: lines.stats,
        rows: lines.rows,
        aLines,
        bLines,
        unified: lines.unified,
        notice,
    };
}
