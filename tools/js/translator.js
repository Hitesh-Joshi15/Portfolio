import {
    initPage, setStatus, setProgress, downloadBlob, copyText, errorMessage, baseName
} from './common.js';
import { createWorkerClient, readDocument } from './ai-client.js';

initPage();

const $ = id => document.getElementById(id);

const NLLB_MODEL = 'Xenova/nllb-200-distilled-600M';
const NLLB_MB = 870;
const MAX_CHARS = 60000;
const PIECE_LIMIT = 400;

// Download size in MB of each Opus-MT pair (encoder + decoder + tokenizer, 8-bit).
const PAIR_MB = {
    'en-hi': 115, 'hi-en': 114, 'en-fr': 111, 'fr-en': 111, 'en-de': 109, 'de-en': 109, 'en-es': 117, 'es-en': 117,
    'en-it': 134, 'it-en': 134, 'en-ru': 117, 'ru-en': 117, 'en-zh': 117, 'zh-en': 117, 'en-ar': 116, 'ar-en': 116,
    'en-nl': 119, 'nl-en': 119, 'en-sv': 108, 'sv-en': 108, 'en-da': 110, 'da-en': 110, 'en-fi': 117, 'fi-en': 111,
    'en-cs': 114, 'cs-en': 114, 'en-hu': 114, 'hu-en': 114, 'en-ro': 111, 'en-vi': 104, 'vi-en': 104, 'en-id': 106,
    'id-en': 106, 'en-uk': 115, 'uk-en': 115, 'en-af': 109, 'af-en': 109, 'ko-en': 117, 'tr-en': 114, 'pl-en': 115,
    'th-en': 116, 'es-fr': 129, 'fr-es': 129, 'de-fr': 113, 'fr-de': 113, 'de-es': 113, 'es-de': 113, 'it-fr': 111,
    'es-it': 110, 'it-es': 110
};

// [NLLB (FLORES-200) code, name, BCP-47 tag, has an Opus-MT pair]
const LANGUAGES = [
    ['eng_Latn', 'English', 'en', 1], ['hin_Deva', 'Hindi', 'hi', 1], ['guj_Gujr', 'Gujarati', 'gu'], ['mar_Deva', 'Marathi', 'mr'],
    ['ben_Beng', 'Bengali', 'bn'], ['tam_Taml', 'Tamil', 'ta'], ['tel_Telu', 'Telugu', 'te'], ['kan_Knda', 'Kannada', 'kn'],
    ['mal_Mlym', 'Malayalam', 'ml'], ['pan_Guru', 'Punjabi', 'pa'], ['urd_Arab', 'Urdu', 'ur'], ['npi_Deva', 'Nepali', 'ne'],
    ['sin_Sinh', 'Sinhala', 'si'], ['asm_Beng', 'Assamese', 'as'], ['ory_Orya', 'Odia', 'or'], ['san_Deva', 'Sanskrit', 'sa'],
    ['mai_Deva', 'Maithili', 'mai'], ['bho_Deva', 'Bhojpuri', 'bho'], ['snd_Arab', 'Sindhi', 'sd'],
    ['arb_Arab', 'Arabic', 'ar', 1], ['pes_Arab', 'Persian', 'fa'], ['heb_Hebr', 'Hebrew', 'he'], ['tur_Latn', 'Turkish', 'tr', 1],
    ['fra_Latn', 'French', 'fr', 1], ['deu_Latn', 'German', 'de', 1], ['spa_Latn', 'Spanish', 'es', 1], ['por_Latn', 'Portuguese', 'pt'],
    ['ita_Latn', 'Italian', 'it', 1], ['nld_Latn', 'Dutch', 'nl', 1], ['cat_Latn', 'Catalan', 'ca'], ['ron_Latn', 'Romanian', 'ro', 1],
    ['rus_Cyrl', 'Russian', 'ru', 1], ['ukr_Cyrl', 'Ukrainian', 'uk', 1], ['pol_Latn', 'Polish', 'pl', 1], ['ces_Latn', 'Czech', 'cs', 1],
    ['slk_Latn', 'Slovak', 'sk'], ['hun_Latn', 'Hungarian', 'hu', 1], ['bul_Cyrl', 'Bulgarian', 'bg'], ['srp_Cyrl', 'Serbian', 'sr'],
    ['hrv_Latn', 'Croatian', 'hr'], ['ell_Grek', 'Greek', 'el'], ['swe_Latn', 'Swedish', 'sv', 1], ['dan_Latn', 'Danish', 'da', 1],
    ['nob_Latn', 'Norwegian', 'nb'], ['fin_Latn', 'Finnish', 'fi', 1], ['est_Latn', 'Estonian', 'et'], ['lvs_Latn', 'Latvian', 'lv'],
    ['lit_Latn', 'Lithuanian', 'lt'], ['isl_Latn', 'Icelandic', 'is'], ['gle_Latn', 'Irish', 'ga'], ['cym_Latn', 'Welsh', 'cy'],
    ['zho_Hans', 'Chinese (Simplified)', 'zh-Hans', 1], ['zho_Hant', 'Chinese (Traditional)', 'zh-Hant'], ['jpn_Jpan', 'Japanese', 'ja'],
    ['kor_Hang', 'Korean', 'ko', 1], ['vie_Latn', 'Vietnamese', 'vi', 1], ['tha_Thai', 'Thai', 'th', 1], ['ind_Latn', 'Indonesian', 'id', 1],
    ['zsm_Latn', 'Malay', 'ms'], ['tgl_Latn', 'Filipino', 'tl'], ['mya_Mymr', 'Burmese', 'my'], ['khm_Khmr', 'Khmer', 'km'],
    ['lao_Laoo', 'Lao', 'lo'], ['khk_Cyrl', 'Mongolian', 'mn'], ['kaz_Cyrl', 'Kazakh', 'kk'], ['uzn_Latn', 'Uzbek', 'uz'],
    ['swh_Latn', 'Swahili', 'sw'], ['afr_Latn', 'Afrikaans', 'af', 1], ['amh_Ethi', 'Amharic', 'am'], ['hau_Latn', 'Hausa', 'ha'],
    ['yor_Latn', 'Yoruba', 'yo'], ['zul_Latn', 'Zulu', 'zu'], ['som_Latn', 'Somali', 'so']
].map(([code, name, tag, opus]) => ({ code, name, tag, opus: opus ? tag.split('-')[0] : '' }));

const BY_CODE = new Map(LANGUAGES.map(language => [language.code, language]));
const RTL = new Set(['arb_Arab', 'urd_Arab', 'pes_Arab', 'heb_Hebr', 'snd_Arab']);
const NO_SPACES = new Set(['zho_Hans', 'zho_Hant', 'jpn_Jpan']);
const LIST_MARKER = /^(\s*(?:[-*•–]|\d{1,3}[.)])\s+)(.*)$/;
const ABBREVIATION = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|e\.g|i\.e|No|Inc|Ltd|Co|Fig)|\b[A-Z])\.$/;

const ENGINE_NOTES = {
    fast: 'One small model per language pair, so you download only the pair you pick (about 100 to 135 MB). It is quick, and it covers common European languages plus Hindi, Arabic, Russian, Chinese and a few more. Gujarati, Marathi, Tamil, Bengali, Urdu and most other Indian languages have no fast pair (Hindi and English do), so use the 200-language engine for those.',
    nllb: `One larger model (NLLB-200, 600M parameters) that translates between any two of its languages, including Gujarati, Marathi, Tamil, Telugu, Bengali, Urdu and many more that have no fast pair. It is a one-time download of about ${NLLB_MB} MB, then it is cached by your browser. It needs more memory and is slower than the fast pairs, especially on a CPU.`
};

const from = $('from');
const to = $('to');
const source = $('source');
const output = $('output');
const status = $('status');
const progress = $('progress');
const client = createWorkerClient(new URL('./translate-worker.js', import.meta.url), { status, progress });

let engine = 'fast';
let busy = false;
let currentModel = null;
let sourceName = 'translation';
let resultText = '';
let activeCall = null;
let phase = '';
let stopRequested = false;
let infoToken = 0;

/* ---------- Languages ---------- */

const pairKey = (a, b) => `${BY_CODE.get(a).opus}-${BY_CODE.get(b).opus}`;

function pairAvailable(a, b) {
    if (a === b) return false;
    return engine === 'nllb' || (BY_CODE.get(a).opus && BY_CODE.get(b).opus && pairKey(a, b) in PAIR_MB);
}

function fillOptions(select, languages, preferred) {
    select.replaceChildren(...languages.map((language) => {
        const option = document.createElement('option');
        option.value = language.code;
        option.textContent = language.name;
        return option;
    }));
    select.value = languages.some(language => language.code === preferred) ? preferred : languages[0]?.code ?? '';
}

function fillSelects(preferredFrom = from.value, preferredTo = to.value) {
    const sources = LANGUAGES.filter(language => LANGUAGES.some(other => pairAvailable(language.code, other.code)));
    fillOptions(from, sources, preferredFrom);
    fillTargets(preferredTo);
}

function fillTargets(preferred = to.value) {
    fillOptions(to, LANGUAGES.filter(language => pairAvailable(from.value, language.code)), preferred);
    updateLanguageAttributes();
    updateModelInfo();
}

function updateLanguageAttributes() {
    for (const [element, code] of [[source, from.value], [output, to.value]]) {
        element.lang = BY_CODE.get(code)?.tag ?? '';
        element.dir = RTL.has(code) ? 'rtl' : 'auto';
    }
}

function modelFor(a, b) {
    return engine === 'nllb' ? NLLB_MODEL : `Xenova/opus-mt-${pairKey(a, b)}`;
}

async function isCached(model) {
    try {
        if (!(await caches.has('transformers-cache'))) return false;
        const cache = await caches.open('transformers-cache');
        return (await cache.keys()).some(request => request.url.includes(`/${model}/`) && request.url.includes('decoder_model_merged_quantized'));
    } catch {
        return false;
    }
}

async function updateModelInfo() {
    const info = $('modelInfo');
    if (!from.value || !to.value) return;
    const reverse = pairAvailable(to.value, from.value);
    $('swap').disabled = busy || !reverse;
    const fromName = BY_CODE.get(from.value).name;
    const toName = BY_CODE.get(to.value).name;
    const model = modelFor(from.value, to.value);
    const size = engine === 'nllb' ? NLLB_MB : PAIR_MB[pairKey(from.value, to.value)];
    const swapNote = reverse ? '' : ` Swap is unavailable because ${toName} to ${fromName} has no fast pair.`;
    const token = ++infoToken;
    info.textContent = `${fromName} to ${toName}: ${model}, about ${size} MB, downloaded once.${swapNote}`;
    const loaded = model === currentModel;
    const cached = loaded || await isCached(model);
    if (token === infoToken && cached) info.textContent = `${fromName} to ${toName}: ${model}, ${loaded ? 'loaded and ready' : 'already downloaded on this device'}.${swapNote}`;
}

function setEngine(next) {
    engine = next;
    $('engineFast').setAttribute('aria-pressed', String(next === 'fast'));
    $('engineNllb').setAttribute('aria-pressed', String(next === 'nllb'));
    $('engineNote').textContent = ENGINE_NOTES[next];
    $('confirm').hidden = true;
    fillSelects();
}

$('engineFast').addEventListener('click', () => setEngine('fast'));
$('engineNllb').addEventListener('click', () => setEngine('nllb'));
from.addEventListener('change', () => fillTargets());
to.addEventListener('change', () => { updateLanguageAttributes(); updateModelInfo(); });

$('swap').addEventListener('click', () => {
    const [a, b] = [from.value, to.value];
    from.value = b;
    fillTargets(a);
    if (resultText) {
        source.value = resultText;
        showResult('');
        updateCounts();
    }
});

/* ---------- Splitting ---------- */

function packParts(parts, separator) {
    const packed = [];
    for (const part of parts) {
        const last = packed.at(-1);
        if (last !== undefined && last.length + separator.length + part.length <= PIECE_LIMIT) packed[packed.length - 1] = `${last}${separator}${part}`;
        else packed.push(part);
    }
    return packed;
}

function limitLength(piece) {
    if (piece.length <= PIECE_LIMIT) return [piece];
    const clauses = piece.split(/(?<=[,;:،])\s+/);
    const parts = clauses.flatMap(clause => clause.length <= PIECE_LIMIT ? [clause] : clause.split(/\s+/).reduce((lines, word) => {
        if (lines.length && lines.at(-1).length + word.length < PIECE_LIMIT) lines[lines.length - 1] += ` ${word}`;
        else lines.push(word);
        return lines;
    }, []));
    return packParts(parts, ' ');
}

export function splitSentences(paragraph) {
    const raw = paragraph.split(/(?<=[.!?…؟۔।]["'”’)\]]*)\s+|(?<=[。！？])\s*/).filter(sentence => sentence.trim());
    const merged = [];
    for (const sentence of raw) {
        if (merged.length && ABBREVIATION.test(merged.at(-1))) merged[merged.length - 1] += ` ${sentence}`;
        else merged.push(sentence);
    }
    return merged.flatMap(limitLength);
}

// Lines keep their own breaks and list markers; each line becomes a few short pieces.
export function planText(text) {
    const items = [];
    const lines = text.split(/\r?\n/).map((line) => {
        const marker = LIST_MARKER.exec(line);
        const body = (marker ? marker[2] : line).trim();
        const indices = body ? splitSentences(body).map(piece => items.push({ text: piece, translate: /[\p{L}\p{N}]/u.test(piece), result: null }) - 1) : [];
        return { prefix: body ? (marker ? marker[1] : line.match(/^\s*/)[0]) : '', indices };
    });
    return { items, lines };
}

function assemble(plan, separator) {
    return plan.lines.map(({ prefix, indices }) => {
        const pieces = indices.map(index => plan.items[index]).map(item => item.translate ? item.result : item.text).filter(text => text != null);
        return pieces.length ? prefix + pieces.join(separator) : '';
    }).join('\n').replace(/\s+$/, '');
}

/* ---------- Output ---------- */

function showResult(text) {
    resultText = text;
    output.textContent = text;
    $('copy').disabled = !text;
    $('download').disabled = !text;
    $('outputCount').textContent = `${text.length.toLocaleString()} characters`;
}

function updateCounts() {
    const length = source.value.length;
    $('sourceCount').textContent = `${length.toLocaleString()} characters${length > MAX_CHARS ? `. Only the first ${MAX_CHARS.toLocaleString()} will be translated` : ''}`;
}

source.addEventListener('input', updateCounts);
$('clear').addEventListener('click', () => {
    source.value = '';
    sourceName = 'translation';
    showResult('');
    updateCounts();
    setStatus(status, 'Cleared.');
    source.focus();
});
$('copy').addEventListener('click', event => copyText(resultText, event.currentTarget));
$('download').addEventListener('click', () => {
    downloadBlob(new Blob([resultText], { type: 'text/plain;charset=utf-8' }), `${sourceName}-${BY_CODE.get(to.value).tag}.txt`);
});

$('openFile').addEventListener('click', () => $('sourceFile').click());
$('sourceFile').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
        setStatus(status, `Reading ${file.name}…`);
        const { text } = await readDocument(file, { onPage: (page, total) => setStatus(status, `Reading ${file.name}: page ${page} of ${total}…`) });
        if (!text.trim()) throw new Error('the file is empty');
        source.value = text;
        sourceName = baseName(file.name);
        showResult('');
        updateCounts();
        setStatus(status, `Loaded ${file.name}. Choose the languages and press Translate.`, 'ok');
    } catch (error) {
        setStatus(status, `Could not read ${file.name}: ${errorMessage(error)}.`, 'error');
    }
});

/* ---------- Translating ---------- */

function setBusy(value) {
    busy = value;
    for (const element of [$('translate'), from, to, $('engineFast'), $('engineNllb'), $('openFile'), $('clear')]) element.disabled = value;
    source.readOnly = value;
    $('stop').hidden = !value;
    $('swap').disabled = value || !pairAvailable(to.value, from.value);
}

function askToDownload() {
    $('confirmText').textContent = `The 200-language model is about ${NLLB_MB} MB. It downloads once, is stored by your browser, and needs roughly 1.5 GB of free memory while it runs. Download it now and translate?`;
    $('confirm').hidden = false;
    $('confirmYes').focus();
    setStatus(status, 'Confirm the large download to continue.');
}

$('confirmNo').addEventListener('click', () => {
    $('confirm').hidden = true;
    setStatus(status, 'Download cancelled. Pick the fast engine for a smaller download.');
    $('translate').focus();
});
$('confirmYes').addEventListener('click', () => {
    $('confirm').hidden = true;
    run();
});

$('translate').addEventListener('click', async () => {
    if (!source.value.trim()) {
        setStatus(status, 'Type or paste some text, or open a file, then press Translate.', 'error');
        source.focus();
        return;
    }
    if (from.value === to.value || !pairAvailable(from.value, to.value)) {
        setStatus(status, 'Choose two different languages.', 'error');
        return;
    }
    const model = modelFor(from.value, to.value);
    if (engine === 'nllb' && model !== currentModel && !(await isCached(model))) {
        askToDownload();
        return;
    }
    run();
});

async function run() {
    const model = modelFor(from.value, to.value);
    const text = source.value.slice(0, MAX_CHARS);
    const plan = planText(text);
    const queue = plan.items.flatMap((item, index) => item.translate ? [index] : []);
    const separator = NO_SPACES.has(to.value) ? '' : ' ';
    const srcLang = engine === 'nllb' ? from.value : '';
    const prefix = engine === 'fast' && pairKey(from.value, to.value) === 'en-zh' ? '>>cmn_Hans<< ' : '';
    let done = 0;
    stopRequested = false;
    phase = 'loading';
    setBusy(true);
    showResult('');
    const started = performance.now();
    setStatus(status, !currentModel || currentModel !== model ? 'Preparing the translation model…' : 'Translating…');
    setProgress(progress, null);
    try {
        activeCall = client.call('translate', {
            model, pieces: queue.map(index => plan.items[index].text), srcLang, tgtLang: engine === 'nllb' ? to.value : '', prefix
        }, {
            onEvent: (value) => {
                if (value.phase === 'ready') {
                    phase = 'translating';
                    currentModel = model;
                    setStatus(status, `Translating: piece 1 of ${queue.length}…`);
                    return;
                }
                plan.items[queue[value.index]].result = value.text;
                done = value.index + 1;
                setProgress(progress, done / queue.length);
                setStatus(status, `Translating: piece ${Math.min(done + 1, queue.length)} of ${queue.length}…`);
                showResult(assemble(plan, separator));
                output.scrollTop = output.scrollHeight;
            }
        });
        await activeCall;
        showResult(assemble(plan, separator));
        const note = source.value.length > MAX_CHARS ? ` Only the first ${MAX_CHARS.toLocaleString()} characters were translated.` : '';
        setStatus(status, `Translated ${queue.length} piece${queue.length === 1 ? '' : 's'} in ${((performance.now() - started) / 1000).toFixed(0)} s.${note}`, 'ok');
    } catch (error) {
        showResult(assemble(plan, separator));
        if (stopRequested || error.cancelled) setStatus(status, done ? `Stopped after ${done} of ${queue.length} pieces. The partial translation is kept.` : 'Stopped.');
        else setStatus(status, `Translation failed: ${errorMessage(error)}`, 'error');
        if (stopRequested && phase === 'loading') currentModel = null;
    } finally {
        activeCall = null;
        setBusy(false);
        setProgress(progress, null);
        updateModelInfo();
    }
}

$('stop').addEventListener('click', () => {
    if (!activeCall) return;
    stopRequested = true;
    setStatus(status, 'Stopping…');
    if (phase === 'translating') {
        activeCall.cancel();
        // The worker checks for Stop between pieces; restart it if it does not answer.
        setTimeout(() => {
            if (activeCall) {
                client.terminate();
                currentModel = null;
            }
        }, 10000);
    } else {
        client.terminate();
        currentModel = null;
    }
});

setEngine('fast');
fillSelects('eng_Latn', 'fra_Latn');
updateCounts();
