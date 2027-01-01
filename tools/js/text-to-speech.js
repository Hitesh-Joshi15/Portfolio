import {
    initPage, setStatus, setProgress, downloadBlob, errorMessage, formatBytes, baseName
} from './common.js';
import { createWorkerClient, encodeWav, formatDuration, readDocument } from './ai-client.js';

initPage();

const $ = id => document.getElementById(id);

const MAX_CHARS = 10000;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const MAX_SENTENCE = 250;
const SYSTEM_CHUNK = 180;
const CHARS_PER_SECOND = 14;
const SENTENCE_PAUSE = 0.15;
const PARAGRAPH_PAUSE = 0.5;
const STOP_GRACE_MS = 8000;

const VOICE_GROUPS = [
    ['American English, female', [['af_heart', 'Heart (warm, best quality)'], ['af_bella', 'Bella'], ['af_nicole', 'Nicole (soft)'], ['af_sarah', 'Sarah'], ['af_sky', 'Sky']]],
    ['American English, male', [['am_adam', 'Adam'], ['am_michael', 'Michael']]],
    ['British English, female', [['bf_emma', 'Emma'], ['bf_isabella', 'Isabella']]],
    ['British English, male', [['bm_george', 'George'], ['bm_lewis', 'Lewis']]]
];

const SAMPLE = 'Welcome to the text to speech tool. Everything you hear is generated on your own device. '
    + 'Paste an article, open a document, or type a message, then choose a voice and press generate. '
    + 'When it is ready, you can listen to it right here or download it as an audio file.';

const text = $('text');
const status = $('status');
const progress = $('progress');
const player = $('player');
const voiceSelect = $('voice');
const speedInput = $('speed');
const sysVoice = $('sysVoice');
const sysStatus = $('sysStatus');

const state = {
    generating: false,
    reading: false,
    phase: '',
    job: null,
    stopping: false,
    url: null,
    wav: null,
    speaking: false,
    paused: false
};

const client = createWorkerClient(new URL('./tts-worker.js', import.meta.url), { status, progress });
const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;

/* ---------- Text ---------- */

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('en', { granularity: 'sentence' }) : null;

function splitSentences(paragraph) {
    const pieces = segmenter
        ? Array.from(segmenter.segment(paragraph), part => part.segment)
        : paragraph.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [paragraph];
    return pieces.map(piece => piece.trim()).filter(piece => /[\p{L}\p{N}]/u.test(piece));
}

function limitLength(sentence, size) {
    const pieces = [];
    let rest = sentence;
    while (rest.length > size) {
        const window = rest.slice(0, size);
        let cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': ')) + 1;
        if (cut < size * 0.4) cut = window.lastIndexOf(' ') + 1;
        if (cut <= 0) cut = size;
        pieces.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
    }
    if (rest) pieces.push(rest);
    return pieces;
}

// Sentences for the speech engine, each with the pause (in seconds) that follows it.
function prepareSentences(source) {
    const items = [];
    for (const paragraph of source.split(/\n\s*\n|\r?\n/)) {
        const sentences = splitSentences(paragraph.replace(/\s+/g, ' ').trim()).flatMap(sentence => limitLength(sentence, MAX_SENTENCE));
        sentences.forEach((sentence, index) => {
            items.push({ text: sentence, pause: index === sentences.length - 1 ? PARAGRAPH_PAUSE : SENTENCE_PAUSE });
        });
    }
    if (items.length) items.at(-1).pause = 0;
    return items;
}

function stripMarkdown(markdown) {
    return markdown
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
        .replace(/[*_`~]+/g, '');
}

function updateCount() {
    const length = text.value.trim().length;
    const over = length > MAX_CHARS;
    if (over) {
        setStatus($('count'), `${length.toLocaleString()} characters is over the ${MAX_CHARS.toLocaleString()} limit for natural voices. Shorten the text, or use the instant voices below, which have no limit.`, 'error');
    } else if (length) {
        const speed = Number(speedInput.value);
        setStatus($('count'), `${length.toLocaleString()} of ${MAX_CHARS.toLocaleString()} characters for natural voices, about ${durationText(length / CHARS_PER_SECOND / speed)} of speech.`);
    } else {
        setStatus($('count'), `Natural voices read up to ${MAX_CHARS.toLocaleString()} characters at a time, about 11 minutes of speech.`);
    }
    updateButtons();
}

function durationText(seconds) {
    return seconds < 60 ? `${Math.max(1, Math.round(seconds))} s` : formatDuration(seconds);
}

text.addEventListener('input', updateCount);

$('clear').addEventListener('click', () => {
    text.value = '';
    setStatus($('textStatus'), '');
    updateCount();
    text.focus();
});

$('sample').addEventListener('click', () => {
    text.value = SAMPLE;
    setStatus($('textStatus'), '');
    updateCount();
});

$('openFile').addEventListener('click', () => $('fileInput').click());

$('fileInput').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    const textStatus = $('textStatus');
    try {
        if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 30 MB`);
        state.reading = true;
        updateButtons();
        setStatus(textStatus, `Reading "${file.name}"…`);
        const { text: content } = await readDocument(file, {
            onPage: (done, total) => setStatus(textStatus, `Reading "${file.name}": page ${done} of ${total}…`)
        });
        const readable = /\.(?:md|markdown)$/i.test(file.name) ? stripMarkdown(content).trim() : content;
        if (!readable) throw new Error('the file has no text in it');
        text.value = readable;
        state.name = baseName(file.name);
        setStatus(textStatus, `Loaded "${file.name}". You can edit the text before reading it.`, 'ok');
    } catch (error) {
        setStatus(textStatus, `Could not read the file: ${errorMessage(error)}.`, 'error');
    } finally {
        state.reading = false;
        updateCount();
    }
});

/* ---------- Buttons ---------- */

function updateButtons() {
    const length = text.value.trim().length;
    const idle = !state.generating && !state.reading;
    $('generate').disabled = !idle || !length || length > MAX_CHARS;
    $('stop').hidden = !state.generating;
    voiceSelect.disabled = state.generating;
    speedInput.disabled = state.generating;
    text.readOnly = state.generating || state.reading;
    $('openFile').disabled = !idle;
    $('sample').disabled = !idle;
    $('clear').disabled = !idle || !text.value;
    updateSystemButtons();
}

/* ---------- Natural voices (Kokoro) ---------- */

for (const [label, voices] of VOICE_GROUPS) {
    const group = document.createElement('optgroup');
    group.label = label;
    for (const [id, name] of voices) group.append(new Option(name, id));
    voiceSelect.append(group);
}

speedInput.addEventListener('input', () => {
    $('speedValue').textContent = `${Number(speedInput.value).toFixed(2).replace(/0$/, '')}×`;
    updateCount();
});

function applyAvailableVoices(available) {
    if (!available?.length) return;
    for (const option of voiceSelect.options) option.disabled = !available.includes(option.value);
    if (voiceSelect.selectedOptions[0]?.disabled) voiceSelect.value = [...voiceSelect.options].find(option => !option.disabled)?.value ?? voiceSelect.value;
}

function slug(source) {
    const words = source.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    return words.slice(0, 5).join('-').slice(0, 40) || 'speech';
}

function showAudio(samples, rate) {
    const wav = encodeWav(samples, rate);
    if (state.url) URL.revokeObjectURL(state.url);
    state.wav = wav;
    state.url = URL.createObjectURL(wav);
    player.src = state.url;
    $('resultInfo').textContent = `${durationText(samples.length / rate)} of audio, ${rate / 1000} kHz mono WAV, ${formatBytes(wav.size)}.`;
    $('result').hidden = false;
}

function joinClips(items, parts, rate) {
    const clips = [];
    let length = 0;
    items.forEach((item, index) => {
        if (!parts[index]) return;
        const gap = Math.round(item.pause * rate);
        clips.push({ samples: parts[index], gap });
        length += parts[index].length + gap;
    });
    const joined = new Float32Array(length);
    let offset = 0;
    for (const clip of clips) {
        joined.set(clip.samples, offset);
        offset += clip.samples.length + clip.gap;
    }
    return { joined, count: clips.length };
}

function peakOf(samples) {
    let peak = 0;
    for (let i = 0; i < samples.length; i += 8) peak = Math.max(peak, Math.abs(samples[i]));
    return peak;
}

async function generate() {
    const items = prepareSentences(text.value);
    if (!items.length) {
        setStatus(status, 'There is nothing to read yet. Add some text first.', 'error');
        return;
    }
    stopSystemSpeech();
    player.pause();
    const parts = new Array(items.length).fill(null);
    let rate = 24000;
    let skipped = 0;
    let failure = null;
    let result = null;
    state.name = state.name || slug(text.value);
    Object.assign(state, { generating: true, stopping: false, phase: 'loading' });
    $('result').hidden = true;
    updateButtons();
    setStatus(status, 'Starting…');

    const run = (type, payload, options) => {
        const job = client.call(type, payload, options);
        state.job = job;
        return job;
    };
    try {
        const loaded = await run('load');
        applyAvailableVoices(loaded.voices);
        state.phase = 'speaking';
        const started = performance.now();
        setProgress(progress, 0);
        setStatus(status, `Generating sentence 1 of ${items.length}…`);
        result = await run('speak', { sentences: items.map(item => item.text), voice: voiceSelect.value, speed: Number(speedInput.value) }, {
            onEvent: (value) => {
                if (value.skipped) {
                    skipped++;
                } else {
                    parts[value.index] = value.samples;
                    rate = value.rate;
                }
                const finished = value.index + 1;
                setProgress(progress, finished / value.total);
                const left = finished < value.total ? ((performance.now() - started) / finished) * (value.total - finished) / 1000 : 0;
                setStatus(status, `Generated sentence ${finished} of ${value.total}.${left > 3 ? ` About ${durationText(left)} left.` : ''}`);
            }
        });
    } catch (error) {
        failure = error;
    }
    const stopped = state.stopping || failure?.cancelled || result?.stopped;
    Object.assign(state, { generating: false, phase: '', job: null });
    setProgress(progress, null);
    updateButtons();

    const { joined, count } = joinClips(items, parts, rate);
    if (count && peakOf(joined) < 0.001) {
        setStatus(status, 'The voice produced silence, so no audio was created. Try a different voice or different text.', 'error');
        return;
    }
    if (count) showAudio(joined, rate);
    const skippedNote = skipped ? ` ${skipped} sentence${skipped === 1 ? ' was' : 's were'} skipped because the voice could not read ${skipped === 1 ? 'it' : 'them'}.` : '';
    if (stopped) {
        setStatus(status, count ? `Stopped after ${count} of ${items.length} sentences. The audio so far is ready below.${skippedNote}` : 'Stopped.');
    } else if (failure) {
        setStatus(status, `Could not generate speech: ${errorMessage(failure)}${count ? ` The ${count} sentences finished before the problem are ready below.` : ''}`, 'error');
    } else if (!count) {
        setStatus(status, `The voice could not read this text${result?.failure ? `: ${result.failure}` : ''}. Try different text or another voice.`, 'error');
    } else {
        setStatus(status, `Done: ${count} sentence${count === 1 ? '' : 's'} generated. Press play below, or download the WAV file.${skippedNote}`, skipped ? '' : 'ok');
    }
}

$('generate').addEventListener('click', generate);

$('stop').addEventListener('click', () => {
    const job = state.job;
    if (!job) return;
    const loading = state.phase === 'loading';
    state.stopping = true;
    $('stop').disabled = true;
    setStatus(status, loading ? 'Stopping…' : 'Stopping after the current sentence…');
    job.cancel();
    // A download cannot be interrupted inside the worker, and one sentence can take a while on slow devices.
    setTimeout(() => { if (state.job === job) client.terminate(); }, loading ? 400 : STOP_GRACE_MS);
});

$('download').addEventListener('click', () => {
    if (state.wav) downloadBlob(state.wav, `${state.name || slug(text.value)}.wav`);
});

player.addEventListener('play', stopSystemSpeech);

/* ---------- Instant browser voices ---------- */

let utterance = null;
let speakToken = 0;

function updateSystemButtons() {
    const ready = Boolean(synth) && sysVoice.options.length > 0;
    $('speak').disabled = !ready || state.speaking || !text.value.trim();
    $('pause').disabled = !state.speaking;
    $('sysStop').disabled = !state.speaking;
    sysVoice.disabled = !ready || state.speaking;
    $('pause').innerHTML = state.paused
        ? '<i class="fas fa-play" aria-hidden="true"></i> Resume'
        : '<i class="fas fa-pause" aria-hidden="true"></i> Pause';
}

function populateVoices() {
    const voices = synth.getVoices();
    if (!voices.length) return;
    const previous = sysVoice.value;
    const sorted = [...voices].sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
    sysVoice.replaceChildren(...sorted.map(voice => new Option(`${voice.name} (${voice.lang}${voice.localService ? '' : ', online'})`, voice.voiceURI)));
    const language = (navigator.language || 'en').toLowerCase();
    const preferred = sorted.find(voice => voice.voiceURI === previous)
        || sorted.find(voice => voice.default && voice.lang.toLowerCase().startsWith(language.slice(0, 2)))
        || sorted.find(voice => voice.lang.toLowerCase() === language)
        || sorted.find(voice => voice.default)
        || sorted[0];
    sysVoice.value = preferred.voiceURI;
    if (!state.speaking) setStatus(sysStatus, `${voices.length} voice${voices.length === 1 ? '' : 's'} available. Choose one that matches the language of your text.`);
    updateSystemButtons();
}

function finishSpeaking(message, kind = '') {
    state.speaking = false;
    state.paused = false;
    utterance = null;
    setStatus(sysStatus, message, kind);
    updateSystemButtons();
}

function stopSystemSpeech() {
    if (!synth || !state.speaking) return;
    speakToken++;
    synth.cancel();
    finishSpeaking('Stopped.');
}

function speakText() {
    const content = text.value.trim();
    if (!synth || !content) return;
    player.pause();
    synth.cancel();
    const queue = [];
    let current = '';
    for (const sentence of prepareSentences(content).map(item => item.text)) {
        for (const piece of limitLength(sentence, SYSTEM_CHUNK)) {
            if (current && current.length + piece.length + 1 > SYSTEM_CHUNK) {
                queue.push(current);
                current = '';
            }
            current += `${current ? ' ' : ''}${piece}`;
        }
    }
    if (current) queue.push(current);
    const voice = synth.getVoices().find(item => item.voiceURI === sysVoice.value);
    const token = ++speakToken;
    let index = 0;
    state.speaking = true;
    state.paused = false;
    updateSystemButtons();

    // Reading one chunk at a time avoids browsers cutting off long utterances.
    const next = () => {
        if (token !== speakToken) return;
        if (index >= queue.length) {
            finishSpeaking('Finished reading.', 'ok');
            return;
        }
        const part = index + 1;
        utterance = new SpeechSynthesisUtterance(queue[index]);
        if (voice) {
            utterance.voice = voice;
            utterance.lang = voice.lang;
        }
        utterance.rate = Number($('rate').value);
        utterance.pitch = Number($('pitch').value);
        utterance.onstart = () => {
            if (token === speakToken && !state.paused) setStatus(sysStatus, `Reading part ${part} of ${queue.length}…`);
        };
        utterance.onend = () => {
            index++;
            next();
        };
        utterance.onerror = (event) => {
            if (token !== speakToken || event.error === 'canceled' || event.error === 'interrupted') return;
            finishSpeaking(`The voice stopped with an error (${event.error}). Try another voice.`, 'error');
        };
        synth.speak(utterance);
    };
    setStatus(sysStatus, 'Starting…');
    next();
}

if (!synth) {
    setStatus(sysStatus, 'This browser does not provide built-in voices. Use the natural voices above instead.', 'error');
} else {
    populateVoices();
    synth.addEventListener('voiceschanged', populateVoices);
    setTimeout(() => {
        if (!sysVoice.options.length) setStatus(sysStatus, 'No voices were found on this device. Use the natural voices above instead.', 'error');
    }, 2500);

    $('speak').addEventListener('click', speakText);
    $('pause').addEventListener('click', () => {
        if (state.paused) {
            synth.resume();
            state.paused = false;
            setStatus(sysStatus, 'Reading…');
        } else {
            synth.pause();
            state.paused = true;
            setStatus(sysStatus, 'Paused.');
        }
        updateSystemButtons();
    });
    $('sysStop').addEventListener('click', stopSystemSpeech);
    window.addEventListener('pagehide', () => synth.cancel());
}

for (const [input, output, digits] of [['rate', 'rateValue', 1], ['pitch', 'pitchValue', 1]]) {
    $(input).addEventListener('input', () => {
        $(output).textContent = `${Number($(input).value).toFixed(digits)}${input === 'rate' ? '×' : ''}`;
    });
}

updateCount();
