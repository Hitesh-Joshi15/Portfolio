import { initPage, setStatus, setupDropzone, setupTabs, downloadBlob, formatBytes, baseName, errorMessage } from './common.js';
import {
    decodeBytes, parseSubtitles, parseTime, formatTime, toSrt, toVtt, findIssues, shiftCues, syncCues,
    changeFrameRate, fixTiming, removeTags, removeSoundCues, removeEmptyCues, findReplace, mergeCues
} from './subtitle-tools-core.js';

initPage();

const $ = id => document.getElementById(id);
const PAGE_SIZE = 100;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_HISTORY = 20;
const FORMAT_NAMES = { srt: 'SRT', vtt: 'WebVTT' };
const SAMPLE = [
    '1', '00:00:01,000 --> 00:00:03,200', '<i>Welcome to the subtitle tools.</i>', '',
    '2', '00:00:03,000 --> 00:00:05,500', '[soft music]', 'Everything stays on your device.', '',
    '3', '00:00:06,000 --> 00:00:06,000', 'Try shifting, syncing or cleaning me up.', ''
].join('\n');

const status = $('status');
const loadStatus = $('loadStatus');
const exportStatus = $('exportStatus');
const rows = $('cueRows');
const state = { cues: [], name: 'subtitles', format: 'srt', source: null, second: null, page: 0, loaded: false };
let history = [];
let editing = false;

const plural = (count, word) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;
const snapshot = () => state.cues.map(cue => ({ ...cue }));
const lastPage = () => Math.max(0, Math.ceil(state.cues.length / PAGE_SIZE) - 1);
const endOfCues = cues => cues.reduce((latest, cue) => Math.max(latest, cue.end), 0);

function readSource(source) {
    const decoded = source.bytes
        ? decodeBytes(source.bytes, $('encoding').value)
        : { text: source.text, encoding: 'utf-8' };
    return { ...parseSubtitles(decoded.text), encoding: decoded.encoding, garbled: decoded.text.includes('\uFFFD') };
}

function describe(source, result) {
    const size = source.bytes ? `, ${formatBytes(source.bytes.length)}` : '';
    const warning = result.garbled ? ' Some characters could not be decoded, so try another encoding.' : '';
    return `${source.name}: ${plural(result.cues.length, 'cue')}, ${FORMAT_NAMES[result.format]}, read as ${result.encoding}${size}.${warning}`;
}

function prefillSync() {
    const first = formatTime(state.cues[0].start);
    const last = formatTime(state.cues.at(-1).start);
    [$('syncFrom1'), $('syncTo1')].forEach((input) => { input.value = first; });
    [$('syncFrom2'), $('syncTo2')].forEach((input) => { input.value = last; });
}

function openSource(source, rereading = false) {
    const result = readSource(source);
    if (!result.cues.length) {
        setStatus(loadStatus, `No subtitle cues were found in ${source.name}. Check that it is an SRT or WebVTT file, or try another encoding.`, 'error');
        return;
    }
    const discarded = rereading && history.length > 0;
    Object.assign(state, { cues: result.cues, name: baseName(source.name), format: result.format, source, page: 0, loaded: true });
    history = [];
    prefillSync();
    render();
    setStatus(loadStatus, `${describe(source, result)}${discarded ? ' Your edits were discarded.' : ''}`, result.garbled ? '' : 'ok');
    setStatus(status, '');
    setStatus(exportStatus, '');
}

async function loadFile(file, onLoaded) {
    if (file.size > MAX_FILE_BYTES) {
        setStatus(loadStatus, `${file.name} is larger than ${formatBytes(MAX_FILE_BYTES)}.`, 'error');
        return;
    }
    try {
        onLoaded({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    } catch (error) {
        setStatus(loadStatus, `Could not read ${file.name}: ${errorMessage(error)}`, 'error');
    }
}

function pushHistory() {
    history.push(snapshot());
    if (history.length > MAX_HISTORY) history.shift();
}

function undo() {
    const previous = history.pop();
    if (!previous) return;
    state.cues = previous;
    render();
    setStatus(status, 'Undid the last change.', 'ok');
}

// Applies a bulk change as one undo step.
function apply(cues, message) {
    pushHistory();
    state.cues = cues;
    render();
    setStatus(status, message, 'ok');
}

function run(operation) {
    try {
        operation();
    } catch (error) {
        setStatus(status, errorMessage(error), 'error');
    }
}

function readTime(id, label) {
    const value = parseTime($(id).value);
    if (value === null) throw new Error(`${label} must look like 00:01:23,450.`);
    return value;
}

function readNumber(id, label) {
    const input = $(id);
    const value = Number(input.value);
    if (!input.value.trim() || !Number.isFinite(value)) throw new Error(`Enter ${label} as a number.`);
    return Math.round(value);
}

/* ---------- Summary and table ---------- */

function refreshMeta() {
    const issues = findIssues(state.cues);
    const count = name => issues.filter(list => list.includes(name)).length;
    const parts = [['overlap', 'overlapping cue'], ['zero length', 'zero-length cue'], ['empty', 'empty cue']]
        .map(([name, label]) => [count(name), label])
        .filter(([total]) => total)
        .map(([total, label]) => plural(total, label));
    const ends = formatTime(endOfCues(state.cues)).slice(0, 8);
    $('summary').textContent = `${plural(state.cues.length, 'cue')}, ending at ${ends}, source format ${FORMAT_NAMES[state.format]}`;
    $('issues').textContent = parts.length ? `Found ${parts.join(', ')}. Clean up can fix these.` : 'No overlapping, zero-length or empty cues.';
    $('issues').classList.toggle('warn', parts.length > 0);
    for (const row of rows.children) row.querySelector('.st-flag').textContent = issues[Number(row.dataset.index)].join(', ');
}

function makeButton(action, icon, label) {
    const button = document.createElement('button');
    const glyph = document.createElement('i');
    button.type = 'button';
    button.className = 't-btn small';
    button.dataset.action = action;
    button.setAttribute('aria-label', label);
    button.title = label;
    glyph.className = `fas ${icon}`;
    glyph.setAttribute('aria-hidden', 'true');
    button.append(glyph);
    return button;
}

function makeField(tag, field, label) {
    const element = document.createElement(tag);
    element.dataset.field = field;
    element.setAttribute('aria-label', label);
    element.spellcheck = tag === 'textarea';
    return element;
}

function buildRow(cue, index) {
    const number = index + 1;
    const row = document.createElement('tr');
    const cells = ['st-num-cell', 'st-time-cell st-start-cell', 'st-time-cell st-end-cell', 'st-text-cell', 'st-actions-cell']
        .map((className) => {
            const cell = document.createElement('td');
            cell.className = className;
            row.append(cell);
            return cell;
        });
    const label = document.createElement('span');
    const flag = document.createElement('small');
    const start = makeField('input', 'start', `Start time of cue ${number}`);
    const end = makeField('input', 'end', `End time of cue ${number}`);
    const text = makeField('textarea', 'text', `Text of cue ${number}`);
    const actions = document.createElement('div');
    row.dataset.index = index;
    label.textContent = number;
    flag.className = 'st-flag';
    for (const [input, time] of [[start, cue.start], [end, cue.end]]) {
        input.type = 'text';
        input.className = 'st-time';
        input.value = formatTime(time);
        input.autocomplete = 'off';
    }
    text.value = cue.text;
    text.rows = Math.min(6, Math.max(2, cue.text.split('\n').length));
    actions.className = 'st-row-actions';
    actions.append(makeButton('insert', 'fa-plus', `Insert a cue below cue ${number}`), makeButton('delete', 'fa-trash', `Delete cue ${number}`));
    cells[0].append(label, flag);
    cells[1].append(start);
    cells[2].append(end);
    cells[3].append(text);
    cells[4].append(actions);
    return row;
}

function renderTable() {
    state.page = Math.min(state.page, lastPage());
    const first = state.page * PAGE_SIZE;
    const fragment = document.createDocumentFragment();
    state.cues.slice(first, first + PAGE_SIZE).forEach((cue, offset) => fragment.append(buildRow(cue, first + offset)));
    rows.replaceChildren(fragment);
    $('noCues').hidden = state.cues.length > 0;
    $('pager').hidden = state.cues.length <= PAGE_SIZE;
    $('pageInfo').textContent = `Cues ${(first + 1).toLocaleString()} to ${Math.min(first + PAGE_SIZE, state.cues.length).toLocaleString()} of ${state.cues.length.toLocaleString()}`;
    $('prevPage').disabled = state.page === 0;
    $('nextPage').disabled = state.page >= lastPage();
}

function render() {
    $('workspace').hidden = !state.loaded;
    renderTable();
    refreshMeta();
    document.querySelectorAll('.js-undo').forEach((button) => { button.disabled = history.length === 0; });
    $('downloadSrt').disabled = $('downloadVtt').disabled = state.cues.length === 0;
}

function focusCue(index) {
    state.page = Math.floor(index / PAGE_SIZE);
    render();
    rows.querySelector(`tr[data-index="${index}"] [data-field="text"]`)?.focus();
}

function insertCue(index) {
    const previous = state.cues[index - 1];
    const start = previous ? previous.end : 0;
    pushHistory();
    state.cues.splice(index, 0, { start, end: start + 2000, text: '', settings: '' });
    focusCue(index);
    setStatus(status, `Added cue ${index + 1}. Type its text and adjust the times.`, 'ok');
}

rows.addEventListener('input', (event) => {
    const { field } = event.target.dataset;
    if (!field) return;
    const index = Number(event.target.closest('tr').dataset.index);
    const value = field === 'text' ? event.target.value : parseTime(event.target.value);
    event.target.setAttribute('aria-invalid', String(value === null));
    if (value === null) return;
    if (!editing) {
        pushHistory();
        editing = true;
        document.querySelectorAll('.js-undo').forEach((button) => { button.disabled = false; });
    }
    state.cues[index][field] = value;
    refreshMeta();
});

rows.addEventListener('change', (event) => {
    const { field } = event.target.dataset;
    if (!field || field === 'text') return;
    const index = Number(event.target.closest('tr').dataset.index);
    if (event.target.getAttribute('aria-invalid') === 'true') {
        setStatus(status, `Cue ${index + 1}: times look like 00:01:23,450. Your change was not applied.`, 'error');
        event.target.removeAttribute('aria-invalid');
    }
    event.target.value = formatTime(state.cues[index][field]);
});

rows.addEventListener('focusout', () => { editing = false; });

rows.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const index = Number(button.closest('tr').dataset.index);
    if (button.dataset.action === 'insert') {
        insertCue(index + 1);
        return;
    }
    pushHistory();
    state.cues.splice(index, 1);
    render();
    (rows.querySelector(`tr[data-index="${index}"] [data-field="text"]`) ?? $('addCue')).focus();
    setStatus(status, `Deleted cue ${index + 1}.`, 'ok');
});

$('addCue').addEventListener('click', () => insertCue(state.cues.length));
$('prevPage').addEventListener('click', () => { state.page--; render(); });
$('nextPage').addEventListener('click', () => { state.page++; render(); });
document.querySelectorAll('.js-undo').forEach(button => button.addEventListener('click', undo));

/* ---------- Tools ---------- */

setupTabs($('toolTabs'));

// Retiming drops cues that end before 00:00:00; refuse changes that would drop all of them.
function applyRetimed(cues, message) {
    const dropped = state.cues.length - cues.length;
    if (!cues.length) throw new Error('That change would move every cue before 00:00:00, so nothing was changed.');
    const note = dropped ? ` ${plural(dropped, 'cue')} ended before 00:00:00 and ${dropped === 1 ? 'was' : 'were'} removed.` : '';
    apply(cues, `${message}${note}`);
}

$('applyShift').addEventListener('click', () => run(() => {
    const delta = readNumber('shiftMs', 'the shift in milliseconds');
    if (delta === 0) throw new Error('Enter a shift other than 0.');
    applyRetimed(shiftCues(state.cues, delta), `Shifted all cues by ${delta > 0 ? '+' : ''}${delta} ms.`);
}));

$('applySync').addEventListener('click', () => run(() => {
    const times = [['syncFrom1', 'First current time'], ['syncTo1', 'First correct time'], ['syncFrom2', 'Second current time'], ['syncTo2', 'Second correct time']]
        .map(([id, label]) => readTime(id, label));
    applyRetimed(syncCues(state.cues, ...times), 'Synced the timings to your two reference points.');
}));

$('applyFps').addEventListener('click', () => run(() => {
    const from = $('fpsFrom').value;
    const to = $('fpsTo').value;
    if (from === to) throw new Error('Choose two different frame rates.');
    applyRetimed(changeFrameRate(state.cues, from, to), `Converted timings from ${from} fps to ${to} fps.`);
}));

$('applyClean').addEventListener('click', () => run(() => {
    const options = ['cleanTags', 'cleanSound', 'cleanEmpty', 'cleanTiming'].map(id => $(id).checked);
    if (!options.includes(true)) throw new Error('Tick at least one clean-up option.');
    const [tags, sound, empty, timing] = options;
    let cues = state.cues;
    const notes = [];
    const note = (count, text) => { if (count) notes.push(text); };
    if (tags) {
        const result = removeTags(cues);
        cues = result.cues;
        note(result.changed, `removed tags from ${plural(result.changed, 'cue')}`);
    }
    if (sound) {
        const result = removeSoundCues(cues);
        cues = result.cues;
        note(result.changed, `cleaned sound descriptions in ${plural(result.changed, 'cue')}`);
        note(result.dropped, `dropped ${plural(result.dropped, 'sound-only cue')}`);
    }
    if (empty) {
        const result = removeEmptyCues(cues);
        cues = result.cues;
        note(result.dropped, `dropped ${plural(result.dropped, 'empty cue')}`);
    }
    if (timing) {
        const result = fixTiming(cues);
        cues = result.cues;
        note(result.changed, `fixed the timing of ${plural(result.changed, 'cue')}`);
        note(result.reordered, 'sorted cues by start time');
    }
    if (!notes.length) {
        setStatus(status, 'Nothing needed cleaning.', 'ok');
        return;
    }
    const sentence = `${notes.join(', ')}.`;
    apply(cues, sentence[0].toUpperCase() + sentence.slice(1));
}));

$('applyReplace').addEventListener('click', () => run(() => {
    const result = findReplace(state.cues, $('findText').value, $('replaceText').value, {
        matchCase: $('matchCase').checked,
        regex: $('useRegex').checked
    });
    if (!result.matches) {
        setStatus(status, 'No matches found.');
        return;
    }
    apply(result.cues, `Replaced ${result.matches.toLocaleString()} ${result.matches === 1 ? 'match' : 'matches'} in ${plural(result.changed, 'cue')}.`);
}));

function readSecond(source) {
    const result = readSource(source);
    if (!result.cues.length) {
        state.second = null;
        $('mergeInfo').textContent = `No subtitle cues were found in ${source.name}.`;
    } else {
        state.second = { source, cues: result.cues };
        $('mergeInfo').textContent = describe(source, result);
    }
    $('applyMerge').disabled = !state.second;
}

setupDropzone($('mergeDrop'), {
    onFiles: ([file]) => loadFile(file, readSecond),
    onReject: () => { $('mergeInfo').textContent = 'Please choose an .srt, .vtt or .txt file.'; }
});

$('mergeAfter').addEventListener('click', () => {
    $('mergeOffset').value = endOfCues(state.cues);
});

$('applyMerge').addEventListener('click', () => run(() => {
    const offset = readNumber('mergeOffset', 'the offset in milliseconds');
    const { source, cues } = state.second;
    const merged = mergeCues(state.cues, cues, offset);
    state.second = null;
    $('applyMerge').disabled = true;
    $('mergeInfo').textContent = 'No second file chosen yet.';
    apply(merged, `Merged ${plural(cues.length, 'cue')} from ${source.name}. The list now has ${plural(merged.length, 'cue')}.`);
}));

/* ---------- Open, paste and download ---------- */

setupDropzone($('drop'), {
    onFiles: ([file]) => loadFile(file, source => openSource(source)),
    onReject: () => setStatus(loadStatus, 'Please choose an .srt, .vtt or .txt subtitle file.', 'error')
});

$('encoding').addEventListener('change', () => {
    if (state.source?.bytes) openSource(state.source, true);
    if (state.second?.source.bytes) readSecond(state.second.source);
});

$('usePaste').addEventListener('click', () => {
    const text = $('pasteText').value;
    if (!text.trim()) {
        setStatus(loadStatus, 'Paste some subtitle text first.', 'error');
        return;
    }
    openSource({ name: 'pasted text', text });
    state.name = 'subtitles';
});

$('sample').addEventListener('click', () => openSource({ name: 'sample.srt', text: SAMPLE }));

function download(format) {
    const type = format === 'vtt' ? 'text/vtt' : 'application/x-subrip';
    const text = format === 'vtt' ? toVtt(state.cues) : toSrt(state.cues);
    downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), `${state.name}.${format}`);
    setStatus(exportStatus, `Saved ${state.name}.${format} with ${plural(state.cues.length, 'cue')} as UTF-8.`, 'ok');
}

$('downloadSrt').addEventListener('click', () => download('srt'));
$('downloadVtt').addEventListener('click', () => download('vtt'));
