import { initPage, setStatus, setProgress, copyText, formatBytes, setupDropzone } from './common.js';
import { analyze, keywordDensity, formatDuration, fleschLabel } from './word-counter-core.js';

initPage();

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const $ = id => document.getElementById(id);
const input = $('text');
const status = $('status');
const number = new Intl.NumberFormat();

let result = analyze('');
let timer = 0;

const keywordRows = () => keywordDensity(result.wordList, $('stopWords').checked);

function limit() {
    const preset = $('limitPreset').value;
    return Number(preset === 'custom' ? $('limitCustom').value : preset) || 0;
}

function renderLimit() {
    const max = limit();
    const bar = $('limitBar');
    $('customField').hidden = $('limitPreset').value !== 'custom';
    if (!max) {
        setProgress(bar, null);
        $('limitText').textContent = '';
        return;
    }
    const used = result.characters;
    setProgress(bar, used / max);
    bar.classList.toggle('over', used > max);
    bar.setAttribute('aria-valuenow', String(Math.min(100, Math.round(used / max * 100))));
    $('limitText').textContent = used > max
        ? `${number.format(used - max)} over the limit (${number.format(used)} / ${number.format(max)} characters).`
        : `${number.format(max - used)} characters left (${number.format(used)} / ${number.format(max)}).`;
}

function renderKeywords() {
    const rows = keywordRows().map(({ word, count, percent }) => {
        const tr = document.createElement('tr');
        const cells = [word, number.format(count), `${percent.toFixed(percent < 10 ? 1 : 0)}%`];
        cells.forEach((text, index) => {
            const cell = document.createElement('td');
            cell.textContent = text;
            cell.className = index === 0 ? 'wc-keyword' : 'wc-num';
            tr.append(cell);
        });
        return tr;
    });
    if (!rows.length) {
        const cell = document.createElement('td');
        cell.colSpan = 3;
        cell.className = 't-hint';
        cell.textContent = 'Keywords appear here as you type.';
        const tr = document.createElement('tr');
        tr.append(cell);
        rows.push(tr);
    }
    $('keywords').replaceChildren(...rows);
}

function renderStats() {
    const values = {
        words: number.format(result.words),
        characters: number.format(result.characters),
        charactersNoSpaces: number.format(result.charactersNoSpaces),
        sentences: number.format(result.sentences),
        paragraphs: number.format(result.paragraphs),
        lines: number.format(result.lines),
        reading: formatDuration(result.readingSeconds, result.words > 0),
        speaking: formatDuration(result.speakingSeconds, result.words > 0),
        flesch: result.flesch ?? 'n/a',
        fleschLabel: result.flesch == null ? 'English text only' : fleschLabel(result.flesch)
    };
    for (const element of document.querySelectorAll('[data-stat]')) element.textContent = values[element.dataset.stat];

    const longest = result.longestSentence;
    $('longestMeta').textContent = longest ? `${number.format(longest.words)} ${longest.words === 1 ? 'word' : 'words'}` : 'None yet.';
    $('longestText').hidden = !longest;
    $('longestText').textContent = longest && longest.text.length > 400 ? `${longest.text.slice(0, 400)}…` : longest?.text ?? '';
}

function update() {
    result = analyze(input.value);
    renderStats();
    renderKeywords();
    renderLimit();
}

function schedule() {
    clearTimeout(timer);
    timer = setTimeout(update, input.value.length > 100000 ? 300 : 40);
}

function summary() {
    const top = keywordRows().slice(0, 5).map(({ word, count }) => `${word} (${count})`).join(', ');
    return [
        `Words: ${result.words}`,
        `Characters: ${result.characters} (${result.charactersNoSpaces} without spaces)`,
        `Sentences: ${result.sentences}`,
        `Paragraphs: ${result.paragraphs}`,
        `Lines: ${result.lines}`,
        `Reading time: ${formatDuration(result.readingSeconds, result.words > 0)}`,
        `Speaking time: ${formatDuration(result.speakingSeconds, result.words > 0)}`,
        result.flesch == null ? '' : `Reading ease: ${result.flesch} (${fleschLabel(result.flesch)})`,
        top ? `Top keywords: ${top}` : ''
    ].filter(Boolean).join('\n');
}

async function loadFile(file) {
    if (file.size > MAX_FILE_BYTES) {
        setStatus(status, `${file.name} is larger than ${formatBytes(MAX_FILE_BYTES)}.`, 'error');
        return;
    }
    input.value = await file.text();
    update();
    setStatus(status, `Loaded ${file.name} (${formatBytes(file.size)}).`, 'ok');
}

input.addEventListener('input', schedule);
input.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
});
input.addEventListener('drop', (event) => {
    const [file] = event.dataTransfer?.files ?? [];
    if (!file) return;
    event.preventDefault();
    loadFile(file);
});
$('stopWords').addEventListener('change', renderKeywords);
$('limitPreset').addEventListener('change', renderLimit);
$('limitCustom').addEventListener('input', renderLimit);

setupDropzone($('drop'), {
    onFiles: ([file]) => loadFile(file),
    onReject: () => setStatus(status, 'Please choose a .txt or .md text file.', 'error')
});

$('paste').addEventListener('click', async () => {
    try {
        input.value = await navigator.clipboard.readText();
        update();
        setStatus(status, 'Pasted from the clipboard.', 'ok');
    } catch {
        setStatus(status, 'Your browser blocked clipboard access. Click in the box and press Ctrl+V (or Cmd+V) instead.', 'error');
        input.focus();
    }
});

$('copySummary').addEventListener('click', async (event) => {
    await copyText(summary(), event.currentTarget);
    setStatus(status, 'Summary copied.', 'ok');
});

$('clear').addEventListener('click', () => {
    input.value = '';
    update();
    setStatus(status, 'Cleared.');
    input.focus();
});

update();
