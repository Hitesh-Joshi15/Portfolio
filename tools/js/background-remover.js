import {
    initPage, setupDropzone, decodeImage, imageSize, canvasToBlob, baseName, formatBytes,
    downloadBlob, setStatus, setProgress
} from './common.js';

initPage();

const $ = id => document.getElementById(id);
const model = $('model');
const run = $('run');
const status = $('status');
const progress = $('progress');
const resultCanvas = $('result');
const background = $('background');
const customColor = $('customColor');

// Keeps memory and processing time reasonable on phones; the model works at ~1K internally anyway.
const MAX_SIDE = 2560;

let file = null;
let originalUrl = null;
let cutout = null;
let worker = null;
let pending = null;

function getWorker() {
    if (worker) return worker;
    worker = new Worker(new URL('./bg-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
        if (data.type === 'progress') {
            setProgress(progress, data.total ? data.loaded / data.total : 0);
            setStatus(status, `Downloading model… ${formatBytes(data.loaded)}${data.total ? ` of ${formatBytes(data.total)}` : ''}`);
        } else if (data.type === 'status') {
            setStatus(status, data.message);
            if (!data.message.startsWith('Downloading')) setProgress(progress, null);
        } else if (data.type === 'result') {
            pending?.resolve(data);
        } else if (data.type === 'error') {
            pending?.reject(new Error(data.message));
        }
    };
    worker.onerror = (event) => {
        pending?.reject(new Error(event.message || 'The AI worker could not start. Your browser may not support module workers.'));
        worker = null;
    };
    return worker;
}

async function readPixels(selected) {
    const image = await decodeImage(selected);
    try {
        const { width, height } = imageSize(image);
        const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return context.getImageData(0, 0, canvas.width, canvas.height);
    } finally {
        image.close?.();
    }
}

function backgroundColour() {
    if (background.value === 'transparent') return null;
    return background.value === 'custom' ? customColor.value : background.value;
}

function paint() {
    if (!cutout) return;
    resultCanvas.width = cutout.width;
    resultCanvas.height = cutout.height;
    const context = resultCanvas.getContext('2d');
    const colour = backgroundColour();
    context.clearRect(0, 0, cutout.width, cutout.height);
    if (colour) {
        context.fillStyle = colour;
        context.fillRect(0, 0, cutout.width, cutout.height);
    }
    context.drawImage(cutout, 0, 0);
    $('resultBox').classList.toggle('t-checker', !colour);
}

setupDropzone($('drop'), {
    paste: true,
    onFiles([selected]) {
        file = selected;
        if (originalUrl) URL.revokeObjectURL(originalUrl);
        originalUrl = URL.createObjectURL(file);
        $('original').src = originalUrl;
        $('fileInfo').textContent = `${file.name || 'Pasted image'} · ${formatBytes(file.size)}`;
        run.disabled = false;
        setStatus(status, 'Ready. Press "Remove background".');
    },
    onReject: () => setStatus(status, 'Please choose an image file.', 'error')
});

run.addEventListener('click', async () => {
    if (!file) return;
    run.disabled = true;
    model.disabled = true;
    const started = performance.now();
    try {
        setStatus(status, 'Preparing image…');
        const pixels = await readPixels(file);
        const job = new Promise((resolve, reject) => { pending = { resolve, reject }; });
        getWorker().postMessage({
            type: 'run', model: model.value, width: pixels.width, height: pixels.height, pixels: pixels.data.buffer
        }, [pixels.data.buffer]);
        const result = await job;
        const data = new ImageData(new Uint8ClampedArray(result.pixels), result.width, result.height);
        cutout?.close?.();
        cutout = await createImageBitmap(data);
        paint();
        $('resultCard').hidden = false;
        setStatus(status, `Done in ${((performance.now() - started) / 1000).toFixed(1)} s. Choose a background and download.`, 'ok');
        $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
        setStatus(status, `Background removal failed: ${error.message}`, 'error');
    } finally {
        pending = null;
        setProgress(progress, null);
        run.disabled = false;
        model.disabled = false;
    }
});

background.addEventListener('change', () => {
    $('customField').hidden = background.value !== 'custom';
    paint();
});
customColor.addEventListener('input', paint);

$('download').addEventListener('click', async () => {
    if (!cutout) return;
    const blob = await canvasToBlob(resultCanvas, 'image/png');
    downloadBlob(blob, `${baseName(file?.name || 'image')}-no-bg.png`);
});
