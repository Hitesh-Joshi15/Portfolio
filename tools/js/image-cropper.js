import {
    initPage, setupDropzone, decodeImage, imageSize, canvasToBlob, supportsEncoding, baseName,
    extensionFor, formatBytes, downloadBlob, setStatus, errorMessage
} from './common.js';

initPage();

const $ = id => document.getElementById(id);
const status = $('status');
const fileInfo = $('fileInfo');
const editor = $('editor');
const viewport = $('viewport');
const stage = $('stage');
const view = $('view');
const cropBox = $('crop');
const cropInfo = $('cropInfo');
const ratios = $('ratios');
const swapRatio = $('swapRatio');
const circle = $('circle');
const fields = { x: $('cropX'), y: $('cropY'), w: $('cropW'), h: $('cropH') };
const straighten = $('straighten');
const zoom = $('zoom');
const sizeMode = $('sizeMode');
const customSize = $('customSize');
const outW = $('outW');
const outH = $('outH');
const keepRatio = $('keepRatio');
const format = $('format');
const quality = $('quality');
const qualityField = $('qualityField');
const estimate = $('estimate');
const preview = $('preview');
const download = $('download');

const MAX_SIDE = 8192;
const MAX_PIXELS = 32e6;
const MAX_OUT_PIXELS = 36e6;
const PROXY_SIDE = 2048;
const MAX_VIEW_SIDE = 4096;
const PREVIEW_SIDE = 240;
const ESTIMATE_PIXELS = 1.5e6;
const MIN_CROP = 4;

const state = {
    source: null,
    proxy: null,
    proxyScale: 1,
    width: 0,
    height: 0,
    name: 'image',
    quarter: 0,
    flipH: false,
    flipV: false,
    angle: 0,
    zoom: 1,
    ratio: null,
    crop: { x: 0, y: 0, w: 1, h: 1 }
};

const scratch = document.createElement('canvas');
const supported = new Set();
const supportReady = Promise.all(Array.from(format.options, async (option) => {
    if (await supportsEncoding(option.value)) supported.add(option.value);
}));

let loadToken = 0;
let drag = null;
let viewFrame = 0;
let outputFrame = 0;
let estimateTimer = 0;
let estimateRun = 0;
let lastWidth = 0;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const stageSize = () => (state.quarter % 2 ? { w: state.height, h: state.width } : { w: state.width, h: state.height });

/* ---------- Loading ---------- */

function scaledCopy(source, width, height) {
    const copy = Object.assign(document.createElement('canvas'), { width, height });
    const context = copy.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, width, height);
    return copy;
}

async function load(file) {
    const token = ++loadToken;
    setStatus(status, `Opening ${file.name}…`);
    let image;
    try {
        image = await decodeImage(file);
    } catch (error) {
        if (token === loadToken) setStatus(status, errorMessage(error), 'error');
        return;
    }
    await supportReady;
    const { width, height } = imageSize(image);
    if (token !== loadToken || !width || !height) {
        image.close?.();
        if (token === loadToken) setStatus(status, `${file.name} has no readable size.`, 'error');
        return;
    }

    const shrink = Math.min(1, MAX_SIDE / Math.max(width, height), Math.sqrt(MAX_PIXELS / (width * height)));
    let source = image;
    if (shrink < 1) {
        source = scaledCopy(image, Math.max(1, Math.round(width * shrink)), Math.max(1, Math.round(height * shrink)));
        image.close?.();
    }
    state.source?.close?.();
    state.source = source;
    state.name = file.name;
    ({ width: state.width, height: state.height } = imageSize(source));

    const longest = Math.max(state.width, state.height);
    state.proxy = longest > PROXY_SIDE
        ? scaledCopy(source, Math.round(state.width * PROXY_SIDE / longest), Math.round(state.height * PROXY_SIDE / longest))
        : null;
    state.proxyScale = state.proxy ? state.proxy.width / state.width : 1;

    format.value = ['image/jpeg', 'image/webp'].includes(file.type) ? file.type : 'image/png';
    editor.hidden = false;
    resetAll();
    fileInfo.textContent = `${file.name} (${width} × ${height} px)`;

    const note = shrink < 1
        ? ` This image is very large, so it was scaled down to ${state.width} × ${state.height} px to keep cropping fast and avoid running out of memory.`
        : '';
    setStatus(status, `Opened ${file.name}: ${width} × ${height} px. Drag the handles to crop.${note}`, 'ok');
}

function resetAll() {
    Object.assign(state, { quarter: 0, flipH: false, flipV: false, angle: 0, zoom: 1, ratio: null });
    const { w: W, h: H } = stageSize();
    const w = Math.round(W * 0.8);
    const h = Math.round(H * 0.8);
    state.crop = { x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w, h };
    straighten.value = 0;
    zoom.value = 1;
    circle.checked = false;
    keepRatio.checked = true;
    keepRatio.disabled = false;
    sizeMode.value = 'original';
    customSize.hidden = true;
    syncControls();
    layout();
    syncCrop();
}

/* ---------- Geometry ---------- */

function fitRect({ x, y, w, h }) {
    const { w: W, h: H } = stageSize();
    w = clamp(Math.round(w), 1, W);
    h = clamp(Math.round(h), 1, H);
    if (state.ratio) {
        h = Math.max(1, Math.round(w * state.ratio.h / state.ratio.w));
        if (h > H) {
            h = H;
            w = Math.min(W, Math.round(h * state.ratio.w / state.ratio.h));
        }
    }
    return { x: clamp(Math.round(x), 0, W - w), y: clamp(Math.round(y), 0, H - h), w, h };
}

function fitToRatio(rect, ratio) {
    const { w: W, h: H } = stageSize();
    const a = ratio.w / ratio.h;
    let h = Math.sqrt(rect.w * rect.h / a);
    let w = h * a;
    const shrink = Math.min(1, W / w, H / h);
    w *= shrink;
    h *= shrink;
    return { x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h };
}

function resizeRect(handle, start, dx, dy) {
    const { w: W, h: H } = stageSize();
    const west = handle.includes('w');
    const east = handle.includes('e');
    const north = handle.includes('n');
    const south = handle.includes('s');
    const right = start.x + start.w;
    const bottom = start.y + start.h;
    const left = west ? clamp(start.x + dx, 0, right - MIN_CROP) : start.x;
    const rightEdge = east ? clamp(right + dx, start.x + MIN_CROP, W) : right;
    const top = north ? clamp(start.y + dy, 0, bottom - MIN_CROP) : start.y;
    const bottomEdge = south ? clamp(bottom + dy, start.y + MIN_CROP, H) : bottom;
    const rect = { x: left, y: top, w: rightEdge - left, h: bottomEdge - top };
    if (!state.ratio) return rect;

    const a = state.ratio.w / state.ratio.h;
    if ((west || east) && (north || south)) {
        const anchorX = west ? right : start.x;
        const anchorY = north ? bottom : start.y;
        const limit = Math.min(west ? anchorX : W - anchorX, (north ? anchorY : H - anchorY) * a);
        const w = Math.min(Math.max(rect.w, rect.h * a), limit);
        const h = w / a;
        return { x: west ? anchorX - w : anchorX, y: north ? anchorY - h : anchorY, w, h };
    }
    if (west || east) {
        const centreY = start.y + start.h / 2;
        const w = Math.min(rect.w, 2 * Math.min(centreY, H - centreY) * a);
        const h = w / a;
        return { x: west ? right - w : start.x, y: centreY - h / 2, w, h };
    }
    const centreX = start.x + start.w / 2;
    const h = Math.min(rect.h, 2 * Math.min(centreX, W - centreX) / a);
    const w = h * a;
    return { x: centreX - w / 2, y: north ? bottom - h : start.y, w, h };
}

function setCrop(rect) {
    state.crop = fitRect(rect);
    syncCrop();
}

function editField(name, value) {
    const next = { ...state.crop, [name]: Math.round(value) };
    if (state.ratio && name === 'h') next.w = next.h * state.ratio.w / state.ratio.h;
    setCrop(next);
}

function rotate(step) {
    const { w: W, h: H } = stageSize();
    const { x, y, w, h } = state.crop;
    state.quarter = (state.quarter + step + 4) % 4;
    state.crop = step > 0 ? { x: H - y - h, y: x, w: h, h: w } : { x: y, y: W - x - w, w: h, h: w };
    if (state.ratio) state.ratio = { w: state.ratio.h, h: state.ratio.w };
    syncControls();
    layout();
    syncCrop();
}

// A visual flip also mirrors the straighten angle, and swaps axes when the image is turned sideways.
function flip(horizontal) {
    const { w: W, h: H } = stageSize();
    const { x, y, w, h } = state.crop;
    if (horizontal !== (state.quarter % 2 === 1)) state.flipH = !state.flipH;
    else state.flipV = !state.flipV;
    state.angle = -state.angle;
    straighten.value = state.angle;
    state.crop = horizontal ? { x: W - x - w, y, w, h } : { x, y: H - y - h, w, h };
    syncControls();
    requestDraw();
    syncCrop();
}

/* ---------- Drawing ---------- */

function drawStage(context, density) {
    const { w, h } = stageSize();
    const source = state.proxy && density <= state.proxyScale ? state.proxy : state.source;
    context.translate(w / 2, h / 2);
    context.rotate((state.quarter * 90 + state.angle) * Math.PI / 180);
    context.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);
    context.drawImage(source, -state.width / 2, -state.height / 2, state.width, state.height);
}

function drawView() {
    const { w } = stageSize();
    const context = view.getContext('2d');
    const density = view.width / w;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, view.width, view.height);
    context.setTransform(density, 0, 0, density, 0, 0);
    context.imageSmoothingEnabled = density < 3;
    context.imageSmoothingQuality = 'high';
    drawStage(context, density);
}

function requestDraw() {
    viewFrame ||= requestAnimationFrame(() => {
        viewFrame = 0;
        drawView();
    });
}

function layout() {
    if (editor.hidden || !state.source) return;
    const { w, h } = stageSize();
    const style = getComputedStyle(viewport);
    const inner = viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const maxHeight = Math.min(window.innerHeight * 0.7, 640) - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const scale = Math.min(inner / w, maxHeight / h, 8) * state.zoom;
    stage.style.width = `${w * scale}px`;
    stage.style.height = `${h * scale}px`;
    const density = Math.min(scale * Math.min(window.devicePixelRatio || 1, 2), MAX_VIEW_SIDE / Math.max(w, h));
    view.width = Math.max(1, Math.round(w * density));
    view.height = Math.max(1, Math.round(h * density));
    drawView();
    lastWidth = viewport.clientWidth;
}

function drawOutput(canvas, width, height) {
    const { x, y, w, h } = state.crop;
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (format.value === 'image/jpeg') {
        context.fillStyle = '#fff';
        context.fillRect(0, 0, width, height);
    }
    if (circle.checked) {
        context.beginPath();
        context.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
        context.clip();
    }
    const sx = width / w;
    const sy = height / h;
    context.setTransform(sx, 0, 0, sy, -x * sx, -y * sy);
    context.imageSmoothingQuality = 'high';
    drawStage(context, Math.max(sx, sy));
    return canvas;
}

function outputSize() {
    const { w, h } = state.crop;
    if (sizeMode.value === 'original') return { w, h, capped: false };
    const width = Math.max(1, Math.round(Number(outW.value)) || w);
    const height = keepRatio.checked ? Math.max(1, Math.round(width * h / w)) : Math.max(1, Math.round(Number(outH.value)) || h);
    const shrink = Math.min(1, MAX_SIDE / Math.max(width, height), Math.sqrt(MAX_OUT_PIXELS / (width * height)));
    return {
        w: Math.max(1, Math.floor(width * shrink)),
        h: Math.max(1, Math.floor(height * shrink)),
        capped: shrink < 1
    };
}

function updatePreview() {
    const { w, h } = outputSize();
    const fit = PREVIEW_SIDE / Math.max(w, h);
    drawOutput(preview, Math.max(1, Math.round(w * fit)), Math.max(1, Math.round(h * fit)));
}

async function runEstimate() {
    const run = ++estimateRun;
    const out = outputSize();
    const shrink = Math.min(1, Math.sqrt(ESTIMATE_PIXELS / (out.w * out.h)));
    const width = Math.max(1, Math.round(out.w * shrink));
    const height = Math.max(1, Math.round(out.h * shrink));
    try {
        const blob = await canvasToBlob(drawOutput(scratch, width, height), format.value, Number(quality.value));
        if (run !== estimateRun) return;
        const bytes = blob.size * (out.w * out.h) / (width * height);
        const limit = out.capped ? ` Limited to ${MAX_SIDE} px per side and 36 megapixels.` : '';
        estimate.textContent = `Output: ${out.w} × ${out.h} px, estimated ${formatBytes(bytes)}.${limit}`;
    } catch (error) {
        if (run === estimateRun) estimate.textContent = errorMessage(error);
    }
}

/* ---------- UI sync ---------- */

function syncControls() {
    const { ratio } = state;
    for (const chip of ratios.children) {
        const key = chip.dataset.ratio;
        const pressed = key === 'free' ? !ratio : Boolean(ratio) && key === `${ratio.w}:${ratio.h}`;
        chip.setAttribute('aria-pressed', String(pressed));
        chip.disabled = circle.checked;
    }
    swapRatio.disabled = !ratio || ratio.w === ratio.h;
    cropBox.classList.toggle('is-circle', circle.checked);
    $('straightenValue').textContent = `${state.angle}°`;
    $('zoomValue').textContent = `${Math.round(state.zoom * 100)}%`;
    $('qualityValue').textContent = `${Math.round(quality.value * 100)}%`;
    for (const option of format.options) {
        option.disabled = !supported.has(option.value) || (circle.checked && option.value === 'image/jpeg');
    }
    if (format.selectedOptions[0].disabled) format.value = 'image/png';
    qualityField.hidden = format.value === 'image/png';
}

function syncCrop() {
    const { w: W, h: H } = stageSize();
    const { x, y, w, h } = state.crop;
    Object.assign(cropBox.style, {
        left: `${x / W * 100}%`,
        top: `${y / H * 100}%`,
        width: `${w / W * 100}%`,
        height: `${h / H * 100}%`
    });
    fields.x.value = x;
    fields.y.value = y;
    fields.w.value = w;
    fields.h.value = h;
    cropInfo.textContent = `Crop area: ${w} × ${h} px at ${x}, ${y}. The image is ${W} × ${H} px.`;
    syncOutput();
}

function syncOutput() {
    if (sizeMode.value === 'custom') {
        const out = outputSize();
        outW.value = out.w;
        outH.value = out.h;
    }
    outputFrame ||= requestAnimationFrame(() => {
        outputFrame = 0;
        updatePreview();
    });
    estimate.textContent = 'Estimating file size…';
    clearTimeout(estimateTimer);
    estimateTimer = setTimeout(runEstimate, 250);
}

function setRatio(ratio) {
    state.ratio = ratio;
    if (ratio) state.crop = fitRect(fitToRatio(state.crop, ratio));
    syncControls();
    syncCrop();
}

/* ---------- Events ---------- */

function pointOnStage(event) {
    const box = stage.getBoundingClientRect();
    const { w, h } = stageSize();
    return { x: (event.clientX - box.left) * w / box.width, y: (event.clientY - box.top) * h / box.height };
}

cropBox.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    drag = { handle: event.target.dataset.handle || 'move', origin: pointOnStage(event), start: { ...state.crop } };
    cropBox.setPointerCapture(event.pointerId);
    cropBox.focus({ preventScroll: true });
    event.preventDefault();
});

cropBox.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const point = pointOnStage(event);
    const dx = point.x - drag.origin.x;
    const dy = point.y - drag.origin.y;
    setCrop(drag.handle === 'move'
        ? { ...drag.start, x: drag.start.x + dx, y: drag.start.y + dy }
        : resizeRect(drag.handle, drag.start, dx, dy));
});

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    cropBox.addEventListener(type, () => { drag = null; });
}

cropBox.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 10 : 1;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (!move || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    setCrop({ ...state.crop, x: state.crop.x + move[0], y: state.crop.y + move[1] });
});

for (const [name, input] of Object.entries(fields)) {
    input.addEventListener('change', () => {
        if (input.value === '' || Number.isNaN(Number(input.value))) syncCrop();
        else editField(name, Number(input.value));
    });
}

ratios.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-ratio]');
    if (!chip || chip.disabled) return;
    const [w, h] = chip.dataset.ratio.split(':').map(Number);
    setRatio(chip.dataset.ratio === 'free' ? null : { w, h });
});

swapRatio.addEventListener('click', () => setRatio({ w: state.ratio.h, h: state.ratio.w }));

circle.addEventListener('change', () => {
    keepRatio.checked = keepRatio.checked || circle.checked;
    keepRatio.disabled = circle.checked;
    if (circle.checked) {
        setRatio({ w: 1, h: 1 });
    } else {
        syncControls();
        syncOutput();
    }
});

$('fullImage').addEventListener('click', () => {
    const { w, h } = stageSize();
    setCrop({ x: 0, y: 0, w, h });
});

$('rotateLeft').addEventListener('click', () => rotate(-1));
$('rotateRight').addEventListener('click', () => rotate(1));
$('flipH').addEventListener('click', () => flip(true));
$('flipV').addEventListener('click', () => flip(false));

straighten.addEventListener('input', () => {
    state.angle = Number(straighten.value);
    syncControls();
    requestDraw();
    syncOutput();
});

zoom.addEventListener('input', () => {
    const centreX = (viewport.scrollLeft + viewport.clientWidth / 2) / viewport.scrollWidth;
    const centreY = (viewport.scrollTop + viewport.clientHeight / 2) / viewport.scrollHeight;
    state.zoom = Number(zoom.value);
    syncControls();
    layout();
    viewport.scrollLeft = centreX * viewport.scrollWidth - viewport.clientWidth / 2;
    viewport.scrollTop = centreY * viewport.scrollHeight - viewport.clientHeight / 2;
});

sizeMode.addEventListener('change', () => {
    customSize.hidden = sizeMode.value !== 'custom';
    outW.value = state.crop.w;
    outH.value = state.crop.h;
    syncOutput();
});

outW.addEventListener('change', syncOutput);
outH.addEventListener('change', syncOutput);
keepRatio.addEventListener('change', syncOutput);

format.addEventListener('change', () => {
    syncControls();
    syncOutput();
});

quality.addEventListener('input', () => {
    syncControls();
    syncOutput();
});

$('reset').addEventListener('click', resetAll);

download.addEventListener('click', async () => {
    const type = format.value;
    const out = outputSize();
    const canvas = drawOutput(document.createElement('canvas'), out.w, out.h);
    download.disabled = true;
    setStatus(status, 'Preparing your image…');
    try {
        const blob = await canvasToBlob(canvas, type, Number(quality.value));
        downloadBlob(blob, `${baseName(state.name)}-${circle.checked ? 'avatar' : 'cropped'}.${extensionFor(type)}`);
        setStatus(status, `Saved ${out.w} × ${out.h} px, ${formatBytes(blob.size)}.`, 'ok');
    } catch (error) {
        setStatus(status, errorMessage(error), 'error');
    } finally {
        canvas.width = canvas.height = 0;
        download.disabled = false;
    }
});

new ResizeObserver(() => {
    if (viewport.clientWidth !== lastWidth) layout();
}).observe(viewport);

setupDropzone($('drop'), {
    onFiles: files => load(files[0]),
    onReject: () => setStatus(status, 'That file is not an image. Choose a JPG, PNG, WebP, AVIF, GIF, BMP or SVG.', 'error'),
    paste: true
});
