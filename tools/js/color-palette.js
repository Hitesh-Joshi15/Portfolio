import {
    initPage, setupDropzone, decodeImage, imageSize, canvasToBlob, baseName, formatBytes,
    copyText, downloadBlob, setStatus, errorMessage
} from './common.js';

initPage();

const $ = id => document.getElementById(id);
const status = $('status');
const stage = $('stage');
const canvas = $('canvas');
const marker = $('marker');
const count = $('count');
const exportFormat = $('exportFormat');
const exportText = $('exportText');

const SAMPLE_SIDE = 160;
const DISPLAY_SIDE = 1200;
const MAX_PICKED = 12;

const probe = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
probe.imageSmoothingEnabled = false;

let image = null;
let fileName = 'image';
let pixels = new Uint32Array(0);
let extracted = [];
let picked = [];
let cursor = [0.5, 0.5];

/* ---------- Colour maths ---------- */

const toHex = ([r, g, b]) => `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`;
const fromHex = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

function toHsl([r, g, b]) {
    const [R, G, B] = [r, g, b].map(v => v / 255);
    const max = Math.max(R, G, B);
    const min = Math.min(R, G, B);
    const delta = max - min;
    const lightness = (max + min) / 2;
    const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
    let hue = 0;
    if (delta) {
        if (max === R) hue = ((G - B) / delta + 6) % 6;
        else if (max === G) hue = (B - R) / delta + 2;
        else hue = (R - G) / delta + 4;
    }
    return [Math.round(hue * 60) % 360, Math.round(saturation * 100), Math.round(lightness * 100)];
}

function luminance(rgb) {
    const [r, g, b] = rgb.map(v => v / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
}

/* ---------- Median-cut quantiser ---------- */

function makeBox(values) {
    const low = [255, 255, 255];
    const high = [0, 0, 0];
    for (const value of values) {
        for (let c = 0; c < 3; c++) {
            const channel = (value >> (16 - c * 8)) & 255;
            if (channel < low[c]) low[c] = channel;
            if (channel > high[c]) high[c] = channel;
        }
    }
    const spreads = high.map((channel, c) => channel - low[c]);
    const spread = Math.max(...spreads);
    return { values, spread, shift: 16 - spreads.indexOf(spread) * 8 };
}

// Repeatedly splits the box with the most pixels and widest colour range at its median.
function medianCut(values, wanted) {
    const boxes = [makeBox(values)];
    while (boxes.length < wanted) {
        let target = null;
        for (const box of boxes) {
            if (box.spread > 0 && (!target || box.values.length * box.spread > target.values.length * target.spread)) target = box;
        }
        if (!target) break;
        const { shift } = target;
        const sorted = Uint32Array.from(target.values).sort((a, b) => ((a >> shift) & 255) - ((b >> shift) & 255));
        const keyAt = index => (sorted[index] >> shift) & 255;
        const middle = sorted.length >> 1;
        // Cut on a value boundary so identical pixels never end up in two boxes.
        let start = middle;
        let end = middle;
        while (start > 0 && keyAt(start - 1) === keyAt(middle)) start--;
        while (end < sorted.length && keyAt(end) === keyAt(middle)) end++;
        const cut = start === 0 ? end : end === sorted.length ? start : (middle - start <= end - middle ? start : end);
        boxes.splice(boxes.indexOf(target), 1, makeBox(sorted.subarray(0, cut)), makeBox(sorted.subarray(cut)));
    }
    return boxes.map(({ values: list }) => {
        const sum = [0, 0, 0];
        for (const value of list) for (let c = 0; c < 3; c++) sum[c] += (value >> (16 - c * 8)) & 255;
        return { rgb: sum.map(total => Math.round(total / list.length)), share: list.length / values.length };
    }).sort((a, b) => b.share - a.share);
}

function samplePixels(bitmap) {
    const { width, height } = imageSize(bitmap);
    const scale = Math.min(1, SAMPLE_SIDE / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const small = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const context = small.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, w, h);
    const { data } = context.getImageData(0, 0, w, h);
    const values = new Uint32Array(w * h);
    let used = 0;
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] >= 128) values[used++] = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    }
    return values.slice(0, used);
}

/* ---------- Rendering ---------- */

const named = () => {
    let extractedIndex = 0;
    let pickedIndex = 0;
    return [...extracted, ...picked].map(colour => Object.assign(colour, {
        hex: toHex(colour.rgb),
        name: colour.pickedAt ? `picked-${++pickedIndex}` : `palette-${++extractedIndex}`
    }));
};

async function copy(text, button) {
    await copyText(text, button);
    setStatus(status, `Copied ${text}`, 'ok');
}

function textButton(className, text, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = text;
    if (label) button.setAttribute('aria-label', label);
    return button;
}

function badge(label, pass) {
    const span = document.createElement('span');
    span.className = `cp-badge ${pass ? 'pass' : 'fail'}`;
    span.textContent = `${label} ${pass ? 'pass' : 'fail'}`;
    return span;
}

function contrastRow(label, ratio) {
    const row = document.createElement('div');
    row.className = 'cp-contrast';
    const name = document.createElement('span');
    name.textContent = label;
    const value = document.createElement('strong');
    value.textContent = `${(Math.floor(ratio * 100) / 100).toFixed(2)}:1`;
    row.append(name, value, badge('AA', ratio >= 4.5), badge('AAA', ratio >= 7));
    return row;
}

function swatch(colour) {
    const { rgb, hex } = colour;
    const li = document.createElement('li');
    li.className = 'cp-swatch';

    const block = textButton('cp-block', '', `Copy ${hex}`);
    block.style.background = hex;
    for (const ink of ['#ffffff', '#000000']) {
        const sample = document.createElement('span');
        sample.textContent = 'Aa';
        sample.style.color = ink;
        block.append(sample);
    }
    block.addEventListener('click', () => copy(hex));
    li.append(block);

    for (const text of [hex.toUpperCase(), `rgb(${rgb.join(', ')})`, `hsl(${toHsl(rgb).map((v, i) => (i ? `${v}%` : v)).join(', ')})`]) {
        const button = textButton('cp-value', text, `Copy ${text}`);
        button.addEventListener('click', () => copy(text, button));
        li.append(button);
    }

    li.append(contrastRow('White text', contrast(rgb, [255, 255, 255])), contrastRow('Black text', contrast(rgb, [0, 0, 0])));

    const meta = document.createElement('div');
    meta.className = 'cp-meta';
    const note = document.createElement('span');
    if (colour.pickedAt) {
        note.textContent = colour.pickedAt;
        const remove = textButton('t-btn small danger', '', `Remove ${hex} from the palette`);
        remove.innerHTML = '<i class="fas fa-xmark" aria-hidden="true"></i>';
        remove.addEventListener('click', () => {
            picked = picked.filter(item => item !== colour);
            render();
        });
        meta.append(note, remove);
    } else {
        note.textContent = `${colour.share < 0.01 ? '<1' : Math.round(colour.share * 100)}% of the image`;
        meta.append(note);
    }
    li.append(meta);
    return li;
}

function exportCode(list) {
    switch (exportFormat.value) {
        case 'json':
            return JSON.stringify(list.map(({ name, hex, rgb, share }) => ({
                name, hex, rgb, hsl: toHsl(rgb), share: share === undefined ? undefined : Number(share.toFixed(3))
            })), null, 2);
        case 'tailwind':
            return `// tailwind.config.js\nmodule.exports = {\n    theme: {\n        extend: {\n            colors: {\n${
                list.map(({ name, hex }) => `                '${name}': '${hex}'`).join(',\n')
            }\n            }\n        }\n    }\n};`;
        default:
            return `:root {\n${list.map(({ name, hex }) => `    --${name}: ${hex};`).join('\n')}\n}`;
    }
}

function render() {
    const list = named();
    $('swatches').replaceChildren(...list.map(swatch));
    exportText.value = exportCode(list);
    $('stageCard').hidden = $('paletteCard').hidden = $('exportCard').hidden = !image;
}

function drawStage() {
    const { width, height } = imageSize(image);
    const scale = Math.min(1, DISPLAY_SIDE / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    canvas.setAttribute('aria-label', `Preview of ${fileName}`);
    marker.hidden = true;
}

function extract() {
    $('countValue').textContent = count.value;
    extracted = medianCut(pixels, Number(count.value));
    return extracted.length;
}

/* ---------- Picking ---------- */

function addPicked(rgb, where) {
    picked = [...picked, { rgb, pickedAt: where }].slice(-MAX_PICKED);
    render();
    setStatus(status, `Picked ${toHex(rgb).toUpperCase()} (${where.toLowerCase()}) and added it to the palette.`, 'ok');
}

function placeMarker(fx, fy) {
    cursor = [Math.max(0, Math.min(1, fx)), Math.max(0, Math.min(1, fy))];
    marker.style.left = `${cursor[0] * 100}%`;
    marker.style.top = `${cursor[1] * 100}%`;
    marker.hidden = false;
}

function pickAt(fx, fy) {
    placeMarker(fx, fy);
    const { width, height } = imageSize(image);
    const [px, py] = cursor;
    const x = Math.min(width - 1, Math.floor(px * width));
    const y = Math.min(height - 1, Math.floor(py * height));
    probe.clearRect(0, 0, 1, 1);
    probe.drawImage(image, x, y, 1, 1, 0, 0, 1, 1);
    const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
    if (a === 0) setStatus(status, 'That pixel is transparent, so there is no colour to pick.', 'error');
    else addPicked([r, g, b], `Pixel ${x}, ${y}`);
}

stage.addEventListener('click', (event) => {
    const box = canvas.getBoundingClientRect();
    pickAt((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
});

stage.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 0.1 : 0.01;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (move) {
        event.preventDefault();
        placeMarker(cursor[0] + move[0], cursor[1] + move[1]);
    } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        pickAt(...cursor);
    }
});

if ('EyeDropper' in window) {
    const button = $('eyedropper');
    button.hidden = false;
    button.addEventListener('click', async () => {
        try {
            const { sRGBHex } = await new EyeDropper().open();
            addPicked(fromHex(sRGBHex), 'Picked from screen');
        } catch (error) {
            if (error?.name !== 'AbortError') setStatus(status, `The eyedropper failed: ${errorMessage(error)}`, 'error');
        }
    });
}

/* ---------- Loading ---------- */

async function load(file) {
    setStatus(status, 'Reading image…');
    try {
        const bitmap = await decodeImage(file);
        const { width, height } = imageSize(bitmap);
        if (!width || !height) throw new Error('The image has no size.');
        const values = samplePixels(bitmap);
        if (!values.length) throw new Error('The image is fully transparent, so there are no colours to extract.');
        image?.close?.();
        image = bitmap;
        pixels = values;
        fileName = file.name || 'pasted-image';
        picked = [];
        drawStage();
        extract();
        render();
        $('fileInfo').textContent = `${fileName} · ${formatBytes(file.size)}`;
        $('imageInfo').textContent = `${width}×${height} px. Colours are measured on a ${SAMPLE_SIDE}px copy, so they are fast to find; picked pixels use the original.`;
        setStatus(status, `Found ${extracted.length} colour${extracted.length === 1 ? '' : 's'}.`, 'ok');
    } catch (error) {
        setStatus(status, errorMessage(error), 'error');
    }
}

setupDropzone($('drop'), {
    paste: true,
    onFiles: ([file]) => load(file),
    onReject: () => setStatus(status, 'Please choose an image file.', 'error')
});

count.addEventListener('input', () => {
    const found = extract();
    render();
    setStatus(status, found < Number(count.value)
        ? `Only ${found} distinct colour${found === 1 ? '' : 's'} found in this image.`
        : `Showing ${found} colours.`);
});

exportFormat.addEventListener('change', render);
$('copyExport').addEventListener('click', event => copy(exportText.value, event.currentTarget));

const FORMATS = { css: 'css', json: 'json', tailwind: 'js' };
$('downloadExport').addEventListener('click', () => {
    const type = exportFormat.value === 'json' ? 'application/json' : 'text/plain';
    downloadBlob(new Blob([exportText.value], { type }), `${baseName(fileName)}-palette.${FORMATS[exportFormat.value]}`);
});

$('downloadStrip').addEventListener('click', async () => {
    const list = named();
    const cell = 160;
    const label = 44;
    const strip = Object.assign(document.createElement('canvas'), { width: cell * list.length, height: cell + label });
    const context = strip.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, strip.width, strip.height);
    context.font = '600 20px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    list.forEach(({ hex }, index) => {
        context.fillStyle = hex;
        context.fillRect(index * cell, 0, cell, cell);
        context.fillStyle = '#111111';
        context.fillText(hex.toUpperCase(), index * cell + cell / 2, cell + label / 2);
    });
    try {
        downloadBlob(await canvasToBlob(strip, 'image/png'), `${baseName(fileName)}-palette.png`);
    } catch (error) {
        setStatus(status, errorMessage(error), 'error');
    }
});
