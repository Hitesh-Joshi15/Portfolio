// Secret generation. Every random choice comes from crypto.getRandomValues; Math.random is never used.
import { EFF_SHORT_WORDLIST } from './wordlist-eff-short.js';

export const CLASSES = {
    lower: 'abcdefghijklmnopqrstuvwxyz',
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    digits: '0123456789'
};
export const DEFAULT_SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?/~';
export const AMBIGUOUS = 'O0oIl1|';
export const WORD_COUNT = EFF_SHORT_WORDLIST.length;

const POOL_SIZE = 1024;
const MAX_ATTEMPTS = 100000;
let pool = new Uint32Array(0);
let poolIndex = 0;

function nextUint32() {
    if (poolIndex >= pool.length) {
        pool = crypto.getRandomValues(new Uint32Array(POOL_SIZE));
        poolIndex = 0;
    }
    return pool[poolIndex++];
}

// Rejection sampling: values in the incomplete last block of 2^32 are discarded, so no residue is favoured.
export function randomInt(max) {
    if (!Number.isInteger(max) || max < 1 || max > 2 ** 32) throw new RangeError('max must be an integer from 1 to 2^32');
    const limit = 2 ** 32 - (2 ** 32 % max);
    let value;
    do value = nextUint32(); while (value >= limit);
    return value % max;
}

const pick = items => items[randomInt(items.length)];

export function characterSets({ lower, upper, digits, symbols, symbolSet = DEFAULT_SYMBOLS, noAmbiguous }) {
    const symbolChars = [...new Set(symbolSet.replace(/[^\x21-\x7e]|[A-Za-z0-9]/g, ''))].join('');
    const chosen = [
        lower && CLASSES.lower,
        upper && CLASSES.upper,
        digits && CLASSES.digits,
        symbols && symbolChars
    ].filter(Boolean);
    const keep = noAmbiguous ? char => !AMBIGUOUS.includes(char) : () => true;
    return chosen.map(set => [...set].filter(keep).join('')).filter(Boolean);
}

export function passwordEntropyBits(sets, length) {
    const size = sets.reduce((sum, set) => sum + set.length, 0);
    if (!size) return 0;
    // Inclusion-exclusion over the classes that must each appear at least once, as a ratio of size^length.
    let ratio = 0;
    for (let mask = 0; mask < 1 << sets.length; mask++) {
        let missing = 0;
        let bits = 0;
        sets.forEach((set, index) => {
            if (mask >> index & 1) {
                missing += set.length;
                bits++;
            }
        });
        ratio += (bits % 2 ? -1 : 1) * ((size - missing) / size) ** length;
    }
    return length * Math.log2(size) + Math.log2(ratio);
}

// Whole candidates are rejected until every class appears, which keeps the result uniform among valid passwords.
export function generatePassword(sets, length) {
    if (!sets.length) throw new Error('Choose at least one character type.');
    if (length < sets.length) throw new RangeError('Length is shorter than the number of character types.');
    const all = sets.join('');
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        let candidate = '';
        for (let index = 0; index < length; index++) candidate += all[randomInt(all.length)];
        const seen = new Set(candidate);
        if (sets.every(set => [...set].some(char => seen.has(char)))) return candidate;
    }
    throw new Error('Could not satisfy the character rules. Try a longer length.');
}

export function generatePassphrase({ words, separator, capitalise, addDigit }) {
    const parts = Array.from({ length: words }, () => pick(EFF_SHORT_WORDLIST));
    if (capitalise) parts.forEach((word, index) => { parts[index] = word[0].toUpperCase() + word.slice(1); });
    if (addDigit) parts[randomInt(words)] += randomInt(10);
    return parts.join(separator);
}

export const passphraseEntropyBits = (words, addDigit) =>
    words * Math.log2(WORD_COUNT) + (addDigit ? Math.log2(words * 10) : 0);

export function generatePin(length) {
    let pin = '';
    for (let index = 0; index < length; index++) pin += randomInt(10);
    return pin;
}

export const pinEntropyBits = length => length * Math.log2(10);

export function strength(bits) {
    if (bits < 40) return { level: 'weak', label: 'Weak' };
    if (bits < 64) return { level: 'fair', label: 'Fair' };
    if (bits < 90) return { level: 'strong', label: 'Strong' };
    return { level: 'excellent', label: 'Excellent' };
}
