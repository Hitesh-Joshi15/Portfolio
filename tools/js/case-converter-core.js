// Pure text transforms for the case converter. Each takes and returns a string.

const SMALL_WORDS = new Set([
    'a', 'an', 'the', 'and', 'but', 'for', 'nor', 'or', 'so', 'yet',
    'at', 'by', 'in', 'of', 'off', 'on', 'out', 'per', 'to', 'up', 'via'
]);

const TITLE_WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;
const WORD_PARTS = /\p{Lu}+(?=\p{Lu}\p{Ll})|\p{Lu}?\p{Ll}[\p{Ll}\p{M}]*|\p{Lu}[\p{Lu}\p{M}]*|\p{N}+|[\p{Lo}\p{Lm}\p{Lt}\p{M}]+/gu;
const SENTENCE_START = /(^|[.!?…]["'”’)\]]*[^\S\n]+|\n)([^\p{L}\p{N}\n]*)(\p{L})/gu;
const NUMBER_PREFIX = /^[ \t]*\d+(?:[.):|\]](?:[ \t]|$)|\t)/;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const normaliseEol = text => text.replace(/\r\n?/g, '\n');
const mapLines = (text, fn) => normaliseEol(text).split('\n').map(fn).join('\n');
const capitalise = ([first = '', ...rest]) => first.toUpperCase() + rest.join('').toLowerCase();

// A single trailing newline is a terminator, not an empty last line.
function splitLines(text) {
    const lines = normaliseEol(text).split('\n');
    if (lines.length > 1 && lines.at(-1) === '') lines.pop();
    return lines;
}

function words(line) {
    return line.replace(/(\p{L})['’](?=\p{L})/gu, '$1').match(WORD_PARTS) ?? [];
}

const joinCase = (map, separator) => text => mapLines(text, line => words(line).map(map).join(separator));

export const upper = text => text.toUpperCase();
export const lower = text => text.toLowerCase();

export const title = text => mapLines(text, (line) => {
    const total = (line.match(TITLE_WORD) ?? []).length;
    const shout = !/\p{Ll}/u.test(line);
    let index = 0;
    return line.replace(TITLE_WORD, (word, offset) => {
        const position = index++;
        if (/\p{Ll}/u.test(word) && /\p{Lu}/u.test(word.slice(1))) return word;
        if (!shout && word.length > 1 && word === word.toUpperCase() && /\p{Lu}/u.test(word)) return word;
        const afterBreak = /[:.!?]["'”’)\]]*\s+$/.test(line.slice(Math.max(0, offset - 8), offset));
        const plain = word.toLowerCase();
        if (SMALL_WORDS.has(plain) && position > 0 && position < total - 1 && !afterBreak) return plain;
        return word.split('-').map(capitalise).join('-');
    });
});

export function sentence(text) {
    return text
        .toLowerCase()
        .replace(/(?<![\p{L}\p{N}])i(?![\p{L}\p{N}])/gu, 'I')
        .replace(SENTENCE_START, (_, lead, punctuation, letter) => lead + punctuation + letter.toUpperCase());
}

export const camel = joinCase((word, index) => (index ? capitalise(word) : word.toLowerCase()), '');
export const pascal = joinCase(capitalise, '');
export const snake = joinCase(word => word.toLowerCase(), '_');
export const kebab = joinCase(word => word.toLowerCase(), '-');
export const constant = joinCase(word => word.toUpperCase(), '_');
export const dot = joinCase(word => word.toLowerCase(), '.');
export const path = joinCase(word => word.toLowerCase(), '/');

export function alternating(text) {
    let letters = 0;
    return text.replace(/[\p{Lu}\p{Ll}]/gu, char => (letters++ % 2 ? char.toUpperCase() : char.toLowerCase()));
}

export const inverse = text => text.replace(/[\p{Lu}\p{Ll}]/gu, (char) => {
    const swapped = char === char.toUpperCase() ? char.toLowerCase() : char.toUpperCase();
    return swapped.length === char.length ? swapped : char;
});

const LETTER_MAP = { 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'ł': 'l', 'þ': 'th', 'ı': 'i' };

export const slugify = text => mapLines(text, line => line
    .toLowerCase()
    .replace(/[ßæœøđðłþı]/g, letter => LETTER_MAP[letter])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, ''));

export function tidy(text) {
    return mapLines(text, line => line.trim().replace(/[^\S\n]+/g, ' '))
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

export const removeDuplicateLines = text => [...new Set(splitLines(text))].join('\n');

export const sortAscending = text => splitLines(text).sort(collator.compare).join('\n');
export const sortDescending = text => splitLines(text).sort((a, b) => collator.compare(b, a)).join('\n');
export const sortByLength = text => splitLines(text)
    .sort((a, b) => a.length - b.length || collator.compare(a, b))
    .join('\n');
export const reverseLines = text => splitLines(text).reverse().join('\n');

export function addLineNumbers(text) {
    const lines = splitLines(text);
    const width = String(lines.length).length;
    return lines.map((line, index) => `${String(index + 1).padStart(width)}. ${line}`).join('\n');
}

export const removeLineNumbers = text => mapLines(text, line => line.replace(NUMBER_PREFIX, ''));
