import {
    initPage, setStatus, setProgress, formatBytes, savingText, downloadBlob, setupDropzone, baseName, errorMessage
} from './common.js';
import * as engine from './media-converter-engine.js';
import {
    FORMATS, UNREADABLE, formatLabel, qualityLabels, parseTime, formatClock, parseInfo,
    describeVideo, describeAudio, explainFailure, buildJob
} from './media-converter-cmd.js';

initPage();

const WARN_BYTES = 500 * 1024 ** 2;
const MAX_BYTES = 2 * 1024 ** 3;
// Large jobs leave the converter holding a lot of memory, so it is restarted afterwards.
const RELEASE_BYTES = 100 * 1024 ** 2;
const LONG_SECONDS = 20 * 60;
const ENGINE_MB = Math.round(engine.ENGINE_BYTES / 1024 ** 2);
const AUDIO_NAME = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba|wma|aiff?|amr|mka)$/i;

const els = Object.fromEntries((
    'drop file clip video audio previewNote facts warnings options format formatHint videoOptions quality height mute '
    + 'gifOptions gifFps gifWidth audioOptions bitrateField bitrate sampleRate mono start end markStart markEnd '
    + 'convert cancel progress status engineNote result resultPlayer resultFacts resultNote download'
).split(' ').map(id => [id, document.getElementById(id)]));

const state = {
    file: null,
    info: null,
    player: null,
    mediaDuration: null,
    encoders: null,
    previewUrl: null,
    resultUrl: null,
    output: null,
    busy: false,
    cancelled: false
};

const paragraph = (className, text) => {
    const element = document.createElement('p');
    element.className = className;
    element.textContent = text;
    return element;
};

const extensionOf = name => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();

function fillList(list, rows) {
    list.replaceChildren(...rows.flatMap(([term, value]) => {
        const dt = document.createElement('dt');
        dt.textContent = term;
        const dd = document.createElement('dd');
        dd.append(...[].concat(value));
        return [dt, dd];
    }));
}

/* ---------- Options ---------- */

function renderFormats() {
    const keep = els.format.value || 'mp4';
    const groups = new Map();
    for (const [key, { group, label }] of Object.entries(FORMATS)) {
        const text = formatLabel(key, state.encoders);
        const option = new Option(text ?? `${label.replace(/ \(.*/, '')} (not in this converter)`, key);
        option.disabled = text == null;
        if (!groups.has(group)) {
            const element = document.createElement('optgroup');
            element.label = group;
            groups.set(group, element);
        }
        groups.get(group).append(option);
    }
    els.format.replaceChildren(...groups.values());
    els.format.value = keep;
    if (els.format.selectedOptions[0]?.disabled) {
        [...els.format.options].find(option => !option.disabled).selected = true;
    }
}

function updatePanels() {
    const key = els.format.value;
    const { kind, hint } = FORMATS[key];
    els.formatHint.textContent = hint;
    els.videoOptions.hidden = kind !== 'video';
    els.gifOptions.hidden = kind !== 'gif';
    els.audioOptions.hidden = kind === 'gif';
    els.bitrateField.hidden = key === 'wav' || key === 'flac';
    const muted = kind === 'video' && els.mute.checked;
    for (const control of els.audioOptions.querySelectorAll('select, input')) control.disabled = muted;
    if (kind === 'video') {
        const level = els.quality.selectedIndex < 0 ? 2 : els.quality.selectedIndex;
        els.quality.replaceChildren(...qualityLabels(key, state.encoders).map((text, index) => new Option(text, index)));
        els.quality.selectedIndex = level;
    }
}

function readSettings() {
    const start = parseTime(els.start.value);
    const end = parseTime(els.end.value);
    if (Number.isNaN(start) || Number.isNaN(end)) {
        throw new Error('Enter times as seconds, m:ss or h:mm:ss, for example 1:30.');
    }
    return {
        format: els.format.value,
        quality: Number(els.quality.value),
        height: Number(els.height.value),
        mute: els.mute.checked,
        gifFps: Number(els.gifFps.value),
        gifWidth: Number(els.gifWidth.value),
        bitrate: Number(els.bitrate.value),
        sampleRate: Number(els.sampleRate.value),
        mono: els.mono.checked,
        start: start ?? 0,
        end
    };
}

/* ---------- The chosen file ---------- */

function renderFacts() {
    const { file, info, mediaDuration } = state;
    const duration = info?.duration ?? mediaDuration;
    fillList(els.facts, [
        ['Name', file.name],
        ['Size', formatBytes(file.size)],
        duration != null && ['Length', formatClock(duration)],
        info?.video && ['Video', describeVideo(info.video)],
        info?.audio && ['Audio', describeAudio(info.audio)],
        !info && ['Codecs', 'Shown once the converter starts']
    ].filter(Boolean));
}

function renderWarnings() {
    const { file, info, mediaDuration } = state;
    const duration = info?.duration ?? mediaDuration;
    els.warnings.replaceChildren(...[
        file.size > WARN_BYTES && `This file is large (${formatBytes(file.size)}). Browsers limit how much memory a page can use, so the conversion may fail. Trim a short section or close other tabs to improve the odds.`,
        duration > LONG_SECONDS && 'This is a long recording. Conversion runs on your device\'s processor and can take longer than the recording itself, so trimming a section is faster.',
        info && !info.video && !info.audio && UNREADABLE
    ].filter(Boolean).map(text => paragraph('t-note', text)));
}

function showFile() {
    renderFacts();
    renderWarnings();
}

function releasePreview() {
    for (const player of [els.video, els.audio]) {
        player.removeAttribute('src');
        player.load();
        player.hidden = true;
    }
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = state.player = null;
}

function showPreview(file) {
    const audio = file.type ? file.type.startsWith('audio/') : AUDIO_NAME.test(file.name);
    state.player = audio ? els.audio : els.video;
    state.previewUrl = URL.createObjectURL(file);
    state.player.src = state.previewUrl;
    state.player.hidden = false;
}

function selectFile(file) {
    if (state.busy) return;
    if (file.size > MAX_BYTES) {
        setStatus(els.status, `${file.name} is ${formatBytes(file.size)}. Files over 2 GB cannot be converted inside a browser tab.`, 'error');
        return;
    }
    clearResult();
    releasePreview();
    Object.assign(state, { file, info: null, mediaDuration: null });
    els.markStart.disabled = els.markEnd.disabled = true;
    els.previewNote.hidden = true;
    els.clip.hidden = false;
    els.convert.disabled = false;
    showPreview(file);
    showFile();
    setStatus(els.status, 'File added. Choose a format, then press Convert.');
    if (engine.isReady()) detect();
}

// With the converter already running, codecs and length are read as soon as a file is added.
async function detect() {
    setBusy(true);
    setStatus(els.status, 'Reading your file…');
    try {
        state.info = await engine.withInput(state.file, probe);
    } catch {
        if (!state.cancelled) engine.reset();
    }
    setBusy(false);
    showFile();
    const unreadable = state.info && !state.info.video && !state.info.audio;
    setStatus(els.status, unreadable ? UNREADABLE : 'File added. Choose a format, then press Convert.', unreadable ? 'error' : '');
}

for (const player of [els.video, els.audio]) {
    player.addEventListener('loadedmetadata', () => {
        state.mediaDuration = Number.isFinite(player.duration) ? player.duration : null;
        els.markStart.disabled = els.markEnd.disabled = state.mediaDuration == null;
        renderFacts();
        renderWarnings();
    });
    player.addEventListener('error', () => {
        if (!player.currentSrc) return;
        player.hidden = true;
        els.previewNote.hidden = false;
    });
}

/* ---------- Conversion ---------- */

function setBusy(on) {
    state.busy = on;
    state.cancelled = false;
    els.options.disabled = on;
    els.file.disabled = on;
    els.drop.classList.toggle('is-busy', on);
    els.convert.disabled = on || !state.file;
    els.cancel.hidden = !on;
    if (on) els.cancel.focus();
    else if (document.activeElement === document.body) els.convert.focus();
}

async function exec(args, onProgress) {
    try {
        return await engine.run(args, onProgress);
    } catch (error) {
        throw state.cancelled ? error : new Error(explainFailure(errorMessage(error)));
    }
}

async function probe(input) {
    const { lines } = await exec(['-hide_banner', '-i', input]);
    return parseInfo(lines);
}

async function loadEngine() {
    setProgress(els.progress, 0);
    setStatus(els.status, `Loading the converter (about ${ENGINE_MB} MB the first time)…`);
    let shown = 0;
    state.encoders = await engine.load((loaded, total) => {
        setProgress(els.progress, loaded / total);
        if (loaded >= total) {
            setStatus(els.status, 'Checking and starting the converter…');
        } else if (performance.now() - shown > 1000) {
            shown = performance.now();
            setStatus(els.status, `Downloading the converter… ${formatBytes(loaded)} of ${formatBytes(total)}`);
        }
    });
    renderFormats();
    updatePanels();
    return state.encoders;
}

function trackProgress(job, index, began) {
    const before = job.steps.slice(0, index).reduce((sum, step) => sum + step.weight, 0);
    const label = job.steps[index].label ?? 'Converting';
    let shown = 0;
    return (seconds) => {
        if (!job.seconds || !(seconds >= 0)) return;
        const fraction = before + job.steps[index].weight * Math.min(1, seconds / job.seconds);
        setProgress(els.progress, fraction);
        const now = performance.now();
        if (now - shown < 1000) return;
        shown = now;
        const elapsed = (now - began) / 1000;
        const left = fraction >= 0.02 && elapsed >= 2 ? `, about ${formatClock(elapsed * (1 - fraction) / fraction)} left` : '';
        setStatus(els.status, `${label}… ${Math.round(fraction * 100)}%${left}`);
    };
}

async function encode(input, settings, encoders) {
    setProgress(els.progress, null);
    setStatus(els.status, 'Reading your file…');
    state.info = await probe(input);
    showFile();
    const job = buildJob({ settings, info: state.info, encoders, input, outDir: engine.OUT_DIR });
    const began = performance.now();
    for (const [index, step] of job.steps.entries()) {
        setStatus(els.status, `${step.label ?? 'Converting'}…`);
        const track = trackProgress(job, index, began);
        track(0);
        const { code, lines } = await exec(step.args, track);
        if (code !== 0) throw new Error(explainFailure(lines.slice(-12).join('\n')));
    }
    const data = await engine.readFile(job.output);
    if (!data.length) throw new Error('The conversion produced an empty file. Try other settings or another file.');
    return { blob: new Blob([data], { type: FORMATS[settings.format].mime }), job };
}

async function convert() {
    let settings;
    try {
        settings = readSettings();
    } catch (error) {
        setStatus(els.status, errorMessage(error), 'error');
        return;
    }
    setBusy(true);
    clearResult();
    try {
        const encoders = await loadEngine();
        const output = await engine.withInput(state.file, input => encode(input, settings, encoders));
        showResult(output, settings);
        if (state.file.size >= RELEASE_BYTES) engine.reset();
    } catch (error) {
        if (state.cancelled) {
            setStatus(els.status, 'Cancelled. Nothing was changed.');
        } else {
            engine.reset();
            setStatus(els.status, errorMessage(error), 'error');
        }
    }
    setProgress(els.progress, null);
    setBusy(false);
}

/* ---------- Result ---------- */

function resultPreview(kind, url) {
    const element = document.createElement(kind === 'gif' ? 'img' : kind);
    element.src = url;
    if (kind === 'gif') {
        element.alt = 'Preview of the animated GIF';
        element.className = 'mc-gif';
        return element;
    }
    element.controls = true;
    element.className = kind === 'video' ? 'mc-media' : 't-audio';
    element.setAttribute('aria-label', `Preview of the converted ${kind}`);
    element.addEventListener('error', () => {
        element.replaceWith(paragraph('t-hint', 'This browser cannot preview the result, but the file can still be downloaded.'));
    }, { once: true });
    return element;
}

function clearResult() {
    els.result.hidden = true;
    els.resultPlayer.replaceChildren();
    if (state.resultUrl) URL.revokeObjectURL(state.resultUrl);
    state.resultUrl = state.output = null;
}

function showResult({ blob, job }, settings) {
    const { file } = state;
    const { kind, ext } = FORMATS[settings.format];
    const name = `${baseName(file.name)}${extensionOf(file.name) === ext ? '-converted' : ''}.${ext}`;
    const change = savingText(file.size, blob.size);
    const delta = document.createElement('span');
    delta.className = change.good ? 't-good' : '';
    delta.textContent = change.text;
    state.output = { blob, name };
    state.resultUrl = URL.createObjectURL(blob);
    els.resultPlayer.replaceChildren(resultPreview(kind, state.resultUrl));
    fillList(els.resultFacts, [
        ['Format', job.label],
        ['File name', name],
        ['Size', [`${formatBytes(file.size)} → ${formatBytes(blob.size)} (`, delta, ')']],
        job.seconds != null && ['Length', formatClock(job.seconds)]
    ].filter(Boolean));
    els.resultNote.hidden = !job.fallback;
    els.resultNote.textContent = `The preferred encoder is not part of this converter, so ${job.label} was used instead.`;
    els.result.hidden = false;
    setStatus(els.status, `Done. ${formatBytes(file.size)} → ${formatBytes(blob.size)}, ${change.text}.`, 'ok');
    els.result.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
}

/* ---------- Wiring ---------- */

setupDropzone(els.drop, {
    onFiles: ([file]) => selectFile(file),
    onReject: () => setStatus(els.status, 'That file type is not supported. Choose a video or audio file.', 'error')
});
els.format.addEventListener('change', updatePanels);
els.mute.addEventListener('change', updatePanels);
els.markStart.addEventListener('click', () => { els.start.value = formatClock(state.player.currentTime, 1); });
els.markEnd.addEventListener('click', () => { els.end.value = formatClock(state.player.currentTime, 1); });
els.convert.addEventListener('click', convert);
els.cancel.addEventListener('click', () => {
    state.cancelled = true;
    engine.cancel();
});
els.download.addEventListener('click', () => downloadBlob(state.output.blob, state.output.name));

els.engineNote.textContent = `The first conversion downloads the converter (about ${ENGINE_MB} MB) and your browser keeps it afterwards. Conversion runs on your device's processor, so long videos take a while. Keep this tab open while it works.`;
renderFormats();
updatePanels();
