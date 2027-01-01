// Pure PII detection and replacement. No DOM access, so it also runs inside ner-worker.js.
// Every detector validates what it finds (checksums, ranges, context) to keep false positives low.

export const CATEGORIES = [
    { id: 'email', label: 'Email addresses', hint: 'name@example.com' },
    { id: 'phone', label: 'Phone numbers', hint: 'international and Indian formats, 10 to 15 digits' },
    { id: 'card', label: 'Credit and debit card numbers', hint: 'checked with the Luhn formula' },
    { id: 'aadhaar', label: 'Aadhaar numbers', hint: '12 digits, checked with the Verhoeff formula' },
    { id: 'pan', label: 'PAN (Indian tax ID)', hint: 'AAAAA9999A' },
    { id: 'ssn', label: 'US Social Security numbers', hint: '123-45-6789' },
    { id: 'iban', label: 'IBAN bank accounts', hint: 'checked with mod 97' },
    { id: 'ip', label: 'IP addresses', hint: 'IPv4 and IPv6' },
    { id: 'url', label: 'Web links', hint: 'http://, https:// and www.' },
    { id: 'dob', label: 'Dates of birth', hint: 'after DOB, born or date of birth' },
    { id: 'secret', label: 'Secrets and API keys', hint: 'AWS, GitHub, JWT, key= and password= values' },
    { id: 'names', label: 'Names, organisations and places', hint: 'needs the name-detection model', optional: true }
];

export const DEFAULT_CATEGORIES = CATEGORIES.filter(category => !category.optional).map(category => category.id);

export const CATEGORY_LABELS = Object.fromEntries(CATEGORIES.map(category => [category.id, category.label]));
CATEGORY_LABELS.custom = 'Your own words and phrases';

// Earlier entries win when two detections overlap.
const PRIORITY = ['custom', 'url', 'secret', 'email', 'card', 'ssn', 'aadhaar', 'iban', 'pan', 'ip', 'dob', 'phone', 'names'];

const TAGS = {
    email: ['EMAIL', 'Email'],
    phone: ['PHONE', 'Phone'],
    card: ['CARD', 'Card'],
    aadhaar: ['AADHAAR', 'Aadhaar'],
    pan: ['PAN', 'PAN'],
    ssn: ['SSN', 'SSN'],
    iban: ['IBAN', 'IBAN'],
    ip: ['IP', 'IP address'],
    url: ['URL', 'Link'],
    dob: ['DOB', 'Birth date'],
    secret: ['SECRET', 'Secret'],
    custom: ['REDACTED', 'Item']
};

const ENTITY_TAGS = { PERSON: 'Person', ORG: 'Organisation', PLACE: 'Place' };

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const isWordChar = ch => Boolean(ch) && WORD_CHAR.test(ch);
const isDigit = ch => Boolean(ch) && ch >= '0' && ch <= '9';
const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ---------- Validation ---------- */

export function luhnValid(digits) {
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
        let digit = Number(digits[digits.length - 1 - i]);
        if (i % 2 === 1) {
            digit *= 2;
            if (digit > 9) digit -= 9;
        }
        sum += digit;
    }
    return sum % 10 === 0;
}

const VERHOEFF_D = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
    [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
    [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
    [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
];
const VERHOEFF_P = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
    [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
    [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]
];
const VERHOEFF_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

export function verhoeffValid(digits) {
    let check = 0;
    for (let i = 0; i < digits.length; i++) {
        check = VERHOEFF_D[check][VERHOEFF_P[i % 8][Number(digits[digits.length - 1 - i])]];
    }
    return check === 0;
}

// The check digit that makes `digits` + digit a valid Verhoeff number.
export function verhoeffDigit(digits) {
    let check = 0;
    for (let i = 0; i < digits.length; i++) {
        check = VERHOEFF_D[check][VERHOEFF_P[(i + 1) % 8][Number(digits[digits.length - 1 - i])]];
    }
    return VERHOEFF_INV[check];
}

const IBAN_LENGTHS = Object.fromEntries(('AD24 AE23 AL28 AT20 AZ28 BA20 BE16 BG22 BH22 BR29 BY28 CH21 CR22 CY28 CZ24 DE22 DK18 DO28 EE20 '
    + 'EG29 ES24 FI18 FO18 FR27 GB22 GE22 GI23 GL18 GR27 GT28 HR21 HU28 IE22 IL23 IQ23 IS26 IT27 JO30 KW30 '
    + 'KZ20 LB28 LC32 LI21 LT20 LU20 LV21 MC27 MD24 ME22 MK19 MR27 MT31 MU30 NL18 NO15 PK24 PL28 PS29 PT25 '
    + 'QA29 RO24 RS22 SA24 SC31 SE24 SI19 SK24 SM27 ST25 SV28 TL23 TN24 TR26 UA29 VA22 VG24 XK20')
    .split(' ').map(entry => [entry.slice(0, 2), Number(entry.slice(2))]));

export function ibanValid(value) {
    const iban = value.replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban) || IBAN_LENGTHS[iban.slice(0, 2)] !== iban.length) return false;
    let remainder = 0;
    for (const ch of iban.slice(4) + iban.slice(0, 4)) {
        remainder = Number(`${remainder}${/\d/.test(ch) ? ch : ch.charCodeAt(0) - 55}`) % 97;
    }
    return remainder === 1;
}

function ipv6Valid(value) {
    if (!/^[0-9A-Fa-f:]+$/.test(value) || value === '::') return false;
    const halves = value.split('::');
    if (halves.length > 2) return false;
    const groups = part => (part === '' ? [] : part.split(':'));
    const head = groups(halves[0]);
    const tail = halves.length === 2 ? groups(halves[1]) : [];
    const all = [...head, ...tail];
    if (!all.every(group => /^[0-9A-Fa-f]{1,4}$/.test(group))) return false;
    return halves.length === 1 ? head.length === 8 : all.length <= 7;
}

/* ---------- Helpers shared by detectors ---------- */

// True when the span is glued to surrounding letters, digits or joiners, so it is part of a bigger token.
function embedded(text, start, end) {
    const before = text[start - 1];
    const after = text[end];
    if (isWordChar(before) || isWordChar(after)) return true;
    if (before && '/@\\'.includes(before)) return true;
    if (after && '/@\\%'.includes(after)) return true;
    if (before && '-.'.includes(before) && isWordChar(text[start - 2])) return true;
    if (after && '-.'.includes(after) && isWordChar(text[end + 1])) return true;
    return false;
}

// Slides over runs of digit groups ("98765 43210") so a number is found even when neighbouring digits
// are glued to it. accept(groups) gets consecutive groups, longest first, and returns { start, end } or null.
function scanDigitRuns(text, pattern, maxWidth, accept) {
    const found = [];
    for (const run of text.matchAll(pattern)) {
        const groups = Array.from(run[0].matchAll(/\d+/g), group => ({
            start: run.index + group.index,
            end: run.index + group.index + group[0].length
        }));
        const wholeRun = (i, j) => i === 0 && j === groups.length - 1;
        let i = 0;
        while (i < groups.length) {
            let advanced = false;
            for (let j = Math.min(groups.length - 1, i + maxWidth - 1); j >= i; j--) {
                const hit = accept(groups.slice(i, j + 1), wholeRun(i, j));
                if (hit) {
                    found.push(hit);
                    i = j + 1;
                    advanced = true;
                    break;
                }
            }
            if (!advanced) i++;
        }
    }
    return found;
}

const DIGIT_GROUPS = /\d+(?:[ -]\d+)*/g;

/* ---------- Detectors ---------- */

const FILE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'css', 'js', 'json', 'html', 'pdf', 'ico']);

function detectEmail(text) {
    const found = [];
    for (const match of text.matchAll(/[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}/g)) {
        const value = match[0].replace(/^[.\-+%]+/, '');
        const start = match.index + match[0].length - value.length;
        const local = value.split('@')[0];
        if (!local || local.includes('..') || local.endsWith('.')) continue;
        if (FILE_EXTENSIONS.has(value.split('.').pop().toLowerCase())) continue;
        if (isWordChar(text[start - 1])) continue;
        found.push({ start, end: start + value.length });
    }
    return found;
}

function acceptPhone(text, groups) {
    let start = groups[0].start;
    let end = groups.at(-1).end;
    if (text[start - 1] === '(') start--;
    const plus = text[start - 1] === '+';
    if (plus) start--;
    if (text[end] === ')' && (text.slice(start, end).match(/\(/g) || []).length > (text.slice(start, end).match(/\)/g) || []).length) end++;
    const raw = text.slice(start, end);
    if ((raw.match(/\(/g) || []).length !== (raw.match(/\)/g) || []).length) return null;
    const digits = raw.replace(/\D/g, '');
    const count = digits.length;
    if (count < 10 || count > 15) return null;
    const sizes = groups.map(group => group.end - group.start);
    if (sizes.at(-1) < 3) return null;
    const international = plus || (raw.startsWith('00') && count >= 11);
    if (!international) {
        if (groups.length === 1) {
            if (!/^(?:[6-9]\d{9}|0[6-9]\d{9}|91[6-9]\d{9})$/.test(digits)) return null;
        } else {
            const plausible = count === 10 || (count === 11 && /^[01]/.test(digits)) || (count === 12 && /^91[6-9]/.test(digits));
            if (!plausible) return null;
            if (sizes[0] <= 3 && sizes.slice(1).every(size => size === 3)) return null;
            if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(raw)) return null;
        }
    }
    return embedded(text, start, end) ? null : { start, end };
}

function detectPhone(text) {
    return scanDigitRuns(text, /[+(]?\d+(?:[ .\u00a0()-]{1,3}\d+)*/g, 7, groups => acceptPhone(text, groups));
}

const CARD_PREFIX = /^(?:4|5[0-5]|2[2-7]|3\d|6\d|8[12])/;

function detectCard(text) {
    return scanDigitRuns(text, DIGIT_GROUPS, 6, (groups) => {
        const start = groups[0].start;
        const end = groups.at(-1).end;
        const digits = text.slice(start, end).replace(/\D/g, '');
        if (digits.length < 13 || digits.length > 19) return null;
        const separators = new Set(groups.slice(1).map((group, i) => text.slice(groups[i].end, group.start)));
        if (separators.size > 1) return null;
        if (groups.length > 1 && !groups.every(group => group.end - group.start >= 3 && group.end - group.start <= 7)) return null;
        if (!CARD_PREFIX.test(digits) || !luhnValid(digits)) return null;
        return embedded(text, start, end) ? null : { start, end };
    });
}

function detectAadhaar(text) {
    return scanDigitRuns(text, DIGIT_GROUPS, 3, (groups, wholeRun) => {
        const start = groups[0].start;
        const end = groups.at(-1).end;
        const digits = text.slice(start, end).replace(/\D/g, '');
        if (!wholeRun || digits.length !== 12 || digits[0] < '2') return null;
        if (groups.length !== 1 && (groups.length !== 3 || !groups.every(group => group.end - group.start === 4))) return null;
        if (groups.length === 3 && text.slice(groups[0].end, groups[1].start) !== text.slice(groups[1].end, groups[2].start)) return null;
        if (!verhoeffValid(digits)) return null;
        return embedded(text, start, end) ? null : { start, end };
    });
}

function detectPan(text) {
    const found = [];
    for (const match of text.matchAll(/[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]/g)) {
        const end = match.index + match[0].length;
        if (!isWordChar(text[match.index - 1]) && !isWordChar(text[end])) found.push({ start: match.index, end });
    }
    return found;
}

function detectSsn(text) {
    const found = [];
    for (const match of text.matchAll(/\d{3}([- ])\d{2}\1\d{4}/g)) {
        const [area, group, serial] = match[0].split(/[- ]/);
        const end = match.index + match[0].length;
        if (area === '000' || area === '666' || area[0] === '9' || group === '00' || serial === '0000') continue;
        if (embedded(text, match.index, end)) continue;
        found.push({ start: match.index, end });
    }
    // Nine plain digits only count when the text says what they are.
    for (const match of text.matchAll(/(?:\bSSN|\bsocial security(?: number| no\.?| #)?)[ \t:#-]*(\d{9})(?!\d)/gi)) {
        const start = match.index + match[0].length - 9;
        if (!/^(?:000|666|9)/.test(match[1]) && match[1].slice(3, 5) !== '00' && match[1].slice(5) !== '0000') {
            found.push({ start, end: start + 9 });
        }
    }
    return found;
}

function detectIban(text) {
    const found = [];
    for (const match of text.matchAll(/[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}/g)) {
        const length = IBAN_LENGTHS[match[0].slice(0, 2)];
        if (!length || isWordChar(text[match.index - 1])) continue;
        let count = 0;
        let end = 0;
        for (let i = 0; i < match[0].length && count < length; i++) {
            if (match[0][i] !== ' ') count++;
            end = i + 1;
        }
        const value = match[0].slice(0, end);
        if (count === length && !isWordChar(text[match.index + end]) && ibanValid(value)) {
            found.push({ start: match.index, end: match.index + end });
        }
    }
    return found;
}

function detectIp(text) {
    const found = [];
    const octet = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
    for (const match of text.matchAll(new RegExp(`(?:${octet}\\.){3}${octet}`, 'g'))) {
        const end = match.index + match[0].length;
        const before = text[match.index - 1];
        const after = text[end];
        if (isWordChar(before) || isWordChar(after)) continue;
        if ((before === '.' && isDigit(text[match.index - 2])) || (after === '.' && isDigit(text[end + 1]))) continue;
        found.push({ start: match.index, end });
    }
    for (const match of text.matchAll(/[0-9A-Fa-f:]{3,}/g)) {
        let value = match[0];
        if (value.split(':').length < 3) continue;
        if (value.endsWith(':') && !value.endsWith('::')) value = value.slice(0, -1);
        const end = match.index + value.length;
        if (isWordChar(text[match.index - 1]) || isWordChar(text[end])) continue;
        if (ipv6Valid(value)) found.push({ start: match.index, end });
    }
    return found;
}

function detectUrl(text) {
    const found = [];
    for (const match of text.matchAll(/\b(?:(?:https?|ftp):\/\/|www\.)[^\s<>"'`\\^{}|]+/gi)) {
        let value = match[0];
        while (/[.,;:!?'")\]}>]$/.test(value)) {
            if (value.endsWith(')') && (value.match(/\(/g) || []).length >= (value.match(/\)/g) || []).length) break;
            value = value.slice(0, -1);
        }
        const host = value.replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0];
        if (!/^[\w.-]+(?::\d+)?$/.test(host) || !(host.includes('.') || /^localhost/i.test(host))) continue;
        found.push({ start: match.index, end: match.index + value.length });
    }
    return found;
}

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DATE = '(?:\\d{1,2}[/.\\-]\\d{1,2}[/.\\-](?:\\d{4}|\\d{2})'
    + '|\\d{4}[/.\\-]\\d{1,2}[/.\\-]\\d{1,2}'
    + `|\\d{1,2}(?:st|nd|rd|th)?[ \\-]+(?:of[ ]+)?${MONTH}[ ,\\-]+\\d{4}`
    + `|${MONTH}[ ]+\\d{1,2}(?:st|nd|rd|th)?,?[ ]+\\d{4})`;
const DOB_PATTERN = new RegExp(`(?:\\bdob\\b|\\bd\\.o\\.b\\.?|\\bdate of birth\\b|\\bbirth ?date\\b|\\bbirthday\\b|\\bborn(?: on| in)?\\b)[ \\t:.\\-–]*(?:is |was |on )?(${DATE})(?!\\d)`, 'gi');

function detectDob(text) {
    return Array.from(text.matchAll(DOB_PATTERN), (match) => {
        const start = match.index + match[0].length - match[1].length;
        return { start, end: start + match[1].length };
    });
}

function looksLikeSecret(value) {
    return value.length >= 16 && ((/\d/.test(value) && /[A-Za-z]/.test(value)) || /^[0-9a-f]{32,}$/i.test(value));
}

const TOKEN_PATTERNS = [
    /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA|AIPA)[A-Z0-9]{16}\b/g,
    /\bgh[pousr]_[A-Za-z0-9]{30,}/g,
    /\bgithub_pat_[A-Za-z0-9_]{22,}/g,
    /\bglpat-[A-Za-z0-9_-]{20,}/g,
    /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
    /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g,
    /\bAIza[0-9A-Za-z_-]{35}/g,
    /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}/g,
    /\beyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g
];

const KEY_VALUE = /\b[\w-]*(?:api[_-]?key|secret|token|access[_-]?key|private[_-]?key|auth(?:orization)?)["']?[ \t]*[:=][ \t]*["']?([A-Za-z0-9+/_=.~-]{16,})/gi;
const BEARER = /\bBearer[ \t]+([A-Za-z0-9._~+/-]{20,}=*)/g;
const PASSWORD = /\b[\w-]*(?:password|passwd|pwd|passphrase)["']?[ \t]*[:=][ \t]*["']?([^\s"',;]{4,})/gi;

function detectSecret(text) {
    const found = [];
    for (const pattern of TOKEN_PATTERNS) {
        for (const match of text.matchAll(pattern)) {
            if (pattern.source.startsWith('\\bsk-') && !/\d/.test(match[0])) continue;
            found.push({ start: match.index, end: match.index + match[0].length });
        }
    }
    const valueOf = (match) => {
        const value = match[1].replace(/[.=]+$/, '');
        const start = match.index + match[0].length - match[1].length;
        return { value, start, end: start + value.length };
    };
    for (const pattern of [KEY_VALUE, BEARER]) {
        for (const match of text.matchAll(pattern)) {
            const { value, start, end } = valueOf(match);
            if (looksLikeSecret(value)) found.push({ start, end });
        }
    }
    for (const match of text.matchAll(PASSWORD)) {
        const { value, start, end } = valueOf(match);
        if (!/^[*•x●#]+$/i.test(value)) found.push({ start, end });
    }
    return found;
}

const DETECTORS = {
    email: detectEmail,
    phone: detectPhone,
    card: detectCard,
    aadhaar: detectAadhaar,
    pan: detectPan,
    ssn: detectSsn,
    iban: detectIban,
    ip: detectIp,
    url: detectUrl,
    dob: detectDob,
    secret: detectSecret
};

/* ---------- Public API ---------- */

function describe(text, span, category) {
    return {
        start: span.start,
        end: span.end,
        category,
        label: span.label || TAGS[category]?.[0] || 'REDACTED',
        text: text.slice(span.start, span.end)
    };
}

// Finds everything in `text` that matches the enabled categories. `extra` holds detections found elsewhere
// (name-detection results and the user's own phrases) as { start, end, category, label }. Overlaps are resolved
// in favour of the more specific category, then the longer match. Returns detections sorted by position.
export function findPII(text, { categories = DEFAULT_CATEGORIES, extra = [] } = {}) {
    const enabled = new Set(categories);
    const candidates = [];
    for (const [category, detect] of Object.entries(DETECTORS)) {
        if (!enabled.has(category)) continue;
        for (const span of detect(text)) candidates.push(describe(text, span, category));
    }
    for (const item of extra) {
        if (item.category === 'custom' || enabled.has(item.category)) candidates.push(describe(text, item, item.category));
    }
    const rank = category => PRIORITY.indexOf(category);
    candidates.sort((a, b) => rank(a.category) - rank(b.category) || (b.end - b.start) - (a.end - a.start) || a.start - b.start);
    const taken = new Uint8Array(text.length + 1);
    const kept = [];
    for (const candidate of candidates) {
        if (candidate.end <= candidate.start) continue;
        let free = true;
        for (let i = candidate.start; i < candidate.end && free; i++) free = !taken[i];
        if (!free) continue;
        taken.fill(1, candidate.start, candidate.end);
        kept.push(candidate);
    }
    return kept.sort((a, b) => a.start - b.start);
}

// Case-insensitive matches of the user's own words; spaces in a phrase match any whitespace.
export function findTerms(text, terms) {
    const found = [];
    for (const term of terms) {
        const phrase = term.trim();
        if (phrase.length < 2) continue;
        const pattern = new RegExp(escapeRegExp(phrase).replace(/\s+/g, '\\s+'), 'gi');
        for (const match of text.matchAll(pattern)) {
            const end = match.index + match[0].length;
            if ((isWordChar(phrase[0]) && isWordChar(text[match.index - 1])) || (isWordChar(phrase.at(-1)) && isWordChar(text[end]))) continue;
            found.push({ start: match.index, end, category: 'custom' });
        }
    }
    return found;
}

function pseudonymKey(detection) {
    const text = detection.text.trim();
    if (detection.category === 'names' || detection.category === 'custom') return text.toLowerCase().replace(/\s+/g, ' ');
    return text.toLowerCase().replace(/[^a-z0-9@]/g, '');
}

// style: 'labels' ([EMAIL]), 'bars' (block characters) or 'pseudonyms' (Person 1, Email 2).
// The same string always gets the same pseudonym within one replacer.
export function makeReplacer(style) {
    const known = new Map();
    const counters = new Map();
    return (detection) => {
        if (style === 'bars') return detection.text.replace(/[^\n]/g, '█');
        if (style === 'pseudonyms') {
            const name = ENTITY_TAGS[detection.label] || TAGS[detection.category]?.[1] || 'Item';
            const key = `${name}|${pseudonymKey(detection)}`;
            if (!known.has(key)) {
                counters.set(name, (counters.get(name) || 0) + 1);
                known.set(key, `${name} ${counters.get(name)}`);
            }
            return known.get(key);
        }
        return `[${detection.label}]`;
    };
}

export function redactText(text, detections, style = 'labels') {
    const replace = makeReplacer(style);
    let output = '';
    let cursor = 0;
    for (const detection of [...detections].sort((a, b) => a.start - b.start)) {
        if (detection.start < cursor) continue;
        output += text.slice(cursor, detection.start) + replace(detection);
        cursor = detection.end;
    }
    return output + text.slice(cursor);
}

export function countByCategory(detections) {
    const counts = new Map();
    for (const detection of detections) counts.set(detection.category, (counts.get(detection.category) || 0) + 1);
    return [...Object.keys(CATEGORY_LABELS)]
        .filter(id => counts.has(id))
        .map(id => ({ id, label: CATEGORY_LABELS[id], count: counts.get(id) }));
}

/* ---------- Names, organisations and places (from the NER model) ---------- */

const ENTITY_LABELS = { PER: 'PERSON', ORG: 'ORG', LOC: 'PLACE' };

// Text pieces of at most `size` characters, cut at line or sentence ends where possible, as { start, end }.
export function chunkForNer(text, size = 800) {
    const chunks = [];
    let start = 0;
    while (start < text.length) {
        let end = Math.min(text.length, start + size);
        if (end < text.length) {
            const window = text.slice(start, end);
            const cut = Math.max(window.lastIndexOf('\n'), window.lastIndexOf('. '), window.lastIndexOf('? '), window.lastIndexOf('! '));
            if (cut > size * 0.4) end = start + cut + 1;
        }
        if (text.slice(start, end).trim()) chunks.push({ start, end });
        start = end;
    }
    return chunks;
}

// The model returns word pieces ("Hit", "##esh") labelled B-PER / I-PER without character offsets. Pieces are
// merged into entities and each one is located in `text` by search, moving forward through the text.
// Only people, organisations and places are kept (the model's "misc" class is not personal data).
export function entitiesFromTokens(tokens, text, { offset = 0, minScore = 0.7 } = {}) {
    const groups = [];
    let current = null;
    for (const token of tokens) {
        const match = /^(?:([BI])-)?([A-Z]+)$/.exec(token.entity ?? token.entity_group ?? '');
        if (!match || typeof token.word !== 'string') {
            current = null;
            continue;
        }
        const [, prefix, type] = match;
        const glued = token.word.startsWith('##');
        const piece = glued ? token.word.slice(2) : token.word;
        const adjacent = current && (token.index == null || current.last == null || token.index === current.last + 1);
        if (current && current.type === type && adjacent && (glued || prefix !== 'B')) {
            current.pieces.push(piece);
            current.scores.push(token.score);
            current.last = token.index;
        } else {
            current = { type, pieces: [piece], scores: [token.score], last: token.index };
            groups.push(current);
        }
    }
    const entities = [];
    let cursor = 0;
    for (const group of groups) {
        const pattern = new RegExp(group.pieces.map(piece => (piece === '[UNK]' ? '\\S' : escapeRegExp(piece))).join('\\s*'), 'gi');
        pattern.lastIndex = cursor;
        let found = null;
        for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
            if (!isWordChar(text[match.index - 1]) && !isWordChar(text[match.index + match[0].length])) {
                found = match;
                break;
            }
        }
        if (!found) continue;
        cursor = found.index + found[0].length;
        const score = group.scores.reduce((sum, value) => sum + value, 0) / group.scores.length;
        const label = ENTITY_LABELS[group.type];
        if (!label || score < minScore || found[0].length < 2 || !/\p{L}/u.test(found[0])) continue;
        entities.push({ start: offset + found.index, end: offset + cursor, category: 'names', label, text: found[0], score });
    }
    return entities;
}

// A name found once is also redacted everywhere else it appears.
export function propagateEntities(text, entities) {
    const result = [...entities];
    const have = new Set(entities.map(entity => `${entity.start}:${entity.end}`));
    const labels = new Map();
    for (const entity of entities) labels.set(entity.text.toLowerCase().replace(/\s+/g, ' '), entity.label);
    for (const [value, label] of labels) {
        if (value.length < 3) continue;
        const pattern = new RegExp(escapeRegExp(value).replace(/ /g, '\\s+'), 'gi');
        for (const match of text.matchAll(pattern)) {
            const end = match.index + match[0].length;
            if (isWordChar(text[match.index - 1]) || isWordChar(text[end]) || have.has(`${match.index}:${end}`)) continue;
            have.add(`${match.index}:${end}`);
            result.push({ start: match.index, end, category: 'names', label, text: match[0], score: 1 });
        }
    }
    return result.sort((a, b) => a.start - b.start);
}

/* ---------- Self-test ---------- */

// Each case lists what must be found as "category:text". `only` limits detection to one category;
// an empty `expect` means nothing may be found at all.
function selfTestCases() {
    const aadhaarBase = '23456789012';
    const aadhaar = aadhaarBase + verhoeffDigit(aadhaarBase);
    const aadhaarSpaced = `${aadhaar.slice(0, 4)} ${aadhaar.slice(4, 8)} ${aadhaar.slice(8)}`;
    const badAadhaar = aadhaarBase + (verhoeffDigit(aadhaarBase) + 1) % 10;
    const badAadhaarSpaced = `${badAadhaar.slice(0, 4)} ${badAadhaar.slice(4, 8)} ${badAadhaar.slice(8)}`;
    const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';    // gitleaks:allow
    const ghp = `ghp_${'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7cF0hJ3kL6'}`;
    return [
        { name: 'email (plus tag, subdomains)', text: 'Write to john.doe+news@mail.example.co.uk today.', expect: ['email:john.doe+news@mail.example.co.uk'] },
        { name: 'email: file name is not an email', text: 'Use the icon@2x.png asset.', expect: [] },
        { name: 'phone: Indian with +91', text: 'Call +91 98765 43210 now.', expect: ['phone:+91 98765 43210'] },
        { name: 'phone: plain Indian mobile', text: 'Mobile 9876543210.', expect: ['phone:9876543210'] },
        { name: 'phone: US with brackets', text: 'Office (415) 555-2671 ext 4.', expect: ['phone:(415) 555-2671'] },
        { name: 'phone: UK landline', text: 'Dial +44 20 7946 0958 please.', expect: ['phone:+44 20 7946 0958'] },
        { name: 'phone: Indian landline inside brackets', text: 'Reach us (office: 020 2567 8901) today.', expect: ['phone:020 2567 8901'] },
        { name: 'phone: after other digits', text: 'Invoice 2024 9876543210', expect: ['phone:9876543210'] },
        { name: 'phone: plain 10-digit ID is not a phone', text: 'Order 1234567890 shipped.', expect: [] },
        { name: 'phone: dates, years and prices are not phones', text: 'On 2024-03-12 the price was 1,234,567.50 in 1999 and 2001.', expect: [] },
        { name: 'phone: ISBN is not a phone', text: 'ISBN 0-306-40615-2', expect: [] },
        { name: 'card: Visa test number', text: 'Card 4111 1111 1111 1111 exp 12/27', expect: ['card:4111 1111 1111 1111'] },
        { name: 'card: Mastercard with dashes', text: '5500-0000-0000-0004', expect: ['card:5500-0000-0000-0004'] },
        { name: 'card: Amex 4-6-5', text: 'Amex 3782 822463 10005.', expect: ['card:3782 822463 10005'] },
        { name: 'card: fails Luhn', text: 'Ref 4111 1111 1111 1112', expect: [] },
        { name: 'aadhaar: valid Verhoeff number', text: `Aadhaar ${aadhaarSpaced}`, expect: [`aadhaar:${aadhaarSpaced}`] },
        { name: 'aadhaar: wrong check digit', text: `Aadhaar ${badAadhaarSpaced}`, only: 'aadhaar', expect: [] },
        { name: 'pan: valid format', text: 'PAN ABCPE1234F issued.', expect: ['pan:ABCPE1234F'] },
        { name: 'pan: wrong holder type letter', text: 'Code ABCZE1234F', only: 'pan', expect: [] },
        { name: 'ssn: hyphenated', text: 'SSN 123-45-6789.', expect: ['ssn:123-45-6789'] },
        { name: 'ssn: invalid areas are rejected', text: '000-12-3456 666-12-3456 900-12-3456', only: 'ssn', expect: [] },
        { name: 'iban: GB example', text: 'IBAN GB82 WEST 1234 5698 7654 32 for rent', expect: ['iban:GB82 WEST 1234 5698 7654 32'] },
        { name: 'iban: DE example', text: 'DE89370400440532013000', expect: ['iban:DE89370400440532013000'] },
        { name: 'iban: bad checksum', text: 'GB82 WEST 1234 5698 7654 33', only: 'iban', expect: [] },
        { name: 'ip: IPv4', text: 'Server 192.168.1.25 is up', expect: ['ip:192.168.1.25'] },
        { name: 'ip: IPv6', text: 'Host 2001:db8::ff00:42:8329 replied', expect: ['ip:2001:db8::ff00:42:8329'] },
        { name: 'ip: bad octet, clock time and version are not IPs', text: 'Seen 999.1.1.1 at 10:30:45 on v1.2.3', expect: [] },
        { name: 'url: trailing punctuation is left out', text: 'See (https://example.com/a?b=1). Or www.example.org/x, thanks', expect: ['url:https://example.com/a?b=1', 'url:www.example.org/x'] },
        { name: 'dob: numeric date after DOB', text: 'DOB: 14/03/1990', expect: ['dob:14/03/1990'] },
        { name: 'dob: written date after born on', text: 'She was born on 5 March 1985.', expect: ['dob:5 March 1985'] },
        { name: 'dob: ISO date after date of birth', text: 'Date of Birth - 1990-03-14', expect: ['dob:1990-03-14'] },
        { name: 'dob: a date without a birth keyword is kept', text: 'The meeting is on 14/03/1990.', expect: [] },
        { name: 'secret: AWS access key', text: 'key AKIAIOSFODNN7EXAMPLE here', expect: ['secret:AKIAIOSFODNN7EXAMPLE'] },
        { name: 'secret: GitHub token', text: `token ${ghp}`, expect: [`secret:${ghp}`] },
        { name: 'secret: JWT', text: `Authorization header ${jwt} end`, expect: [`secret:${jwt}`] },
        { name: 'secret: api_key assignment', text: 'api_key=3f9a1c7e5b2d48a6b0c4d9e1f2a3b4c5', expect: ['secret:3f9a1c7e5b2d48a6b0c4d9e1f2a3b4c5'] },    // gitleaks:allow
        { name: 'secret: password assignment', text: 'password: hunter2!', expect: ['secret:hunter2!'] },
        { name: 'secret: placeholder is not a key', text: 'api_key = your_api_key_here_please', only: 'secret', expect: [] },
        { name: 'plain prose has no detections', text: 'The quick brown fox jumps over 13 lazy dogs in 2024 at 10:30 near Route 66.', expect: [] },
        { name: 'overlap: card beats phone, URL beats email', text: 'Pay 4111 1111 1111 1111 via https://x.example.com/?u=a@b.com', expect: ['card:4111 1111 1111 1111', 'url:https://x.example.com/?u=a@b.com'] }
    ];
}

export function selfTest() {
    return selfTestCases().map((testCase) => {
        const found = findPII(testCase.text, testCase.only ? { categories: [testCase.only] } : {})
            .map(detection => `${detection.category}:${detection.text}`);
        const missing = testCase.expect.filter(item => !found.includes(item));
        const extra = found.filter(item => !testCase.expect.includes(item));
        return {
            name: testCase.name,
            ok: !missing.length && !extra.length,
            detail: missing.length || extra.length
                ? `missing [${missing.join(', ')}], unexpected [${extra.join(', ')}]`
                : (found.length ? `found ${found.join(', ')}` : 'nothing found, as expected')
        };
    });
}
