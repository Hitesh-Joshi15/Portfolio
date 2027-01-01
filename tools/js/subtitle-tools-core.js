const TIME = '(?:(\\d+):)?(\\d{1,2}):(\\d{1,2})(?:[,.](\\d+))?';
const TIMING_LINE = new RegExp(`^\\s*${TIME}\\s*--?>\\s*${TIME}(.*)$`);
const TIME_ONLY = new RegExp(`^\\s*${TIME}\\s*$`);
const TAGS = /<\/?[a-z][^>]*>|<\d{1,2}:\d{2}[:.\d]*>|\{\\[^}]*\}/gi;
const VTT_ONLY_TAGS = /<\/?(?:v|c|lang|ruby|rt)(?:[.\s][^>]*)?>|<\d{1,2}:\d{2}[:.\d]*>/gi;
const SOUND = /\[[^\]]*\]|\([^)]*\)/g;
const BLANK_LINE = /^[-\s♪♫#]*$/;
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ', '&lrm;': '', '&rlm;': '' };
const NTSC_RATES = { 23.976: 24000 / 1001, 29.97: 30000 / 1001 };

function toMilliseconds(hours, minutes, seconds, fraction) {
    const millis = fraction ? Number(fraction.slice(0, 3).padEnd(3, '0')) : 0;
    return ((Number(hours || 0) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 + millis;
}

export function parseTime(value) {
    const match = TIME_ONLY.exec(value);
    return match ? toMilliseconds(match[1], match[2], match[3], match[4]) : null;
}

export function formatTime(milliseconds, separator = ',') {
    const total = Math.max(0, Math.round(milliseconds));
    const pad = (number, width = 2) => String(number).padStart(width, '0');
    const clock = [Math.floor(total / 3600000), Math.floor(total / 60000) % 60, Math.floor(total / 1000) % 60];
    return `${clock.map(part => pad(part)).join(':')}${separator}${pad(total % 1000, 3)}`;
}

function sniffEncoding(bytes) {
    if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return 'utf-8';
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return 'utf-16le';
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) return 'utf-16be';
    if (bytes.length > 3 && bytes[0] && !bytes[1] && bytes[2] && !bytes[3]) return 'utf-16le';
    return '';
}

function decodeUtf8Strict(bytes) {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return null;
    }
}

// The Encoding Standard treats "iso-8859-1" as windows-1252, so real Latin-1 is decoded by hand.
function decodeLatin1(bytes) {
    const chunks = [];
    for (let offset = 0; offset < bytes.length; offset += 8192) {
        chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
    }
    return chunks.join('');
}

export function decodeBytes(bytes, encoding = 'auto') {
    const sniffed = sniffEncoding(bytes);
    let label = encoding;
    if (encoding === 'auto') {
        label = sniffed;
        if (!label) {
            const strict = decodeUtf8Strict(bytes);
            if (strict !== null) return { text: strict, encoding: 'utf-8' };
            label = 'windows-1252';
        }
    } else if (encoding === 'utf-16') {
        label = sniffed.startsWith('utf-16') ? sniffed : 'utf-16le';
    }
    const text = label === 'iso-8859-1' ? decodeLatin1(bytes) : new TextDecoder(label).decode(bytes);
    return { text, encoding: label };
}

export function parseSubtitles(source) {
    const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const cues = [];
    let current = null;
    for (const line of text.split('\n')) {
        const timing = TIMING_LINE.exec(line);
        if (timing) {
            // A numeric last line directly above a timing line is the next cue's number, not text.
            if (current && /^\d+$/.test(current.lines.at(-1) ?? '')) current.lines.pop();
            current = {
                start: toMilliseconds(...timing.slice(1, 5)),
                end: toMilliseconds(...timing.slice(5, 9)),
                settings: timing[9].trim(),
                lines: []
            };
            cues.push(current);
        } else if (!line.trim()) {
            current = null;
        } else if (current) {
            current.lines.push(line.trimEnd());
        }
    }
    return {
        format: /^\s*WEBVTT/.test(text) ? 'vtt' : 'srt',
        cues: cues.map(({ lines, ...cue }) => ({ ...cue, text: lines.join('\n') }))
    };
}

function cleanText(text) {
    return text.split('\n').map(line => line.trim()).filter(Boolean).join('\n');
}

function toSrtText(text) {
    return cleanText(text.replace(VTT_ONLY_TAGS, '')).replace(/&(?:amp|lt|gt|nbsp|lrm|rlm);/g, entity => ENTITIES[entity]);
}

function toVttText(text) {
    return cleanText(text)
        .replace(/&(?!(?:amp|lt|gt|nbsp|lrm|rlm|#\d+|#x[\da-f]+);)/gi, '&amp;')
        .replace(/<(?![/a-z\d])/gi, '&lt;')
        .replace(/-->/g, '->');
}

export function toSrt(cues) {
    const blocks = cues.map((cue, index) => (
        `${index + 1}\n${formatTime(cue.start)} --> ${formatTime(cue.end)}\n${toSrtText(cue.text)}`
    ));
    return `${blocks.join('\n\n')}\n`;
}

export function toVtt(cues) {
    const blocks = cues.map((cue) => {
        const settings = cue.settings ? ` ${cue.settings}` : '';
        return `${formatTime(cue.start, '.')} --> ${formatTime(cue.end, '.')}${settings}\n${toVttText(cue.text)}`;
    });
    return `WEBVTT\n\n${blocks.join('\n\n')}\n`;
}

export function findIssues(cues) {
    return cues.map((cue, index) => {
        const issues = [];
        if (cue.end <= cue.start) issues.push('zero length');
        if (index + 1 < cues.length && cue.end > cues[index + 1].start) issues.push('overlap');
        if (!cue.text.replace(TAGS, '').trim()) issues.push('empty');
        return issues;
    });
}

function retime(cues, convert) {
    return cues
        .map(cue => ({ ...cue, start: Math.round(convert(cue.start)), end: Math.round(convert(cue.end)) }))
        .filter(cue => cue.end > 0)
        .map(cue => ({ ...cue, start: Math.max(0, cue.start) }));
}

export function shiftCues(cues, delta) {
    return retime(cues, time => time + delta);
}

// Maps two current reference times onto their corrected times, stretching everything in between.
export function syncCues(cues, from1, to1, from2, to2) {
    if (from1 === from2) throw new Error('The two current times must be different.');
    const scale = (to2 - to1) / (from2 - from1);
    if (!(scale > 0)) throw new Error('The corrected times must be in the same order as the current times.');
    return retime(cues, time => to1 + (time - from1) * scale);
}

export function changeFrameRate(cues, fromRate, toRate) {
    const rate = value => NTSC_RATES[value] ?? Number(value);
    const ratio = rate(fromRate) / rate(toRate);
    return retime(cues, time => time * ratio);
}

export function fixTiming(cues) {
    const sorted = [...cues].sort((a, b) => a.start - b.start);
    const reordered = sorted.some((cue, index) => cue !== cues[index]);
    const fixed = sorted.map(cue => ({ ...cue }));
    const touched = new Set();
    let previous = null;
    for (const cue of fixed) {
        if (previous && cue.start < previous.end) {
            if (cue.start > previous.start) {
                previous.end = cue.start;
                touched.add(previous);
            } else {
                cue.start = previous.end;
                touched.add(cue);
            }
        }
        if (cue.end <= cue.start) {
            cue.end = cue.start + Math.min(7000, Math.max(1000, cue.text.length * 60));
            touched.add(cue);
        }
        previous = cue;
    }
    return { cues: fixed, changed: touched.size, reordered };
}

function mapText(cues, convert) {
    let changed = 0;
    const mapped = cues.map((cue) => {
        const text = convert(cue.text);
        if (text !== cue.text) changed++;
        return { ...cue, text };
    });
    return { cues: mapped, changed };
}

export function removeTags(cues) {
    return mapText(cues, text => cleanText(text.replace(TAGS, '')));
}

// Drops cues that only contained [bracketed] or (parenthesised) sound descriptions.
export function removeSoundCues(cues) {
    const stripped = mapText(cues, text => text
        .replace(SOUND, '')
        .split('\n')
        .map(line => line.trim())
        .filter(line => !BLANK_LINE.test(line.replace(TAGS, '')))
        .join('\n'));
    const kept = stripped.cues.filter((cue, index) => cue.text.trim() || !cues[index].text.trim());
    return { cues: kept, changed: stripped.changed, dropped: stripped.cues.length - kept.length };
}

export function removeEmptyCues(cues) {
    const kept = cues.filter(cue => cue.text.replace(TAGS, '').trim());
    return { cues: kept, dropped: cues.length - kept.length };
}

export function findReplace(cues, find, replacement, { matchCase = false, regex = false } = {}) {
    if (!find) throw new Error('Enter the text to find.');
    const source = regex ? find : find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(source, `g${matchCase ? '' : 'i'}m`);
    let matches = 0;
    const result = mapText(cues, (text) => {
        matches += text.match(pattern)?.length ?? 0;
        return text.replace(pattern, regex ? replacement : () => replacement);
    });
    return { cues: result.cues, matches, changed: result.changed };
}

export function mergeCues(first, second, offset) {
    return [...first, ...retime(second, time => time + offset)].sort((a, b) => a.start - b.start || a.end - b.end);
}
