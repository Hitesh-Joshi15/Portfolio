import {
    initPage, setupDropzone, decodeImage, imageSize, canvasToBlob, baseName, formatBytes,
    copyText, downloadBlob, setStatus, setProgress, errorMessage, webGpuInfo
} from './common.js';
import { createWorkerClient } from './ai-client.js';

initPage();

const $ = id => document.getElementById(id);
const status = $('status');
const progress = $('progress');
const loadButton = $('load');
const deviceSelect = $('device');
const stopButton = $('stop');
const chips = Array.from(document.querySelectorAll('[data-task]'));
const view = $('view');
const altText = $('altText');
const showLabels = $('showLabels');

const ALT_LIMIT = 125;
const SEND_SIDE = 1536;
const VIEW_SIDE = 1600;
const EXPORT_SIDE = 2048;
const FORCE_STOP_MS = 3000;
const PALETTE = [
    '#d62839', '#1c64f2', '#2b8a3e', '#c2410c', '#7e22ce', '#0e7490', '#be185d', '#4d7c0f', '#a16207', '#475569'
];

const TASKS = {
    caption: { prompt: '<CAPTION>', busy: 'Writing a caption' },
    alt: { prompt: '<CAPTION>', busy: 'Writing alt text' },
    detailed: { prompt: '<DETAILED_CAPTION>', busy: 'Writing a detailed description', title: 'Detailed description' },
    verydetailed: { prompt: '<MORE_DETAILED_CAPTION>', busy: 'Writing a very detailed description', title: 'Very detailed description' },
    objects: { prompt: '<OD>', busy: 'Detecting objects' },
    text: { prompt: '<OCR>', busy: 'Reading text' }
};

const client = createWorkerClient(new URL('./describe-worker.js', import.meta.url), { status, progress });

let bitmap = null;
let sourceName = 'image';
let ready = false;
let busy = false;
let deviceUsed = null;
let job = null;
let objects = [];
let cache = new Map();

const deviceName = () => (deviceUsed === 'webgpu' ? 'graphics card' : 'CPU');

function refresh() {
    const enabled = ready && bitmap && !busy;
    for (const chip of chips) chip.disabled = !enabled;
    loadButton.disabled = busy;
    deviceSelect.disabled = busy;
    stopButton.hidden = !(busy && ready);
    stopButton.disabled = false;
}

function setBusy(value) {
    busy = value;
    refresh();
}

/* ---------- Drawing ---------- */

function colourFor(labels, label) {
    return PALETTE[labels.indexOf(label) % PALETTE.length];
}

// k converts CSS pixels to canvas pixels so lines and labels stay readable at any display size.
function paint(canvas, k, withBoxes) {
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (!withBoxes || !objects.length) return;
    const labels = [...new Set(objects.map(item => item.label))];
    const line = Math.max(2, 2 * k);
    const fontSize = Math.round(13 * k);
    context.lineWidth = line;
    context.lineJoin = 'round';
    context.font = `700 ${fontSize}px "Source Sans 3", "Segoe UI", system-ui, sans-serif`;
    context.textBaseline = 'middle';
    for (const { label, box } of objects) {
        const colour = colourFor(labels, label);
        const x = box[0] * canvas.width;
        const y = box[1] * canvas.height;
        const width = (box[2] - box[0]) * canvas.width;
        const height = (box[3] - box[1]) * canvas.height;
        context.strokeStyle = colour;
        context.strokeRect(x, y, width, height);
        if (!showLabels.checked) continue;
        const padding = fontSize * 0.35;
        const tagWidth = context.measureText(label).width + padding * 2;
        const tagHeight = fontSize * 1.45;
        const tagX = Math.min(Math.max(0, x - line / 2), Math.max(0, canvas.width - tagWidth));
        const tagY = y - line / 2 - tagHeight >= 0 ? y - line / 2 - tagHeight : Math.min(y + line / 2, canvas.height - tagHeight);
        context.fillStyle = colour;
        context.fillRect(tagX, tagY, tagWidth, tagHeight);
        context.fillStyle = '#ffffff';
        context.fillText(label, tagX + padding, tagY + tagHeight / 2 + 1);
    }
}

function sizeFor(longSide) {
    const { width, height } = imageSize(bitmap);
    const scale = Math.min(1, longSide / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function drawView() {
    if (!bitmap) return;
    const { width, height } = sizeFor(VIEW_SIDE);
    view.width = width;
    view.height = height;
    const shown = view.getBoundingClientRect().width;
    paint(view, shown > 0 ? Math.max(1, width / shown) : 1, true);
    view.setAttribute('aria-label', objects.length
        ? `Selected image with ${objects.length} labelled object${objects.length === 1 ? '' : 's'}`
        : 'Selected image');
}

let resizeTimer = 0;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawView, 150);
});

/* ---------- Results ---------- */

function toAltText(caption) {
    let text = caption.trim().replace(/\s+/g, ' ');
    text = text.replace(/^(?:an?|the)\s+(?:image|picture|photo|photograph|illustration)\s+(?:of|showing|that shows|depicting)\s+/i, '');
    text = text.replace(/^(?:image|picture|photo|photograph)\s+of\s+/i, '');
    if (text.length > ALT_LIMIT) {
        const sentences = text.match(/[^.!?]+[.!?]+/g) || [];
        let fitted = '';
        for (const sentence of sentences) {
            if ((fitted + sentence).trim().length > ALT_LIMIT) break;
            fitted += sentence;
        }
        if (fitted.trim()) {
            text = fitted.trim();
        } else {
            text = text.slice(0, ALT_LIMIT - 1);
            text = text.replace(/\s+\S*$/, '').replace(/[\s,;:]+(?:a|an|the|of|and|with|on|in|at|to|by|for)$/i, '');
        }
    }
    text = text.replace(/[\s,;:]+$/, '');
    if (!text) return '';
    text = text[0].toUpperCase() + text.slice(1);
    return /[.!?]$/.test(text) ? text : `${text}.`;
}

function updateAltCount() {
    const length = altText.value.length;
    const count = $('altCount');
    count.textContent = `${length} / ${ALT_LIMIT} characters${length > ALT_LIMIT ? ' (a little long; screen readers may read it in full, so shorter is kinder)' : ''}`;
    count.classList.toggle('over', length > ALT_LIMIT);
}

function renderLegend() {
    const counts = new Map();
    for (const { label } of objects) counts.set(label, (counts.get(label) ?? 0) + 1);
    const labels = [...counts.keys()];
    $('legend').replaceChildren(...labels.map((label) => {
        const item = document.createElement('li');
        const swatch = document.createElement('span');
        swatch.className = 'd-swatch';
        swatch.style.background = colourFor(labels, label);
        swatch.setAttribute('aria-hidden', 'true');
        const name = document.createElement('span');
        name.textContent = label;
        const count = document.createElement('small');
        count.textContent = `×${counts.get(label)}`;
        item.append(swatch, name, count);
        return item;
    }));
    $('objectsSummary').textContent = objects.length
        ? `Found ${objects.length} object${objects.length === 1 ? '' : 's'} (${labels.length} kind${labels.length === 1 ? '' : 's'}). Boxes are drawn on the image.`
        : 'No objects were detected in this image.';
    $('downloadAnnotated').disabled = !objects.length;
    showLabels.disabled = !objects.length;
}

function reveal(block) {
    $('resultsEmpty').hidden = true;
    block.hidden = false;
    block.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function show(key, output) {
    if (key === 'caption') {
        $('captionOut').textContent = output.text || 'No caption was produced.';
        reveal($('blockCaption'));
    } else if (key === 'alt') {
        altText.value = toAltText(output.text);
        updateAltCount();
        reveal($('blockAlt'));
    } else if (key === 'detailed' || key === 'verydetailed') {
        $('detailedTitle').textContent = TASKS[key].title;
        $('detailedOut').textContent = output.text || 'No description was produced.';
        reveal($('blockDetailed'));
    } else if (key === 'objects') {
        objects = output.objects;
        renderLegend();
        drawView();
        reveal($('blockObjects'));
    } else if (key === 'text') {
        $('textOut').textContent = output.text || 'No text was found in this image.';
        reveal($('blockText'));
    }
}

function clearResults() {
    cache = new Map();
    objects = [];
    for (const block of document.querySelectorAll('#results section')) block.hidden = true;
    $('resultsEmpty').hidden = false;
    altText.value = '';
    $('legend').replaceChildren();
}

/* ---------- Model and image ---------- */

function setReady(value) {
    ready = value;
    loadButton.innerHTML = value
        ? '<i class="fas fa-check" aria-hidden="true"></i> Loaded'
        : '<i class="fas fa-download" aria-hidden="true"></i> Load model';
    refresh();
}

loadButton.addEventListener('click', async () => {
    if (busy) return;
    const started = performance.now();
    setReady(false);
    setBusy(true);
    setStatus(status, 'Starting…');
    setProgress(progress, 0);
    try {
        const result = await client.call('load', { device: deviceSelect.value });
        deviceUsed = result.device;
        const seconds = ((performance.now() - started) / 1000).toFixed(0);
        setReady(true);
        setStatus(status, `Model ready on your ${deviceName()} (${seconds} s). ${bitmap ? 'Choose a task.' : 'Now add an image.'}`, 'ok');
    } catch (error) {
        setStatus(status, `Could not load the model: ${errorMessage(error)}${deviceSelect.value === 'auto' ? ' You could also try "CPU only".' : ''}`, 'error');
    } finally {
        setProgress(progress, null);
        setBusy(false);
    }
});

deviceSelect.addEventListener('change', () => {
    if (!ready) return;
    setReady(false);
    setStatus(status, 'Press "Load model" to switch.');
});

setupDropzone($('drop'), {
    paste: true,
    async onFiles([file]) {
        if (busy) {
            setStatus(status, 'Please wait for the current task to finish, or press Stop.', 'error');
            return;
        }
        try {
            const decoded = await decodeImage(file);
            bitmap?.close?.();
            bitmap = decoded;
            sourceName = file.name || 'pasted-image.png';
            const { width, height } = imageSize(bitmap);
            $('fileInfo').textContent = `${sourceName} · ${width} × ${height} px · ${formatBytes(file.size)}`;
            $('preview').hidden = false;
            clearResults();
            drawView();
            refresh();
            setStatus(status, ready ? 'Image ready. Choose a task.' : 'Image ready. Load the model, then choose a task.');
        } catch (error) {
            setStatus(status, errorMessage(error), 'error');
        }
    },
    onReject: () => setStatus(status, 'Please choose an image file (PNG, JPG, WebP, BMP or GIF).', 'error')
});

/* ---------- Running tasks ---------- */

function pixelsForModel() {
    const { width, height } = sizeFor(SEND_SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    return { width, height, pixels: context.getImageData(0, 0, width, height).data.buffer };
}

async function runTask(key) {
    if (!bitmap || !ready || busy) return;
    const task = TASKS[key];
    const started = performance.now();
    setBusy(true);
    try {
        let output = cache.get(task.prompt);
        if (!output) {
            setStatus(status, 'Preparing the image…');
            const input = pixelsForModel();
            setStatus(status, `${task.busy} on your ${deviceName()}…`);
            job = client.call('run', { task: task.prompt, width: input.width, height: input.height, pixels: input.pixels }, { transfer: [input.pixels] });
            output = await job;
            cache.set(task.prompt, output);
        }
        show(key, output);
        setStatus(status, `Done in ${((performance.now() - started) / 1000).toFixed(1)} s on your ${deviceName()}.`, 'ok');
    } catch (error) {
        if (error.cancelled || error.message === 'Stopped.' || error.message === 'Cancelled') {
            if (!ready) setStatus(status, 'Stopped. The model was released, so press "Load model" again (it is cached, so this is quick).');
            else setStatus(status, 'Stopped.');
        } else {
            setStatus(status, `Something went wrong: ${errorMessage(error)}${deviceUsed === 'webgpu' ? ' If this keeps happening, choose "CPU only" and load the model again.' : ''}`, 'error');
        }
    } finally {
        job = null;
        setBusy(false);
    }
}

for (const chip of chips) chip.addEventListener('click', () => runTask(chip.dataset.task));

stopButton.addEventListener('click', () => {
    const current = job;
    if (!current) return;
    stopButton.disabled = true;
    setStatus(status, 'Stopping…');
    current.cancel();
    // A running model call cannot be interrupted mid-step on every device, so release the worker if it does not stop.
    setTimeout(() => {
        if (job !== current) return;
        client.terminate();
        setReady(false);
    }, FORCE_STOP_MS);
});

/* ---------- Output actions ---------- */

for (const button of document.querySelectorAll('[data-copy]')) {
    button.addEventListener('click', () => {
        const source = $(button.dataset.copy);
        copyText(source.value ?? source.textContent, button);
    });
}

altText.addEventListener('input', updateAltCount);
showLabels.addEventListener('change', drawView);

$('downloadAnnotated').addEventListener('click', async () => {
    if (!bitmap) return;
    const canvas = document.createElement('canvas');
    const { width, height } = sizeFor(EXPORT_SIDE);
    canvas.width = width;
    canvas.height = height;
    paint(canvas, Math.max(1, width / 900), true);
    downloadBlob(await canvasToBlob(canvas, 'image/png'), `${baseName(sourceName)}-objects.png`);
});

let gpuF16 = false;

function updateDeviceNote() {
    const useGpu = gpuF16 && deviceSelect.value === 'auto';
    $('deviceNote').textContent = useGpu
        ? 'Download: about 340 MB (Florence-2 base, fp16 and 4-bit weights for your graphics card). It downloads once, then your browser keeps it. If the graphics card cannot run it, the 263 MB CPU version is downloaded instead.'
        : 'Download: about 263 MB (Florence-2 base, 8-bit weights for the CPU). It downloads once, then your browser keeps it.'
            + (deviceSelect.value === 'auto' && !gpuF16 ? ' WebGPU with fp16 was not found, so it runs on your CPU, which is slower.' : ' CPU mode is slower, so expect a few seconds to a minute per task.');
}

deviceSelect.addEventListener('change', updateDeviceNote);
webGpuInfo().then((gpu) => {
    gpuF16 = gpu.available && gpu.f16;
    updateDeviceNote();
});
