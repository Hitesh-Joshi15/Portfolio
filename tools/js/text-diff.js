import { initPage, setStatus, copyText, downloadBlob, formatBytes, setupDropzone } from './common.js';
import { compare, EQ, DEL, INS } from './text-diff-core.js';

initPage();

const MAX_FILE = 2 * 1024 * 1024;
const SMALL_INPUT = 20000;
const CONTEXT = 3;
const MIN_FOLD = 4;
const FOLD_STEP = 1000;
const BATCH = 3000;

const SAMPLE_A = [
    'The quick brown fox',
    'jumps over the lazy dog.',
    '',
    'Pack my box with five dozen liquor jugs.',
    'How vexingly quick daft zebras jump!',
    'Sphinx of black quartz, judge my vow.',
].join('\n');
const SAMPLE_B = [
    'The quick brown fox',
    'leaps over the lazy dog.',
    '',
    'Pack my box with six dozen liquor jugs.',
    'How vexingly quick daft zebras jump!',
    '',
    'Sphinx of black quartz, judge my vow!',
    'The five boxing wizards jump quickly.',
].join('\n');

const $ = (id) => document.getElementById(id);
const textA = $('textA');
const textB = $('textB');
const modeSelect = $('mode');
const ignoreCase = $('ignoreCase');
const ignoreWs = $('ignoreWs');
const ignoreBlank = $('ignoreBlank');
const showAll = $('showAll');
const statsBox = $('stats');
const status = $('status');
const scroll = $('scroll');
const copyBtn = $('copy');
const downloadBtn = $('download');

const fmt = (n) => n.toLocaleString();

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

let view = matchMedia('(max-width: 640px)').matches ? 'inline' : 'side';
let current = null;
let renderId = 0;

/* ---------- Comparison (worker for big inputs) ---------- */

let worker = null;
let workerFailed = typeof Worker === 'undefined';
let jobId = 0;
let timer = 0;
let slowTimer = 0;

function readOptions() {
    return {
        mode: modeSelect.value,
        ignoreCase: ignoreCase.checked,
        ignoreWs: ignoreWs.checked,
        ignoreBlank: ignoreBlank.checked,
    };
}

function stopWorker() {
    worker?.terminate();
    worker = null;
}

function schedule(delay = 250) {
    clearTimeout(timer);
    timer = setTimeout(run, delay);
}

function run() {
    clearTimeout(timer);
    clearTimeout(slowTimer);
    stopWorker();
    const job = { id: ++jobId, a: textA.value, b: textB.value, options: readOptions() };

    if (workerFailed || job.a.length + job.b.length < SMALL_INPUT) {
        finish(compare(job.a, job.b, job.options));
        return;
    }
    try {
        worker = new Worker(new URL('./text-diff-worker.js', import.meta.url), { type: 'module' });
    } catch {
        workerFailed = true;
        run();
        return;
    }
    worker.onmessage = ({ data }) => {
        if (data.id !== jobId) return;
        clearTimeout(slowTimer);
        if (data.error) setStatus(status, `Could not compare these texts: ${data.error}`, 'error');
        else finish(data.result);
    };
    worker.onerror = () => {
        workerFailed = true;
        run();
    };
    slowTimer = setTimeout(() => setStatus(status, 'Comparing\u2026'), 200);
    worker.postMessage(job);
}

function finish(result) {
    current = result;
    statsBox.replaceChildren();
    if (!result.empty) {
        const { added, removed, unchanged } = result.stats;
        statsBox.append(
            el('span', 'td-stat td-stat-add', `+${fmt(added)} added`),
            el('span', 'td-stat td-stat-del', `\u2212${fmt(removed)} removed`),
            el('span', 'td-stat', `${fmt(unchanged)} unchanged`),
        );
    }
    copyBtn.disabled = downloadBtn.disabled = !result.unified;

    if (result.empty) {
        setStatus(status, 'Paste or type text on both sides, or drop files, to compare them.');
    } else if (result.same) {
        setStatus(status, 'No differences found.', 'ok');
    } else {
        const { added, removed, unchanged, unit } = result.stats;
        const summary = `Compared by ${unit}: ${fmt(added)} added, ${fmt(removed)} removed, ${fmt(unchanged)} unchanged.`;
        setStatus(status, result.notice ? `${summary} ${result.notice}` : summary);
    }
    render();
}

/* ---------- Rendering ---------- */

// Runs step(from, to) over [0, total) in short slices so large diffs never block the page.
function pump(token, total, step, done) {
    let index = 0;
    const tick = () => {
        if (token !== renderId) return;
        const deadline = performance.now() + 12;
        do {
            const to = Math.min(total, index + 200);
            step(index, to);
            index = to;
        } while (index < total && performance.now() < deadline);
        if (index < total) setTimeout(tick, 0);
        else done?.();
    };
    tick();
}

function render() {
    const token = ++renderId;
    scroll.replaceChildren();
    const result = current;
    scroll.hidden = !result || result.same;
    if (scroll.hidden) return;
    scroll.classList.toggle('is-plain', result.mode !== 'line');
    if (result.mode === 'line') renderLines(result, token);
    else renderSegments(result, token);
}

function renderSegments(result, token) {
    const side = view === 'side';
    const left = el('div', 'td-text');
    const right = side ? el('div', 'td-text') : left;
    const mark = (tag, text) => el(tag, '', text);
    if (side) {
        const column = (title, body) => {
            const wrap = el('div', 'td-col');
            wrap.append(el('div', 'td-col-title', title), body);
            return wrap;
        };
        const grid = el('div', 'td-two');
        grid.append(column('Original', left), column('Changed', right));
        scroll.append(grid);
    } else {
        left.classList.add('td-single');
        scroll.append(left);
    }
    const segs = result.segs;
    pump(token, segs.length, (from, to) => {
        for (let i = from; i < to; i++) {
            const seg = segs[i];
            if (seg[0] === EQ) {
                if (side) {
                    left.append(seg[1]);
                    right.append(seg[2]);
                } else {
                    left.append(seg[2]);
                }
            } else if (seg[0] === DEL) {
                left.append(mark('del', seg[1]));
            } else {
                right.append(mark('ins', seg[1]));
            }
        }
    });
}

// Turns diff rows into display entries; side by side pairs removed lines with added ones.
function buildEntries(rows, side) {
    const entries = [];
    const count = rows.length / 3;
    let i = 0;
    while (i < count) {
        const type = rows[i * 3];
        if (type === EQ || !side) {
            entries.push({ eq: type === EQ, a: rows[i * 3 + 1], b: rows[i * 3 + 2] });
            i++;
            continue;
        }
        const removed = [];
        const added = [];
        while (i < count && rows[i * 3] !== EQ) {
            if (rows[i * 3] === DEL) removed.push(rows[i * 3 + 1]);
            else added.push(rows[i * 3 + 2]);
            i++;
        }
        for (let k = 0; k < Math.max(removed.length, added.length); k++) {
            entries.push({ eq: false, a: k < removed.length ? removed[k] : -1, b: k < added.length ? added[k] : -1 });
        }
    }
    return entries;
}

// Long runs of unchanged lines become a single "show" row.
function collapse(entries) {
    const items = [];
    let i = 0;
    while (i < entries.length) {
        if (!entries[i].eq) {
            items.push(entries[i++]);
            continue;
        }
        let j = i;
        while (j < entries.length && entries[j].eq) j++;
        const head = i === 0 ? 0 : CONTEXT;
        const tail = j === entries.length ? 0 : CONTEXT;
        if (j - i - head - tail >= MIN_FOLD) {
            items.push(...entries.slice(i, i + head), { hidden: entries.slice(i + head, j - tail) }, ...entries.slice(j - tail, j));
        } else {
            items.push(...entries.slice(i, j));
        }
        i = j;
    }
    return items;
}

function renderLines(result, token) {
    const side = view === 'side';
    const { aLines, bLines } = result;
    const items = showAll.checked ? buildEntries(result.rows, side) : collapse(buildEntries(result.rows, side));

    const table = el('table', `td-table ${side ? 'td-side' : 'td-inline'}`);
    table.setAttribute('aria-label', 'Line differences');
    const cols = el('colgroup');
    (side ? ['td-c-num', '', 'td-c-num', ''] : ['td-c-num', 'td-c-num', 'td-c-sign', '']).forEach(cls => cols.append(el('col', cls)));
    const body = el('tbody');
    table.append(cols, body);
    scroll.append(table);

    const cell = (cls, text) => el('td', cls, text);
    const entryRow = ({ eq, a, b }) => {
        const row = el('tr');
        if (side) {
            const left = a < 0 ? ' td-empty' : eq ? '' : ' td-del';
            const right = b < 0 ? ' td-empty' : eq ? '' : ' td-add';
            row.append(
                cell(`td-num${left}`, a >= 0 ? String(a + 1) : ''),
                cell(left.trim(), a >= 0 ? aLines[a] : ''),
                cell(`td-num${right}`, b >= 0 ? String(b + 1) : ''),
                cell(right.trim(), b >= 0 ? bLines[b] : ''),
            );
        } else {
            const tone = eq ? '' : a >= 0 ? ' td-del' : ' td-add';
            const text = eq ? (b >= 0 ? bLines[b] : aLines[a]) : a >= 0 ? aLines[a] : bLines[b];
            row.append(
                cell(`td-num${tone}`, a >= 0 ? String(a + 1) : ''),
                cell(`td-num${tone}`, b >= 0 ? String(b + 1) : ''),
                cell(`td-sign${tone}`, eq ? '' : a >= 0 ? '\u2212' : '+'),
                cell(tone.trim(), text),
            );
        }
        return row;
    };

    const buttonRow = (label, onClick) => {
        const row = el('tr', 'td-fold');
        const td = el('td');
        td.colSpan = 4;
        const button = el('button', 't-btn small', label);
        button.type = 'button';
        button.addEventListener('click', () => onClick(row));
        td.append(button);
        row.append(td);
        return row;
    };
    const foldRow = (hidden) => buttonRow(`Show ${fmt(hidden.length)} unchanged ${hidden.length === 1 ? 'line' : 'lines'}`, (row) => {
        const fragment = document.createDocumentFragment();
        hidden.slice(0, FOLD_STEP).forEach(entry => fragment.append(entryRow(entry)));
        if (hidden.length > FOLD_STEP) fragment.append(foldRow(hidden.slice(FOLD_STEP)));
        const first = fragment.firstElementChild;
        row.replaceWith(fragment);
        first.tabIndex = -1;
        first.focus({ preventScroll: true });
    });

    let next = 0;
    const renderBatch = () => {
        const from = next;
        const to = Math.min(items.length, from + BATCH);
        next = to;
        pump(token, to - from, (start, end) => {
            for (let i = from + start; i < from + end; i++) {
                body.append(items[i].hidden ? foldRow(items[i].hidden) : entryRow(items[i]));
            }
        }, () => {
            if (next < items.length) {
                body.append(buttonRow(`Show the next ${fmt(Math.min(BATCH, items.length - next))} rows (${fmt(items.length - next)} remaining)`, (row) => {
                    row.remove();
                    renderBatch();
                }));
            }
        });
    };
    renderBatch();
}

/* ---------- Inputs ---------- */

function updateMeta() {
    for (const [box, id] of [[textA, 'metaA'], [textB, 'metaB']]) {
        const value = box.value;
        $(id).textContent = value ? `${fmt(value.split('\n').length)} lines, ${fmt(value.length)} characters` : 'Empty';
    }
}

function syncOptions() {
    const lines = modeSelect.value === 'line';
    ignoreBlank.disabled = !lines;
    showAll.disabled = !lines;
}

async function loadFile(box, file) {
    if (file.size > MAX_FILE) {
        setStatus(status, `${file.name} is ${formatBytes(file.size)}. Files up to ${formatBytes(MAX_FILE)} are supported.`, 'error');
        return;
    }
    const text = await file.text();
    if (text.includes('\u0000')) {
        setStatus(status, `${file.name} does not look like a text file.`, 'error');
        return;
    }
    box.value = text;
    updateMeta();
    run();
}

for (const [pane, box] of [[$('paneA'), textA], [$('paneB'), textB]]) {
    setupDropzone(pane, { onFiles: ([file]) => loadFile(box, file) });
    pane.querySelector('[data-open]').addEventListener('click', () => pane.querySelector('input[type="file"]').click());
    box.addEventListener('input', () => {
        updateMeta();
        schedule();
    });
}

[modeSelect, ignoreCase, ignoreWs, ignoreBlank].forEach(control => control.addEventListener('change', () => {
    syncOptions();
    run();
}));
showAll.addEventListener('change', render);

const chips = document.querySelectorAll('[data-view]');
const syncChips = () => chips.forEach(chip => chip.setAttribute('aria-pressed', String(chip.dataset.view === view)));
chips.forEach(chip => chip.addEventListener('click', () => {
    view = chip.dataset.view;
    syncChips();
    render();
}));

$('swap').addEventListener('click', () => {
    [textA.value, textB.value] = [textB.value, textA.value];
    updateMeta();
    run();
});
$('sample').addEventListener('click', () => {
    textA.value = SAMPLE_A;
    textB.value = SAMPLE_B;
    updateMeta();
    run();
});
$('clear').addEventListener('click', () => {
    textA.value = textB.value = '';
    updateMeta();
    run();
    textA.focus();
});
copyBtn.addEventListener('click', () => copyText(current.unified, copyBtn));
downloadBtn.addEventListener('click', () => downloadBlob(new Blob([current.unified], { type: 'text/plain' }), 'changes.diff'));

syncChips();
syncOptions();
run();
