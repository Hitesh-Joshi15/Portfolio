export const READING_WPM = 238;
export const SPEAKING_WPM = 150;

export const STOP_WORDS = new Set(`a about above after again against all also am an and any are aren't as at be because been before being below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers herself him himself his how how's i i'd i'll i'm i've if in into is isn't it it's its itself just let's me more most mustn't my myself no nor not now of off on once only or other ought our ours ourselves out over own same shan't she she'd she'll she's should shouldn't so some such than that that's the their theirs them themselves then there there's these they they'd they'll they're they've this those through to too under until up very was wasn't we we'd we'll we're we've were weren't what what's when when's where where's which while who who's whom why why's will with won't would wouldn't you you'd you'll you're you've your yours yourself yourselves`.split(/\s+/));

const LETTER = /[\p{L}\p{N}]/u;
const segmenters = {};

function segmenter(granularity) {
    if (typeof Intl === 'undefined' || !Intl.Segmenter) return null;
    return segmenters[granularity] ??= new Intl.Segmenter(undefined, { granularity });
}

export const normaliseWord = word => word.toLowerCase().replace(/[’‘]/g, "'").replace(/^['-]+|['-]+$/g, '');

// Words plus their start offsets. Intl.Segmenter handles scripts without spaces
// (Chinese, Japanese, Thai); in-word hyphens are glued so "well-known" is one word.
function tokenizeWords(text) {
    const words = [];
    const starts = [];
    const seg = segmenter('word');
    if (!seg) {
        for (const match of text.matchAll(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu)) {
            words.push(match[0]);
            starts.push(match.index);
        }
        return { words, starts };
    }
    let wordEnd = -1;
    let hyphenAt = -1;
    for (const { segment, index, isWordLike } of seg.segment(text)) {
        if (isWordLike) {
            if (hyphenAt >= 0 && hyphenAt === index - 1 && wordEnd === hyphenAt) {
                words[words.length - 1] += `-${segment}`;
            } else {
                words.push(segment);
                starts.push(index);
            }
            wordEnd = index + segment.length;
        } else if (segment === '-' && index === wordEnd) {
            hyphenAt = index;
        }
    }
    return { words, starts };
}

function sentenceRanges(text) {
    const seg = segmenter('sentence');
    const ranges = [];
    if (seg) {
        for (const { segment, index } of seg.segment(text)) ranges.push({ start: index, text: segment });
    } else {
        for (const match of text.matchAll(/[^.!?…。！？\n]+(?:[.!?…。！？]+["'”’)\]]*|\n|$)/gu)) {
            ranges.push({ start: match.index, text: match[0] });
        }
    }
    return ranges.filter(range => LETTER.test(range.text));
}

function countCharacters(text) {
    const seg = segmenter('grapheme');
    if (seg && /[\p{M}\u200d\ufe0f\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}]/u.test(text)) return [...seg.segment(text)].length;
    return text.length - (text.match(/[\ud800-\udbff][\udc00-\udfff]/g)?.length ?? 0);
}

function syllables(word) {
    const letters = word.toLowerCase().replace(/[^a-z]/g, '');
    if (letters.length <= 3) return letters ? 1 : 0;
    const stem = letters.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    return Math.max(1, stem.match(/[aeiouy]{1,2}/g)?.length ?? 0);
}

function longestSentence(sentences, starts) {
    let best = null;
    let w = 0;
    for (const { start, text } of sentences) {
        const end = start + text.length;
        while (w < starts.length && starts[w] < start) w++;
        let count = 0;
        while (w + count < starts.length && starts[w + count] < end) count++;
        w += count;
        if (!best || count > best.words) best = { words: count, text: text.trim() };
    }
    return best;
}

// Flesch reading ease only makes sense for English, so other languages return null.
function fleschScore(words, sentenceCount) {
    const latin = words.filter(word => /\p{Script=Latin}/u.test(word));
    if (!latin.length || !sentenceCount || latin.length / words.length < 0.8) return null;
    const stops = latin.filter(word => STOP_WORDS.has(normaliseWord(word))).length;
    if (latin.length >= 10 && stops / latin.length < 0.15) return null;
    const totalSyllables = latin.reduce((sum, word) => sum + syllables(word), 0);
    const score = 206.835 - 1.015 * (latin.length / sentenceCount) - 84.6 * (totalSyllables / latin.length);
    return Math.max(0, Math.min(100, Math.round(score)));
}

export function analyze(text) {
    const { words, starts } = tokenizeWords(text);
    const sentences = sentenceRanges(text);
    const characters = countCharacters(text);
    const lines = text ? text.split(/\r\n|\r|\n/).length - (/\n$/.test(text) ? 1 : 0) : 0;
    return {
        words: words.length,
        wordList: words,
        characters,
        charactersNoSpaces: characters - (text.match(/\s/g)?.length ?? 0),
        sentences: sentences.length,
        paragraphs: text.split(/\n\s*\n/).filter(part => part.trim()).length,
        lines,
        readingSeconds: words.length / READING_WPM * 60,
        speakingSeconds: words.length / SPEAKING_WPM * 60,
        longestSentence: longestSentence(sentences, starts),
        flesch: fleschScore(words, sentences.length)
    };
}

export function keywordDensity(words, ignoreStopWords, limit = 10) {
    const counts = new Map();
    for (const raw of words) {
        const word = normaliseWord(raw);
        if (!word || (ignoreStopWords && STOP_WORDS.has(word))) continue;
        counts.set(word, (counts.get(word) ?? 0) + 1);
    }
    return [...counts]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, limit)
        .map(([word, count]) => ({ word, count, percent: count / words.length * 100 }));
}

export function formatDuration(seconds, hasWords) {
    const total = Math.round(seconds);
    if (total === 0) return hasWords ? '< 1 sec' : '0 sec';
    if (total < 60) return `${total} sec`;
    const minutes = Math.floor(total / 60);
    if (minutes < 60) return `${minutes} min ${total % 60} sec`;
    return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export function fleschLabel(score) {
    if (score >= 90) return 'Very easy';
    if (score >= 80) return 'Easy';
    if (score >= 70) return 'Fairly easy';
    if (score >= 60) return 'Plain English';
    if (score >= 50) return 'Fairly difficult';
    if (score >= 30) return 'Difficult';
    return 'Very difficult';
}
