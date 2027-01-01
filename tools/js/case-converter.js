import { initPage, setStatus, copyText } from './common.js';
import * as convert from './case-converter-core.js';

initPage();

const PREVIEW_LIMIT = 2000;
const LARGE_INPUT = 100000;
const UNDO_LIMIT = 20;

const CASES = [
    { name: 'UPPER CASE', run: convert.upper },
    { name: 'lower case', run: convert.lower },
    { name: 'Title Case', run: convert.title, note: 'AP style: short words like “of” and “the” stay lowercase.' },
    { name: 'Sentence case', run: convert.sentence },
    { name: 'camelCase', run: convert.camel },
    { name: 'PascalCase', run: convert.pascal },
    { name: 'snake_case', run: convert.snake },
    { name: 'kebab-case', run: convert.kebab },
    { name: 'CONSTANT_CASE', run: convert.constant },
    { name: 'dot.case', run: convert.dot },
    { name: 'path/case', run: convert.path },
    { name: 'aLtErNaTiNg', run: convert.alternating },
    { name: 'iNVERSE cASE', run: convert.inverse }
];

const TOOLS = [
    { name: 'Slugify', run: convert.slugify, note: 'URL-friendly text. Accents are removed, one slug per line.' },
    { name: 'Trim and collapse spaces', run: convert.tidy },
    { name: 'Remove duplicate lines', run: convert.removeDuplicateLines },
    { name: 'Sort lines A to Z', run: convert.sortAscending, note: 'Numbers sort naturally: 2 comes before 10.' },
    { name: 'Sort lines Z to A', run: convert.sortDescending },
    { name: 'Sort lines by length', run: convert.sortByLength },
    { name: 'Reverse line order', run: convert.reverseLines },
    { name: 'Add line numbers', run: convert.addLineNumbers },
    { name: 'Remove line numbers', run: convert.removeLineNumbers }
];

const $ = id => document.getElementById(id);
const input = $('text');
const status = $('status');
const number = new Intl.NumberFormat();
const undoStack = [];
let cards = [];
let timer = 0;
let renderId = 0;

function button(label, icon, description) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 't-btn small';
    element.setAttribute('aria-label', description);
    element.innerHTML = `<i class="fas ${icon}" aria-hidden="true"></i> ${label}`;
    return element;
}

function buildCard(definition) {
    const article = document.createElement('article');
    article.className = 't-card cc-card';

    const heading = document.createElement('h3');
    heading.textContent = definition.name;
    const copy = button('Copy', 'fa-copy', `Copy ${definition.name} result`);
    const apply = button('Use as input', 'fa-arrow-up', `Use ${definition.name} result as input`);
    const buttons = document.createElement('div');
    buttons.className = 'cc-buttons';
    buttons.append(copy, apply);
    const head = document.createElement('div');
    head.className = 'cc-head';
    head.append(heading, buttons);

    const out = document.createElement('div');
    out.className = 't-out cc-out';
    out.tabIndex = 0;
    out.setAttribute('role', 'group');
    out.setAttribute('aria-label', `${definition.name} result`);

    article.append(head, out);
    if (definition.note) {
        const note = document.createElement('p');
        note.className = 't-hint cc-note';
        note.textContent = definition.note;
        article.append(note);
    }

    const card = { definition, out, copy, apply, value: '' };
    copy.addEventListener('click', async () => {
        await copyText(card.value, copy);
        setStatus(status, `Copied ${definition.name} result.`, 'ok');
    });
    apply.addEventListener('click', () => {
        replaceInput(card.value);
        setStatus(status, `${definition.name} applied to the input. Undo restores the previous text.`, 'ok');
    });
    return { article, card };
}

function mount(grid, definitions) {
    const built = definitions.map(buildCard);
    grid.replaceChildren(...built.map(item => item.article));
    return built.map(item => item.card);
}

function showCard(card, text) {
    card.value = text ? card.definition.run(text) : '';
    card.copy.disabled = card.apply.disabled = !card.value;
    card.out.classList.toggle('is-empty', !card.value);
    if (!text) card.out.textContent = 'The result appears here.';
    else if (!card.value) card.out.textContent = 'Nothing left after this change.';
    else if (card.value.length > PREVIEW_LIMIT) card.out.textContent = `${card.value.slice(0, PREVIEW_LIMIT)}…\n[Preview shows the first ${number.format(PREVIEW_LIMIT)} of ${number.format(card.value.length)} characters. Copy gives the full result.]`;
    else card.out.textContent = card.value;
}

// Large inputs are converted one card at a time so the page stays responsive.
async function render() {
    const id = ++renderId;
    const text = input.value;
    const lines = text ? text.replace(/\r\n?/g, '\n').split('\n').length : 0;
    $('meta').textContent = `${number.format(text.length)} characters, ${number.format(lines)} ${lines === 1 ? 'line' : 'lines'}`;
    $('undo').disabled = !undoStack.length;
    if (text.length <= LARGE_INPUT) {
        for (const card of cards) showCard(card, text);
        return;
    }
    for (const card of cards) {
        card.value = '';
        card.copy.disabled = card.apply.disabled = true;
        card.out.classList.add('is-empty');
        card.out.textContent = 'Converting…';
    }
    for (const card of cards) {
        await new Promise(resolve => setTimeout(resolve));
        if (id !== renderId) return;
        showCard(card, text);
    }
}

function schedule() {
    clearTimeout(timer);
    timer = setTimeout(render, input.value.length > LARGE_INPUT ? 300 : 60);
}

function replaceInput(value) {
    undoStack.push(input.value);
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
    input.value = value;
    render();
}

input.addEventListener('input', schedule);

$('paste').addEventListener('click', async () => {
    try {
        replaceInput(await navigator.clipboard.readText());
        setStatus(status, 'Pasted from the clipboard.', 'ok');
    } catch {
        setStatus(status, 'Your browser blocked clipboard access. Click in the box and press Ctrl+V (or Cmd+V) instead.', 'error');
        input.focus();
    }
});

$('undo').addEventListener('click', () => {
    input.value = undoStack.pop() ?? '';
    render();
    setStatus(status, 'Restored the previous text.');
    input.focus();
});

$('clear').addEventListener('click', () => {
    if (input.value) undoStack.push(input.value);
    input.value = '';
    render();
    setStatus(status, 'Cleared. Undo brings the text back.');
    input.focus();
});

cards = [...mount($('caseGrid'), CASES), ...mount($('toolGrid'), TOOLS)];
render();
