import { initPage, setupTabs, setStatus, copyText } from './common.js';
import * as secrets from './password-generator-core.js';

initPage();

const NOUNS = { password: 'password', passphrase: 'passphrase', pin: 'PIN' };
const OPTION_IDS = ['pwUpper', 'pwLower', 'pwDigits', 'pwSymbolsOn', 'pwAmbiguous', 'pwSymbols', 'ppSeparator', 'ppCapitalise', 'ppDigit', 'count'];

const $ = id => document.getElementById(id);
const status = $('status');
let mode = 'password';
let results = [];
let hidden = false;

const readInt = (id, min, max) => Math.min(max, Math.max(min, Math.trunc(Number($(id).value)) || min));

function bindLength(numberId, rangeId) {
    const field = $(numberId);
    const range = $(rangeId);
    range.addEventListener('input', () => {
        field.value = range.value;
        generate();
    });
    field.addEventListener('input', () => {
        if (field.value === '' || !field.validity.valid) return;
        range.value = field.value;
        generate();
    });
    field.addEventListener('change', () => {
        field.value = range.value = readInt(numberId, Number(field.min), Number(field.max));
        generate();
    });
}

function plan() {
    if (mode === 'passphrase') {
        const words = readInt('ppWords', 3, 12);
        const addDigit = $('ppDigit').checked;
        const options = { words, separator: $('ppSeparator').value, capitalise: $('ppCapitalise').checked, addDigit };
        return {
            make: () => secrets.generatePassphrase(options),
            bits: secrets.passphraseEntropyBits(words, addDigit),
            detail: `${words} words from a list of ${secrets.WORD_COUNT}${addDigit ? ', plus one digit' : ''}.`
        };
    }
    if (mode === 'pin') {
        const length = readInt('pinLength', 4, 12);
        return {
            make: () => secrets.generatePin(length),
            bits: secrets.pinEntropyBits(length),
            detail: `${length} digits. A PIN depends on the service limiting wrong guesses.`
        };
    }
    const wanted = ['pwUpper', 'pwLower', 'pwDigits', 'pwSymbolsOn'].filter(id => $(id).checked).length;
    if (!wanted) return { problem: 'Choose at least one character type.' };
    const sets = secrets.characterSets({
        upper: $('pwUpper').checked,
        lower: $('pwLower').checked,
        digits: $('pwDigits').checked,
        symbols: $('pwSymbolsOn').checked,
        symbolSet: $('pwSymbols').value,
        noAmbiguous: $('pwAmbiguous').checked
    });
    if (sets.length < wanted) return { problem: 'No usable symbols are left. Add some in the symbols box or untick Symbols.' };
    const length = readInt('pwLength', 8, 128);
    const pool = sets.reduce((sum, set) => sum + set.length, 0);
    return {
        make: () => secrets.generatePassword(sets, length),
        bits: secrets.passwordEntropyBits(sets, length),
        detail: `${length} characters from a pool of ${pool}.`
    };
}

function coloured(value) {
    const fragment = document.createDocumentFragment();
    let kind = '';
    let text = '';
    const flush = () => {
        if (!text) return;
        if (kind) {
            const span = document.createElement('span');
            span.className = kind;
            span.textContent = text;
            fragment.append(span);
        } else {
            fragment.append(text);
        }
        text = '';
    };
    for (const char of value) {
        const next = /\d/.test(char) ? 'pg-digit' : /[A-Za-z]/.test(char) ? '' : 'pg-symbol';
        if (next !== kind) {
            flush();
            kind = next;
        }
        text += char;
    }
    flush();
    return fragment;
}

function renderResults(problem) {
    if (problem) {
        const item = document.createElement('li');
        item.className = 'pg-empty';
        item.textContent = problem;
        $('results').replaceChildren(item);
        return;
    }
    $('results').replaceChildren(...results.map((value, index) => {
        const item = document.createElement('li');
        item.className = 'pg-row';
        const code = document.createElement('code');
        code.className = 'pg-value';
        if (hidden) code.textContent = '•'.repeat(value.length);
        else code.append(coloured(value));
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 't-btn small';
        copy.setAttribute('aria-label', `Copy ${NOUNS[mode]} ${index + 1}`);
        copy.innerHTML = '<i class="fas fa-copy" aria-hidden="true"></i> Copy';
        copy.addEventListener('click', async () => {
            await copyText(value, copy);
            setStatus(status, `Copied ${NOUNS[mode]} ${index + 1}.`, 'ok');
        });
        item.append(code, copy);
        return item;
    }));
}

function renderStrength(bits, detail) {
    const meter = $('meter');
    const { level, label } = secrets.strength(bits);
    meter.dataset.level = level;
    meter.firstElementChild.style.width = `${Math.min(100, bits / 128 * 100)}%`;
    $('strength').textContent = `${label}: about ${Math.round(bits)} bits of entropy`;
    $('strengthDetail').textContent = `${detail} Each extra bit doubles the guesses an attacker needs.`;
}

function generate(announce = false) {
    const settings = plan();
    const count = Number($('count').value);
    $('copyAll').hidden = count < 2 || !!settings.problem;
    if (settings.problem) {
        results = [];
        renderResults(settings.problem);
        $('meter').firstElementChild.style.width = '0';
        $('strength').textContent = '';
        $('strengthDetail').textContent = '';
        setStatus(status, settings.problem, 'error');
        return;
    }
    results = Array.from({ length: count }, settings.make);
    renderResults();
    renderStrength(settings.bits, settings.detail);
    if (announce) setStatus(status, `Generated ${count} ${NOUNS[mode]}${count === 1 ? '' : 's'}.`, 'ok');
    else setStatus(status, '');
}

function showHide() {
    hidden = !hidden;
    $('toggle').querySelector('span').textContent = hidden ? 'Show' : 'Hide';
    $('toggle').querySelector('i').className = `fas ${hidden ? 'fa-eye' : 'fa-eye-slash'}`;
    if (results.length) renderResults();
}

setupTabs(document.querySelector('[role="tablist"]'), (tab) => {
    mode = tab.dataset.mode;
    generate();
});

bindLength('pwLength', 'pwLengthRange');
bindLength('ppWords', 'ppWordsRange');
bindLength('pinLength', 'pinLengthRange');
for (const id of OPTION_IDS) $(id).addEventListener('input', () => generate());

$('generate').addEventListener('click', () => generate(true));
$('toggle').addEventListener('click', showHide);
$('copyAll').addEventListener('click', async (event) => {
    if (!results.length) return;
    await copyText(results.join('\n'), event.currentTarget);
    setStatus(status, `Copied ${results.length} ${NOUNS[mode]}s.`, 'ok');
});

generate();
