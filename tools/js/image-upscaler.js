import {
    initPage, setupDropzone, decodeImage, imageSize, canvasToBlob, baseName, formatBytes, downloadBlob,
    setStatus, setProgress, errorMessage, hasTransparency, extensionFor, supportsEncoding
} from './common.js';
import { createWorkerClient, formatDuration } from './ai-client.js';

initPage();

const $ = id => document.getElementById(id);
const status = $('status');
const progress = $('progress');
const run = $('run');
const stop = $('stop');
const model = $('model');
const device = $('device');
const after = $('after');
const compare = $('compare');
const format = $('format');

const SCALES = { standard2: 2, standard4: 4, real: 4, compressed: 4, classical: 2 };
const MAX_OUTPUT_SIDE = 4096;
const FORCE_STOP_MS = 3000;
const SHARPEN = 0.6;

const client = createWorkerClient(new URL('./upscale-worker.js', import.meta.url), { status, progress });

let file = null;
let originalUrl = null;
let job = null;
let result = null;

const isStandard = () => model.value.startsWith('standard');

function setBusy(busy) {
    run.disabled = busy || !file;
    model.disabled = busy;
    device.disabled = busy || isStandard();
    stop.hidden = !busy || isStandard();
    stop.disabled = false;
}

// The AI model reads RGB only, so transparent images are flattened onto white and the
// original alpha is applied to the enlarged result afterwards.
async function prepare(source, scale) {
    const image = await decodeImage(source);
    try {
        const size = imageSize(image);
        const k = Math.min(1, Math.floor(MAX_OUTPUT_SIDE / scale) / Math.max(size.width, size.height));
        const width = Math.max(1, Math.round(size.width * k));
        const height = Math.max(1, Math.round(size.height * k));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        let context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0, width, height);
        const transparent = hasTransparency(context, width, height);
        let flat = canvas;
        if (transparent) {
            flat = document.createElement('canvas');
            flat.width = width;
            flat.height = height;
            context = flat.getContext('2d', { willReadFrequently: true });
            context.fillStyle = '#ffffff';
            context.fillRect(0, 0, width, height);
            context.drawImage(canvas, 0, 0);
        }
        return { size, width, height, source: canvas, alphaMask: transparent ? canvas : null, flat };
    } finally {
        image.close?.();
    }
}

// Smooth enlargement followed by a light unsharp mask (5-tap binomial blur), alpha untouched.
async function standardEnlarge(prepared, scale) {
    const width = prepared.width * scale;
    const height = prepared.height * scale;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingQuality = 'high';
    context.drawImage(prepared.source, 0, 0, width, height);
    await new Promise(resolve => setTimeout(resolve));
    const image = context.getImageData(0, 0, width, height);
    const data = image.data;
    const blurred = new Uint8ClampedArray(data.length);
    const at = (index, limit) => Math.max(0, Math.min(limit - 1, index));
    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
            const a = (row + at(x - 2, width)) * 4, b = (row + at(x - 1, width)) * 4, c = (row + x) * 4;
            const d = (row + at(x + 1, width)) * 4, e = (row + at(x + 2, width)) * 4;
            for (let channel = 0; channel < 3; channel++) {
                blurred[c + channel] = (data[a + channel] + 4 * data[b + channel] + 6 * data[c + channel] + 4 * data[d + channel] + data[e + channel]) / 16;
            }
        }
    }
    await new Promise(resolve => setTimeout(resolve));
    for (let y = 0; y < height; y++) {
        const rows = [-2, -1, 0, 1, 2].map(offset => at(y + offset, height) * width);
        for (let x = 0; x < width; x++) {
            const i = (rows[2] + x) * 4;
            for (let channel = 0; channel < 3; channel++) {
                const blur = (blurred[(rows[0] + x) * 4 + channel] + 4 * blurred[(rows[1] + x) * 4 + channel] + 6 * blurred[i + channel]
                    + 4 * blurred[(rows[3] + x) * 4 + channel] + blurred[(rows[4] + x) * 4 + channel]) / 16;
                data[i + channel] += SHARPEN * (data[i + channel] - blur);
            }
        }
    }
    return { width, height, pixels: data.buffer, device: 'standard' };
}

function show(output, prepared, seconds, note = '') {
    after.width = output.width;
    after.height = output.height;
    const context = after.getContext('2d');
    context.putImageData(new ImageData(new Uint8ClampedArray(output.pixels), output.width, output.height), 0, 0);
    const restoreAlpha = output.device !== 'standard' && prepared.alphaMask;
    if (restoreAlpha) {
        context.globalCompositeOperation = 'destination-in';
        context.imageSmoothingQuality = 'high';
        context.drawImage(prepared.alphaMask, 0, 0, output.width, output.height);
        context.globalCompositeOperation = 'source-over';
    }
    compare.classList.toggle('t-checker', Boolean(prepared.alphaMask));
    $('before').src = originalUrl;
    $('slider').value = 50;
    compare.style.setProperty('--pos', '50%');
    const { size } = prepared;
    const how = { standard: 'with standard enlargement', webgpu: 'with the AI model on the graphics card', wasm: 'with the AI model on the CPU' }[output.device];
    const shrunk = prepared.width !== size.width ? ` Your photo was reduced from ${size.width}×${size.height} px first to keep the result within ${MAX_OUTPUT_SIDE} px.` : '';
    $('resultInfo').textContent = `${prepared.width}×${prepared.height} px → ${output.width}×${output.height} px (${output.width / prepared.width}×), ${how} in ${seconds.toFixed(1)} s.${note}${shrunk}`;
    result = { transparent: Boolean(prepared.alphaMask), scale: output.width / prepared.width };
    $('resultCard').hidden = false;
    $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

setupDropzone($('drop'), {
    paste: true,
    onFiles([selected]) {
        file = selected;
        if (originalUrl) URL.revokeObjectURL(originalUrl);
        originalUrl = URL.createObjectURL(file);
        $('fileInfo').textContent = `${file.name || 'Pasted image'} · ${formatBytes(file.size)}`;
        $('resultCard').hidden = true;
        result = null;
        setBusy(Boolean(job));
        setStatus(status, 'Ready. Press "Upscale".');
    },
    onReject: () => setStatus(status, 'Please choose an image file.', 'error')
});

model.addEventListener('change', () => setBusy(Boolean(job)));
setBusy(false);

async function runAi(prepared) {
    const buffer = prepared.flat.getContext('2d').getImageData(0, 0, prepared.width, prepared.height).data.buffer;
    let started = 0;
    const call = client.call(
        'upscale',
        { model: model.value, device: device.value, width: prepared.width, height: prepared.height, pixels: buffer },
        {
            transfer: [buffer],
            onEvent(event) {
                if (event.ready) {
                    started = performance.now();
                    setProgress(progress, 0);
                    setStatus(status, `Upscaling on your ${event.device === 'webgpu' ? 'graphics card' : 'CPU'}: 0 of ${event.total} parts…`);
                } else if (event.tile) {
                    const elapsed = (performance.now() - started) / 1000;
                    const left = event.tile < event.total ? ` · about ${formatDuration(elapsed / event.tile * (event.total - event.tile))} left` : '';
                    setProgress(progress, event.tile / event.total);
                    setStatus(status, `Upscaling: ${event.tile} of ${event.total} parts${left}`);
                }
            }
        }
    );
    job = call;
    const output = await call;
    return { output, seconds: (performance.now() - started) / 1000 };
}

run.addEventListener('click', async () => {
    if (!file || job) return;
    setBusy(true);
    const scale = SCALES[model.value];
    try {
        setStatus(status, 'Preparing image…');
        const prepared = await prepare(file, scale);
        if (isStandard()) {
            const started = performance.now();
            setStatus(status, 'Enlarging…');
            const output = await standardEnlarge(prepared, scale);
            show(output, prepared, (performance.now() - started) / 1000);
            setStatus(status, 'Done. Drag the slider to compare, then download.', 'ok');
            return;
        }
        try {
            const { output, seconds } = await runAi(prepared);
            show(output, prepared, seconds);
            setStatus(status, 'Done. Drag the slider to compare, then download.', 'ok');
        } catch (error) {
            if (error.cancelled || error.message === 'Stopped.') throw error;
            console.warn('AI upscaling failed, using standard enlargement:', error);
            job = null;
            setProgress(progress, null);
            setStatus(status, 'The AI model could not run on this device. Using standard enlargement instead…');
            const started = performance.now();
            const output = await standardEnlarge(prepared, scale);
            show(output, prepared, (performance.now() - started) / 1000, ' The AI model could not run on this device, so standard enlargement was used.');
            setStatus(status, 'Done with standard enlargement (the AI model could not run here).', 'ok');
        }
    } catch (error) {
        const stopped = error.cancelled || error.message === 'Stopped.';
        setStatus(status, stopped ? 'Stopped.' : `Upscaling failed: ${errorMessage(error)}`, stopped ? '' : 'error');
    } finally {
        job = null;
        setProgress(progress, null);
        setBusy(false);
    }
});

stop.addEventListener('click', () => {
    const current = job;
    if (!current) return;
    stop.disabled = true;
    setStatus(status, 'Stopping…');
    current.cancel();
    // A running model call cannot always be interrupted, so release the worker if it does not stop.
    setTimeout(() => { if (job === current) client.terminate(); }, FORCE_STOP_MS);
});

$('slider').addEventListener('input', (event) => compare.style.setProperty('--pos', `${event.target.value}%`));

supportsEncoding('image/webp').then((ok) => {
    if (!ok) format.querySelector('[value="image/webp"]').remove();
});

$('download').addEventListener('click', async () => {
    if (!result) return;
    const type = format.value;
    let canvas = after;
    // JPEG has no transparency, so flatten onto white.
    if (type === 'image/jpeg' && result.transparent) {
        canvas = document.createElement('canvas');
        canvas.width = after.width;
        canvas.height = after.height;
        const context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(after, 0, 0);
    }
    try {
        const blob = await canvasToBlob(canvas, type, type === 'image/png' ? undefined : 0.92);
        downloadBlob(blob, `${baseName(file?.name || 'image')}-${result.scale}x.${extensionFor(type)}`);
    } catch (error) {
        setStatus(status, errorMessage(error), 'error');
    }
});
