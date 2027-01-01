import {
    initPage, setStatus, setProgress, downloadBlob, copyText, setupDropzone, webGpuInfo, errorMessage, baseName, formatBytes
} from './common.js';
import { createWorkerClient, setupLlmPanel, splitText, decodeAudio, formatDuration } from './ai-client.js';

initPage();

const $ = id => document.getElementById(id);

const SAMPLE_RATE = 16000;
const MAX_FILE_BYTES = 500 * 1024 * 1024;
const MAX_RECORDING_SECONDS = 30 * 60;
const STOP_GRACE_MS = 3000;
const CHUNK_CHARS = 6000;
const MAX_CHARS = 80000;

// Download sizes are the quantized (CPU) and fp16 (GPU) ONNX files, in MB.
const MODELS = {
    tiny: { id: 'Xenova/whisper-tiny', name: 'Tiny', note: 'fastest, basic accuracy', mb: { cpu: 40, gpu: 75 } },
    base: { id: 'Xenova/whisper-base', name: 'Base', note: 'good balance', mb: { cpu: 75, gpu: 140 } },
    small: { id: 'Xenova/whisper-small', name: 'Small', note: 'most accurate, slowest', mb: { cpu: 240, gpu: 460 } }
};
const ATTEMPTS = {
    cpu: [{ device: 'wasm', dtype: 'q8' }],
    gpu: [{ device: 'webgpu', dtype: 'fp16' }, { device: 'wasm', dtype: 'q8' }]
};
const LANGUAGES = [
    ['', 'Auto-detect'], ['en', 'English'], ['hi', 'Hindi'], ['gu', 'Gujarati'], ['mr', 'Marathi'], ['bn', 'Bengali'],
    ['ta', 'Tamil'], ['te', 'Telugu'], ['kn', 'Kannada'], ['ml', 'Malayalam'], ['pa', 'Punjabi'], ['ur', 'Urdu'],
    ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'], ['nl', 'Dutch'],
    ['ru', 'Russian'], ['uk', 'Ukrainian'], ['pl', 'Polish'], ['tr', 'Turkish'], ['ar', 'Arabic'], ['fa', 'Persian'],
    ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'], ['vi', 'Vietnamese'], ['th', 'Thai'], ['id', 'Indonesian']
];

const SUMMARY_SYSTEM = 'You work with transcripts of spoken audio such as meetings, lectures and voice notes. Use only information that appears in the text. '
    + 'The transcript may contain recognition errors. Do not add opinions or outside facts. Reply with the result only, with no introduction or closing note.';
const SUMMARY_TASKS = {
    points: {
        ask: 'Write the 5 to 8 most important key points as bullet points. Put each bullet point on its own line.',
        notes: 'Write concise bullet-point notes covering every key fact, name, number and decision in this part of a longer transcript.',
        maxTokens: 420,
        bullets: true
    },
    actions: {
        ask: 'List every action item, task, decision and deadline that is mentioned as bullet points, one per line, naming who is responsible when the text says so. If there are none, reply exactly: No action items found.',
        notes: 'List any action items, tasks, decisions and deadlines (and who owns them) mentioned in this part of a longer transcript as bullet points. If there are none, reply: None.',
        maxTokens: 420,
        bullets: true
    },
    short: {
        ask: 'Summarize the text in one short paragraph of 3 to 5 sentences.',
        notes: 'Write concise bullet-point notes covering the main points of this part of a longer transcript.',
        maxTokens: 240,
        bullets: false
    }
};

const status = $('status');
const progress = $('progress');
const transcript = $('transcript');
const stamps = $('stamps');
const modelSelect = $('model');
const languageSelect = $('language');
const taskSelect = $('task');
const deviceSelect = $('device');
const drop = $('drop');
const dropInput = $('file');
const source = $('source');
const summary = $('summary');

const state = {
    audio: null,
    name: 'recording',
    segments: [],
    edited: false,
    partial: '',
    busy: false,
    recording: false,
    summarizing: false,
    stopping: false,
    job: null,
    sourceTouched: false,
    stopSummary: false,
    previewUrl: null
};

const client = createWorkerClient(new URL('./asr-worker.js', import.meta.url), { status, progress });

/* ---------- Options ---------- */

for (const [code, label] of LANGUAGES) languageSelect.add(new Option(label, code));

function describeOptions() {
    const device = deviceSelect.value;
    const selected = modelSelect.value || 'base';
    modelSelect.replaceChildren(...Object.entries(MODELS).map(([key, model]) => (
        new Option(`${model.name}: ${model.note} (about ${model.mb[device]} MB)`, key)
    )));
    modelSelect.value = selected;
    $('modelNote').textContent = device === 'gpu'
        ? 'The graphics card build uses larger 16-bit weights. It can be faster on a dedicated graphics card, but on some integrated graphics it is no faster than the CPU. If the GPU cannot run it, the CPU build is downloaded instead.'
        : 'The CPU build uses compact 8-bit weights and works on every device. Bigger models are more accurate but slower. Base or Small is recommended for languages other than English.';
}

deviceSelect.addEventListener('change', describeOptions);
modelSelect.value = 'base';
describeOptions();
modelSelect.value = 'base';

webGpuInfo().then((gpu) => {
    if (gpu.f16) return;
    const option = deviceSelect.querySelector('option[value="gpu"]');
    option.disabled = true;
    option.textContent = 'Graphics card (not available on this device)';
});

function languageName(code) {
    try {
        return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code;
    } catch {
        return code;
    }
}

/* ---------- Buttons ---------- */

function updateButtons() {
    const idle = !state.busy && !state.recording && !state.summarizing;
    const text = transcript.value.trim();
    $('transcribe').disabled = !state.audio || !idle;
    $('stop').hidden = !state.busy;
    $('record').disabled = !idle;
    for (const control of [modelSelect, languageSelect, taskSelect, deviceSelect]) control.disabled = !idle;
    dropInput.disabled = !idle;
    drop.classList.toggle('is-busy', !idle);
    stamps.disabled = !idle || !state.segments.length;
    transcript.readOnly = state.busy;
    const ready = Boolean(text) && !state.busy;
    $('copy').disabled = !ready;
    $('downloadTxt').disabled = !ready;
    $('downloadSrt').disabled = !state.segments.length || state.busy;
    $('downloadVtt').disabled = !state.segments.length || state.busy;
    $('useTranscript').disabled = !ready || state.summarizing;
    $('summarize').disabled = !llm.state.ready || state.summarizing || state.busy || !source.value.trim();
    $('stopSummary').hidden = !state.summarizing;
    const hasSummary = Boolean(summary.value.trim()) && !state.summarizing;
    $('copySummary').disabled = !hasSummary;
    $('downloadSummary').disabled = !hasSummary;
}

/* ---------- Audio input ---------- */

async function loadAudio(blob, label, name) {
    setStatus(status, `Reading ${label}…`);
    let samples;
    try {
        samples = await decodeAudio(blob, SAMPLE_RATE);
    } catch {
        throw new Error(`the browser could not decode ${label} as audio or video. Try converting it to MP3 or WAV first`);
    }
    if (samples.length < SAMPLE_RATE * 0.3) throw new Error(`${label} is too short to contain speech`);
    let peak = 0;
    for (let i = 0; i < samples.length; i += 16) peak = Math.max(peak, Math.abs(samples[i]));
    state.audio = samples;
    state.name = name;
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = URL.createObjectURL(blob);
    $('preview').src = state.previewUrl;
    $('clip').hidden = false;
    $('clipInfo').textContent = `${label}: ${formatDuration(samples.length / SAMPLE_RATE)} long, ${formatBytes(blob.size)}`;
    const quiet = peak < 0.005 ? ' It sounds almost silent, so there may be nothing to transcribe.' : '';
    setStatus(status, `Ready to transcribe.${quiet}`, quiet ? '' : 'ok');
    updateButtons();
}

setupDropzone(drop, {
    onFiles: async ([file]) => {
        try {
            if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 500 MB`);
            await loadAudio(file, `"${file.name}"`, baseName(file.name));
        } catch (error) {
            setStatus(status, `Could not use the file: ${errorMessage(error)}.`, 'error');
        }
    },
    onReject: ([file]) => setStatus(status, `"${file.name}" is not an audio or video file.`, 'error')
});

/* ---------- Microphone ---------- */

const mic = { recorder: null, stream: null, chunks: [], timer: 0, startedAt: 0 };

function micError(error) {
    switch (error?.name) {
        case 'NotAllowedError':
        case 'SecurityError':
            return 'Microphone access was blocked. Allow it in your browser\'s address bar or site settings and try again, or upload a file instead.';
        case 'NotFoundError':
        case 'OverconstrainedError':
            return 'No microphone was found on this device.';
        case 'NotReadableError':
            return 'The microphone could not be opened. Another app may be using it.';
        default:
            return `Could not start the microphone: ${errorMessage(error)}`;
    }
}

function releaseMic() {
    clearInterval(mic.timer);
    mic.stream?.getTracks().forEach(track => track.stop());
    mic.stream = null;
    $('recTimer').hidden = true;
    $('stopRecord').hidden = true;
    $('record').hidden = false;
}

async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        setStatus(status, 'Recording is not supported in this browser. Upload a file instead.', 'error');
        return;
    }
    $('preview').pause();
    let stream;
    try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (error) {
        setStatus(status, micError(error), 'error');
        return;
    }
    try {
        mic.recorder = new MediaRecorder(stream);
    } catch (error) {
        stream.getTracks().forEach(track => track.stop());
        setStatus(status, `Could not start recording: ${errorMessage(error)}`, 'error');
        return;
    }
    mic.stream = stream;
    mic.chunks = [];
    mic.recorder.ondataavailable = (event) => { if (event.data.size) mic.chunks.push(event.data); };
    mic.recorder.onstop = finishRecording;
    mic.recorder.onerror = (event) => {
        setStatus(status, `Recording failed: ${errorMessage(event.error)}`, 'error');
        stopRecording();
    };
    mic.recorder.start(1000);
    mic.startedAt = performance.now();
    state.recording = true;
    $('record').hidden = true;
    $('stopRecord').hidden = false;
    $('recTimer').hidden = false;
    $('recTime').textContent = '0:00';
    mic.timer = setInterval(() => {
        const seconds = (performance.now() - mic.startedAt) / 1000;
        $('recTime').textContent = formatDuration(seconds);
        if (seconds >= MAX_RECORDING_SECONDS) stopRecording();
    }, 250);
    setStatus(status, 'Recording… press "Stop recording" when you are done.');
    updateButtons();
    $('stopRecord').focus();
}

function stopRecording() {
    if (mic.recorder?.state === 'recording') mic.recorder.stop();
    else finishRecording();
}

async function finishRecording() {
    const type = mic.recorder?.mimeType || 'audio/webm';
    const blob = new Blob(mic.chunks, { type });
    mic.recorder = null;
    mic.chunks = [];
    releaseMic();
    state.recording = false;
    updateButtons();
    $('record').focus();
    try {
        if (!blob.size) throw new Error('nothing was recorded');
        await loadAudio(blob, 'your recording', 'recording');
    } catch (error) {
        setStatus(status, `Could not use the recording: ${errorMessage(error)}.`, 'error');
    }
}

$('record').addEventListener('click', startRecording);
$('stopRecord').addEventListener('click', stopRecording);

/* ---------- Transcript ---------- */

function clock(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const pad = value => String(value).padStart(2, '0');
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor(total / 60) % 60;
    return `${hours ? `${hours}:${pad(minutes)}` : minutes}:${pad(total % 60)}`;
}

const STAMP = /^\[(?:\d+:)?\d+:\d{2} → (?:\d+:)?\d+:\d{2}\][ \t]*/gm;

function plainText(segments) {
    const paragraphs = [];
    let current = '';
    segments.forEach((segment, index) => {
        current += `${current ? ' ' : ''}${segment.text}`;
        const gap = (segments[index + 1]?.start ?? Infinity) - segment.end;
        if (/[.!?。！？]$/.test(segment.text) && (current.length > 400 || gap > 3)) {
            paragraphs.push(current);
            current = '';
        }
    });
    if (current) paragraphs.push(current);
    return paragraphs.join('\n\n');
}

function renderTranscript() {
    transcript.value = stamps.checked
        ? state.segments.map(segment => `[${clock(segment.start)} → ${clock(segment.end)}] ${segment.text}`).join('\n')
        : plainText(state.segments);
    state.edited = false;
    updateCounts();
}

function updateCounts() {
    const text = transcript.value.replace(STAMP, '').trim();
    $('counts').textContent = text ? `${text.split(/\s+/).length.toLocaleString()} words, ${text.length.toLocaleString()} characters` : '';
}

function normalizeSegments(chunks, duration) {
    const items = chunks.filter(chunk => chunk.text);
    return items.map((chunk, index) => {
        const start = Math.min(chunk.start, duration);
        let end = Math.min(chunk.end ?? items[index + 1]?.start ?? duration, duration);
        if (!(end > start)) end = Math.min(start + 2, Math.max(duration, start));
        return { start, end, text: chunk.text };
    });
}

function subtitleTime(seconds, separator) {
    const ms = Math.round(seconds * 1000);
    const parts = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60];
    return `${parts.map(part => String(part).padStart(2, '0')).join(':')}${separator}${String(ms % 1000).padStart(3, '0')}`;
}

function subtitles(vtt) {
    const separator = vtt ? '.' : ',';
    const lines = vtt ? ['WEBVTT', ''] : [];
    state.segments.forEach((segment, index) => {
        if (!vtt) lines.push(String(index + 1));
        lines.push(`${subtitleTime(segment.start, separator)} --> ${subtitleTime(segment.end, separator)}`, segment.text, '');
    });
    return lines.join('\n');
}

function download(content, suffix, type) {
    downloadBlob(new Blob([content], { type: `${type};charset=utf-8` }), `${state.name}${suffix}`);
}

transcript.addEventListener('input', () => {
    state.edited = true;
    updateCounts();
    updateButtons();
});

stamps.addEventListener('change', () => {
    if (state.edited && !window.confirm('Changing the timestamp view replaces the edits you made in the transcript. Continue?')) {
        stamps.checked = !stamps.checked;
        return;
    }
    renderTranscript();
});

$('copy').addEventListener('click', event => copyText(transcript.value, event.currentTarget));
$('downloadTxt').addEventListener('click', () => download(transcript.value, '.txt', 'text/plain'));
$('downloadSrt').addEventListener('click', () => download(subtitles(false), '.srt', 'application/x-subrip'));
$('downloadVtt').addEventListener('click', () => download(subtitles(true), '.vtt', 'text/vtt'));

/* ---------- Transcribe ---------- */

let languageNote = '';
let lastDone = -1;

function onEvent(value) {
    if (value.language) {
        languageNote = value.guessed
            ? ' Language detection failed, so English is assumed. Pick the language yourself if that is wrong.'
            : ` Detected language: ${languageName(value.language)}.`;
        setStatus(status, languageNote.trim());
        return;
    }
    state.partial = value.text;
    transcript.value = value.text;
    transcript.scrollTop = transcript.scrollHeight;
    setProgress(progress, value.done / value.total);
    if (value.done === lastDone) return;
    lastDone = value.done;
    const eta = value.done > 0 && value.done < value.total
        ? ` About ${formatDuration((value.elapsed / value.done) * (value.total - value.done))} left.`
        : '';
    setStatus(status, value.done >= value.total ? 'Finishing…' : `Transcribing part ${value.done + 1} of ${value.total}.${eta}${languageNote}`);
}

async function transcribe() {
    if (!state.audio || state.busy) return;
    const model = MODELS[modelSelect.value];
    const duration = state.audio.length / SAMPLE_RATE;
    const audio = state.audio.slice();
    Object.assign(state, { busy: true, stopping: false, partial: '', segments: [] });
    languageNote = '';
    lastDone = -1;
    transcript.value = '';
    state.edited = false;
    updateCounts();
    updateButtons();
    setStatus(status, 'Starting…');
    const job = client.call('transcribe', {
        audio,
        model: model.id,
        attempts: ATTEMPTS[deviceSelect.value],
        language: languageSelect.value || null,
        task: taskSelect.value
    }, { transfer: [audio.buffer], onEvent });
    state.job = job;
    try {
        const result = await job;
        state.segments = normalizeSegments(result.chunks, duration);
        if (state.segments.length) {
            renderTranscript();
        } else {
            transcript.value = result.text;
            updateCounts();
        }
        const heard = transcript.value.trim();
        const where = result.device === 'webgpu' ? 'GPU' : 'CPU';
        setStatus(status, heard
            ? `Done: ${formatDuration(duration)} of audio transcribed in ${formatDuration(result.seconds)} on your ${where}.${languageNote}`
            : 'No speech was found in this audio.', heard ? 'ok' : '');
        if (heard && !state.sourceTouched) {
            source.value = transcriptForSummary();
            updateSourceInfo();
        }
    } catch (error) {
        const partial = state.partial;
        transcript.value = partial;
        updateCounts();
        if (state.stopping || error.cancelled) {
            setStatus(status, partial ? 'Stopped. The text recognized so far is kept below, without timestamps.' : 'Stopped.');
        } else {
            setStatus(status, `Transcribing failed: ${errorMessage(error)}`, 'error');
        }
    } finally {
        state.busy = false;
        state.job = null;
        setProgress(progress, null);
        updateButtons();
    }
}

$('transcribe').addEventListener('click', transcribe);
$('stop').addEventListener('click', () => {
    const job = state.job;
    if (!job) return;
    state.stopping = true;
    $('stop').disabled = true;
    setStatus(status, 'Stopping…');
    job.cancel();
    // A model download cannot be interrupted from inside the worker, so end the worker if it does not react.
    setTimeout(() => { if (state.job === job) client.terminate(); }, STOP_GRACE_MS);
});

/* ---------- Summary ---------- */

const llm = setupLlmPanel({
    select: $('llmModel'),
    button: $('llmLoad'),
    note: $('llmNote'),
    status: $('llmStatus'),
    progress: $('llmProgress'),
    onChange: updateButtons
});

function transcriptForSummary() {
    return transcript.value.replace(STAMP, '').trim();
}

function updateSourceInfo() {
    const text = source.value.trim();
    const length = Math.min(text.length, MAX_CHARS);
    const parts = Math.max(1, Math.ceil(length / CHUNK_CHARS));
    $('sourceInfo').textContent = text
        ? `${text.split(/\s+/).length.toLocaleString()} words${parts > 1 ? `. It will be summarized in ${parts} parts, then combined` : ''}${text.length > MAX_CHARS ? ` (only the first ${MAX_CHARS.toLocaleString()} characters are used)` : ''}.`
        : 'Long text is summarized in parts, then combined.';
    updateButtons();
}

// Small models add chatty preambles and mixed list markers, so normalize them.
function tidySummary(text, bullets) {
    const blocks = text.trim().split(/\n\s*\n/);
    blocks[0] = blocks[0].replace(/^(?:sure|okay|certainly|here(?:'s| is| are)|below is)\b[^\n]*:[ \t]*(?:\n|$)/i, '');
    while (blocks.length > 1 && /^\s*(?:\*{0,2}note\b|i hope|let me know|if you)/i.test(blocks.at(-1))) blocks.pop();
    const result = blocks.map(block => block.trim()).filter(Boolean).join('\n\n').replace(/\*\*(.+?)\*\*/g, '$1');
    if (!bullets) return result;
    return result
        .replace(/([.!?)"'])[ \t]+[*•](?:[ \t]*-)?[ \t]+(?=\S)/g, '$1\n- ')
        .split('\n')
        .map(line => line.replace(/^(\s*)(?:[*•‣▪](?!\*)[ \t]*(?:-[ \t]*)?|-[ \t]*[*•][ \t]*|\d{1,2}[.)][ \t]+)(?=\S)/, '$1- '))
        .join('\n')
        .trim();
}

async function summarizeText(text, task) {
    const llmStatus = $('llmStatus');
    let working = text;
    let round = 0;
    // Map-reduce: condense parts into notes until everything fits in one prompt.
    while (working.length > CHUNK_CHARS && !state.stopSummary) {
        const parts = splitText(working, CHUNK_CHARS);
        const notes = [];
        round++;
        for (let i = 0; i < parts.length && !state.stopSummary; i++) {
            setStatus(llmStatus, `${round > 1 ? 'Condensing notes' : 'Reading'}: part ${i + 1} of ${parts.length}…`);
            setProgress($('llmProgress'), i / parts.length);
            const result = await llm.ask(SUMMARY_SYSTEM, `${task.notes}\n\nText:\n"""\n${parts[i]}\n"""`, { max_new_tokens: 300, temperature: 0 });
            notes.push(result.text);
        }
        working = notes.map((note, index) => `Part ${index + 1}:\n${note}`).join('\n\n');
    }
    setProgress($('llmProgress'), null);
    if (state.stopSummary) return '';
    setStatus(llmStatus, 'Writing the result…');
    summary.value = '';
    const prefix = round > 0 ? 'The text below contains notes taken from consecutive parts of one transcript. Using only these notes: ' : '';
    const result = await llm.ask(SUMMARY_SYSTEM, `${prefix}${task.ask}\n\nText:\n"""\n${working}\n"""`, { max_new_tokens: task.maxTokens, temperature: 0 }, (token) => {
        summary.value += token;
        summary.scrollTop = summary.scrollHeight;
    });
    return result.text;
}

$('summarize').addEventListener('click', async () => {
    const text = source.value.trim().slice(0, MAX_CHARS);
    if (!text) return;
    const task = SUMMARY_TASKS[$('kind').value];
    const llmStatus = $('llmStatus');
    state.summarizing = true;
    state.stopSummary = false;
    summary.value = '';
    $('llmLoad').disabled = true;
    $('llmModel').disabled = true;
    updateButtons();
    const started = performance.now();
    try {
        const result = await summarizeText(text, task);
        if (result) summary.value = tidySummary(result, task.bullets);
        const truncated = source.value.trim().length > MAX_CHARS ? ` Only the first ${MAX_CHARS.toLocaleString()} characters were used.` : '';
        setStatus(llmStatus, state.stopSummary
            ? 'Stopped.'
            : `Done in ${((performance.now() - started) / 1000).toFixed(0)} s.${truncated}`, state.stopSummary ? '' : 'ok');
    } catch (error) {
        setStatus(llmStatus, `Summarizing failed: ${errorMessage(error)}`, 'error');
    } finally {
        state.summarizing = false;
        $('llmLoad').disabled = false;
        $('llmModel').disabled = false;
        setProgress($('llmProgress'), null);
        updateButtons();
    }
});

$('stopSummary').addEventListener('click', () => {
    state.stopSummary = true;
    llm.stop();
});
$('useTranscript').addEventListener('click', () => {
    source.value = transcriptForSummary();
    state.sourceTouched = false;
    updateSourceInfo();
});
source.addEventListener('input', () => {
    state.sourceTouched = true;
    updateSourceInfo();
});
$('copySummary').addEventListener('click', event => copyText(summary.value, event.currentTarget));
$('downloadSummary').addEventListener('click', () => download(summary.value, '-summary.txt', 'text/plain'));

updateButtons();
