import {
    initPage, setupDropzone, decodeImage, imageSize, canvasToBlob, supportsEncoding,
    extensionFor, baseName, formatBytes, savingText, downloadBlob, zipFiles, setStatus, errorMessage
} from './common.js';

initPage();

const $ = id => document.getElementById(id);
const format = $('format');
const quality = $('quality');
const maxSide = $('maxSide');
const bgColor = $('bgColor');
const run = $('run');
const downloadAll = $('downloadAll');
const clear = $('clear');
const status = $('status');
const list = $('list');

const ENCODABLE = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
let items = [];
let busy = false;

async function init() {
    for (const option of format.options) {
        if (option.value === 'auto') continue;
        if (!(await supportsEncoding(option.value))) {
            option.disabled = true;
            option.textContent += ' (not supported by this browser)';
            if (option.selected) format.value = 'image/jpeg';
        }
    }
    updateControls();
}

function targetType(file) {
    if (format.value !== 'auto') return format.value;
    return ENCODABLE.includes(file.type) && !format.querySelector(`option[value="${file.type}"]`)?.disabled
        ? file.type : 'image/png';
}

function updateControls() {
    const type = format.value;
    $('qualityField').hidden = type === 'image/png';
    $('bgField').hidden = type !== 'image/jpeg';
    $('qualityValue').textContent = quality.value;
    const hints = {
        auto: 'Keeps each file\'s format. GIF, BMP and SVG are saved as PNG.',
        'image/jpeg': 'Best for photos. Transparent areas are filled with the color you pick.',
        'image/webp': 'Usually 25–35% smaller than JPG at the same quality. Keeps transparency.',
        'image/png': 'Lossless, so photos stay large. Best for screenshots, logos and graphics.',
        'image/avif': 'Smallest files, but slower to encode and not supported by older software.'
    };
    $('formatHint').textContent = `${hints[type] || ''} Animated GIFs are converted to a still image.`;
}

function markStale() {
    updateControls();
    if (items.some(item => item.result || item.error)) {
        setStatus(status, 'Settings changed. Click "Compress / convert" to apply them.');
    }
}

async function processItem(item) {
    const image = await decodeImage(item.file);
    try {
        const { width, height } = imageSize(image);
        if (!width || !height) throw new Error('Image has no size.');
        const limit = Number(maxSide.value);
        const scale = limit > 0 && Math.max(width, height) > limit ? limit / Math.max(width, height) : 1;
        const outWidth = Math.max(1, Math.round(width * scale));
        const outHeight = Math.max(1, Math.round(height * scale));

        const type = targetType(item.file);
        const canvas = document.createElement('canvas');
        canvas.width = outWidth;
        canvas.height = outHeight;
        const context = canvas.getContext('2d');
        if (type === 'image/jpeg') {
            context.fillStyle = bgColor.value;
            context.fillRect(0, 0, outWidth, outHeight);
        }
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, outWidth, outHeight);
        const blob = await canvasToBlob(canvas, type, Number(quality.value) / 100);

        const sameType = type === item.file.type;
        const keptOriginal = sameType && scale === 1 && blob.size >= item.file.size;
        const suffix = sameType ? '-min' : '';
        return {
            blob: keptOriginal ? item.file : blob,
            name: keptOriginal ? item.file.name : `${baseName(item.file.name)}${suffix}.${extensionFor(type)}`,
            width: outWidth,
            height: outHeight,
            keptOriginal
        };
    } finally {
        image.close?.();
    }
}

function render() {
    list.replaceChildren(...items.map((item, index) => {
        const li = document.createElement('li');
        li.className = 't-item';

        const thumb = document.createElement('img');
        thumb.alt = '';
        thumb.src = item.thumb;
        thumb.loading = 'lazy';

        const main = document.createElement('div');
        main.className = 't-item-main';
        const name = document.createElement('div');
        name.className = 't-item-name';
        name.textContent = item.result?.name || item.file.name;
        name.title = name.textContent;
        const meta = document.createElement('div');
        meta.className = 't-item-meta';
        if (item.error) {
            meta.innerHTML = '<span class="t-bad"></span>';
            meta.firstChild.textContent = item.error;
        } else if (item.result) {
            const before = item.file.size;
            const after = item.result.blob.size;
            const saving = savingText(before, after);
            meta.append(`${formatBytes(before)} → ${formatBytes(after)} · `);
            const badge = document.createElement('span');
            badge.className = saving.good ? 't-good' : 't-bad';
            badge.textContent = item.result.keptOriginal ? 'already optimized, original kept' : saving.text;
            meta.append(badge, ` · ${item.result.width}×${item.result.height}`);
        } else {
            meta.textContent = `${formatBytes(item.file.size)} · ${item.working ? 'processing…' : 'waiting'}`;
        }
        main.append(name, meta);

        const actions = document.createElement('div');
        actions.className = 't-item-actions';
        if (item.result) {
            const save = document.createElement('button');
            save.type = 'button';
            save.className = 't-btn small primary';
            save.innerHTML = '<i class="fas fa-download" aria-hidden="true"></i> Download';
            save.addEventListener('click', () => downloadBlob(item.result.blob, item.result.name));
            actions.append(save);
        }
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 't-btn small danger';
        remove.setAttribute('aria-label', `Remove ${item.file.name}`);
        remove.innerHTML = '<i class="fas fa-xmark" aria-hidden="true"></i>';
        remove.disabled = busy;
        remove.addEventListener('click', () => {
            URL.revokeObjectURL(item.thumb);
            items.splice(index, 1);
            render();
        });
        actions.append(remove);

        li.append(thumb, main, actions);
        return li;
    }));
    const done = items.filter(item => item.result);
    run.disabled = busy || !items.length;
    downloadAll.hidden = done.length < 2;
    downloadAll.disabled = busy;
    clear.hidden = !items.length;
    clear.disabled = busy;
}

const isPending = item => !item.result && !item.error;

async function processAll() {
    if (busy) return;
    for (const item of items) {
        item.result = null;
        item.error = null;
    }
    await processPending();
}

// Processes queued files one at a time (keeps memory low for big photos).
// Files dropped while a batch runs are picked up before finishing.
async function processPending() {
    if (busy) return;
    busy = true;
    render();
    let index = 0;
    for (let item = items.find(isPending); item; item = items.find(isPending)) {
        index++;
        setStatus(status, `Processing ${index} of ${index + items.filter(isPending).length - 1}…`);
        item.working = true;
        render();
        try {
            item.result = await processItem(item);
        } catch (error) {
            item.error = errorMessage(error);
        }
        item.working = false;
    }
    busy = false;
    render();
    const done = items.filter(item => item.result);
    const totalBefore = done.reduce((sum, item) => sum + item.file.size, 0);
    const totalAfter = done.reduce((sum, item) => sum + item.result.blob.size, 0);
    const failed = items.filter(item => item.error).length;
    if (!items.length) {
        setStatus(status, '');
    } else if (totalBefore) {
        const saving = savingText(totalBefore, totalAfter);
        setStatus(status, `Done: ${formatBytes(totalBefore)} → ${formatBytes(totalAfter)} (${saving.text})${failed ? `. ${failed} file(s) failed.` : '.'}`, failed ? 'error' : 'ok');
    } else {
        setStatus(status, 'None of the files could be processed.', 'error');
    }
}

setupDropzone($('drop'), {
    paste: true,
    onFiles(files) {
        for (const file of files) items.push({ file, thumb: URL.createObjectURL(file), result: null, error: null });
        if (busy) render();
        else processPending();
    },
    onReject(files) {
        setStatus(status, `Skipped ${files.length} file(s) that aren't images.`, 'error');
    }
});

format.addEventListener('change', markStale);
quality.addEventListener('input', () => { $('qualityValue').textContent = quality.value; });
quality.addEventListener('change', markStale);
maxSide.addEventListener('change', markStale);
bgColor.addEventListener('change', markStale);
run.addEventListener('click', processAll);

downloadAll.addEventListener('click', async () => {
    downloadAll.disabled = true;
    try {
        const files = await Promise.all(items.filter(item => item.result).map(async item => ({
            name: item.result.name,
            data: new Uint8Array(await item.result.blob.arrayBuffer())
        })));
        downloadBlob(await zipFiles(files), 'images.zip');
    } catch (error) {
        setStatus(status, errorMessage(error), 'error');
    } finally {
        downloadAll.disabled = false;
    }
});

clear.addEventListener('click', () => {
    for (const item of items) URL.revokeObjectURL(item.thumb);
    items = [];
    setStatus(status, '');
    render();
});

init();
render();
