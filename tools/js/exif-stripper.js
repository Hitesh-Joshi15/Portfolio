import {
    initPage, setupDropzone, decodeImage, imageSize, canvasToBlob, supportsEncoding, extensionFor,
    baseName, formatBytes, savingText, downloadBlob, zipFiles, setStatus, errorMessage
} from './common.js';
import { inspect, strip, leftovers, orientationLabel } from './exif-stripper-core.js';

initPage();

const $ = id => document.getElementById(id);
const keepIcc = $('keepIcc');
const orientationMode = $('orientation');
const bakeWarning = $('bakeWarning');
const downloadAll = $('downloadAll');
const clear = $('clear');
const status = $('status');
const list = $('list');

const MAX_FILE_BYTES = 300 * 1024 * 1024;
const BAKE_QUALITY = 0.92;
let items = [];
let skipped = 0;
let busy = false;

/* ---------- Processing ---------- */

async function probe(blob) {
    const url = URL.createObjectURL(blob);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        return `${image.naturalWidth}×${image.naturalHeight}`;
    } finally {
        URL.revokeObjectURL(url);
    }
}

async function rotatePixels(file, type) {
    if (!(await supportsEncoding(type))) {
        throw new Error('This browser cannot re-encode that format. Choose "Keep only the rotation flag" instead.');
    }
    const image = await decodeImage(file);
    try {
        const { width, height } = imageSize(image);
        const canvas = Object.assign(document.createElement('canvas'), { width, height });
        canvas.getContext('2d').drawImage(image, 0, 0);
        return await canvasToBlob(canvas, type, BAKE_QUALITY);
    } finally {
        image.close?.();
    }
}

async function processItem(item) {
    if (item.file.size > MAX_FILE_BYTES) throw new Error('This file is larger than 300 MB.');
    const bytes = new Uint8Array(await item.file.arrayBuffer());
    const report = inspect(bytes);
    item.report = report;
    try {
        item.dimensions ??= await probe(item.file);
    } catch {
        throw new Error('Your browser could not open this image.');
    }

    const rotation = report.exif?.orientation > 1 ? report.exif.orientation : 0;
    const baked = Boolean(rotation) && orientationMode.value === 'bake';
    const type = `image/${report.format}`;
    const blob = baked
        ? await rotatePixels(item.file, type)
        : new Blob([strip(bytes, { keepIcc: keepIcc.checked, orientation: rotation })], { type });

    const after = inspect(new Uint8Array(await blob.arrayBuffer()));
    const left = leftovers(after);
    if (left.length) throw new Error(`Metadata was still found (${left.join(', ')}), so the result was discarded.`);
    if (!baked && rotation && after.exif?.orientation !== rotation) {
        throw new Error('The rotation flag was lost, so the result was discarded.');
    }
    if ((await probe(blob)) !== item.dimensions) throw new Error('The cleaned image did not match the original, so it was discarded.');

    return { blob, baked, rotation, name: `${baseName(item.file.name)}-clean.${extensionFor(type)}` };
}

const isPending = item => !item.result && !item.error;

// Files are handled one at a time to keep memory low; files dropped during a run are picked up too.
async function processPending() {
    if (busy) return;
    busy = true;
    render();
    let index = 0;
    for (let item = items.find(isPending); item; item = items.find(isPending)) {
        index++;
        setStatus(status, `Cleaning ${index} of ${index + items.filter(isPending).length - 1}…`);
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
    summarise();
}

function summarise() {
    const done = items.filter(item => item.result);
    const failed = items.length - done.length;
    const parts = [];
    if (done.length) {
        const before = done.reduce((sum, item) => sum + item.file.size, 0);
        const after = done.reduce((sum, item) => sum + item.result.blob.size, 0);
        const located = done.filter(item => item.report.exif?.gps).length;
        parts.push(`Cleaned ${done.length} photo${done.length === 1 ? '' : 's'}: ${formatBytes(before)} → ${formatBytes(after)}.`);
        if (located) parts.push(`Removed the GPS location from ${located}.`);
        if (failed) parts.push(`${failed} file${failed === 1 ? '' : 's'} could not be cleaned.`);
    } else if (items.length) {
        parts.push('None of the files could be cleaned.');
    }
    if (skipped) parts.push(`Skipped ${skipped} unsupported file${skipped === 1 ? '' : 's'}. Use JPEG, PNG or WebP.`);
    setStatus(status, parts.join(' '), failed || skipped ? 'error' : 'ok');
}

function reprocess() {
    updateControls();
    if (!items.length) return;
    for (const item of items) {
        item.result = null;
        item.error = null;
    }
    processPending();
}

function updateControls() {
    bakeWarning.hidden = orientationMode.value !== 'bake';
}

/* ---------- Rendering ---------- */

function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content) node.textContent = content;
    return node;
}

function icon(name) {
    const node = el('i', `fas ${name}`);
    node.setAttribute('aria-hidden', 'true');
    return node;
}

function button(className, label, iconName, onClick) {
    const node = el('button', `t-btn small ${className}`);
    node.type = 'button';
    node.append(icon(iconName));
    if (label) node.append(` ${label}`);
    node.addEventListener('click', onClick);
    return node;
}

const clip = value => (value.length > 200 ? `${value.slice(0, 200)}…` : value);

function formatGps({ latitude, longitude, altitude }) {
    const axis = (value, positive, negative) => `${Math.abs(value).toFixed(5)}° ${value >= 0 ? positive : negative}`;
    const height = altitude === null ? '' : `, altitude ${Math.round(altitude)} m`;
    return `${axis(latitude, 'N', 'S')}, ${axis(longitude, 'E', 'W')}${height}`;
}

function describe(report) {
    const { exif } = report;
    const rows = [];
    if (exif?.unreadable) rows.push(['EXIF', 'Present but could not be read']);
    for (const [label, value] of exif?.fields ?? []) rows.push([label, value]);
    if (exif?.orientation) rows.push(['Orientation', `${orientationLabel(exif.orientation)} (${exif.orientation})`]);
    if (exif?.gps) rows.push(['GPS position', formatGps(exif.gps), true]);
    if (exif?.thumbnail) rows.push(['Embedded thumbnail', 'A second, smaller copy of the photo']);
    if (exif?.makerNote) rows.push(['Maker note', 'Manufacturer-specific data']);
    if (report.xmp) rows.push(['XMP', 'Editing history, keywords or ratings can be stored here']);
    if (report.iptc) rows.push(['IPTC', 'Caption, credit or keyword data']);
    for (const comment of report.comments.filter(Boolean)) rows.push(['Comment', clip(comment)]);
    for (const { key, value } of report.texts) rows.push([key || 'Text', clip(value)]);
    if (report.modified) rows.push(['Last modified (PNG)', report.modified]);
    for (const label of report.other) rows.push([label, 'Other embedded data']);
    if (report.trailing) rows.push(['Extra data', `${formatBytes(report.trailing)} after the end of the image`]);
    if (report.icc) rows.push(['Colour profile', 'Embedded ICC profile']);
    return rows;
}

function chipsFor(report) {
    const { exif } = report;
    const chips = [];
    if (exif && (exif.fields.length || exif.unreadable)) chips.push(['EXIF']);
    if (exif?.gps) chips.push(['GPS location', true]);
    if (exif?.thumbnail) chips.push(['Thumbnail']);
    if (report.xmp) chips.push(['XMP']);
    if (report.iptc) chips.push(['IPTC']);
    if (report.comments.some(Boolean)) chips.push(['Comment']);
    if (report.texts.length) chips.push(['Text chunks']);
    if (report.modified) chips.push(['Edit time']);
    if (report.other.length || report.trailing) chips.push(['Other data']);
    return chips;
}

function verification(item) {
    const { baked, rotation } = item.result;
    const parts = ['Checked: the cleaned photo opens correctly and has no metadata left'];
    if (baked) parts.push('the rotation was applied to the pixels, so the photo was re-encoded and the original colour profile is not kept');
    else if (rotation) parts.push('only the rotation flag remains');
    if (!baked && item.report.icc) parts.push(keepIcc.checked ? 'the colour profile was kept' : 'the colour profile was removed');
    return `${parts.join('; ')}.`;
}

function renderDetails(item, rows) {
    const details = el('details');
    details.open = item.open ?? items.length === 1;
    details.addEventListener('toggle', () => { item.open = details.open; });
    details.append(el('summary', '', `Metadata found (${rows.length})`));
    const grid = el('dl', 'ex-grid');
    for (const [label, value, risk] of rows) {
        grid.append(el('dt', '', label), el('dd', risk ? 'risk' : '', value));
    }
    details.append(grid);
    return details;
}

function renderItem(item, index) {
    const li = el('li', 'ex-file');
    const { report, result } = item;

    const thumb = el('img', 'ex-thumb');
    thumb.alt = '';
    thumb.src = item.thumb;
    thumb.addEventListener('error', () => { thumb.hidden = true; });

    const title = el('div', 'ex-title');
    const name = el('div', 't-item-name', result?.name || item.file.name);
    name.title = name.textContent;
    const meta = el('div', 't-item-meta');
    if (item.error) {
        meta.append(el('span', 't-bad', item.error));
    } else if (result) {
        const saving = savingText(item.file.size, result.blob.size);
        meta.append(`${formatBytes(item.file.size)} → ${formatBytes(result.blob.size)} · `, el('span', saving.good ? 't-good' : 't-bad', saving.text), ` · ${item.dimensions}`);
    } else {
        meta.textContent = `${formatBytes(item.file.size)} · ${item.working ? 'cleaning…' : 'waiting'}`;
    }
    title.append(name, meta);

    const actions = el('div', 'ex-actions');
    if (result) actions.append(button('primary', 'Download', 'fa-download', () => downloadBlob(result.blob, result.name)));
    const remove = button('danger', '', 'fa-xmark', () => {
        URL.revokeObjectURL(item.thumb);
        items.splice(index, 1);
        render();
        summarise();
    });
    remove.setAttribute('aria-label', `Remove ${item.file.name}`);
    remove.disabled = busy;
    actions.append(remove);

    const head = el('div', 'ex-head');
    head.append(thumb, title, actions);
    li.append(head);

    if (report) {
        const rows = describe(report);
        const chips = chipsFor(report);
        if (chips.length) {
            const row = el('div', 'ex-chips');
            row.setAttribute('aria-label', 'Metadata found');
            for (const [label, warn] of chips) row.append(el('span', warn ? 'ex-chip warn' : 'ex-chip', label));
            li.append(row);
        } else if (!item.error) {
            li.append(el('p', 't-hint', 'No personal metadata was found in this file.'));
        }
        if (report.exif?.gps) {
            const note = el('p', 't-note ex-warn');
            note.append(icon('fa-triangle-exclamation'), ' ', el('strong', '', 'This photo records where it was taken: '), formatGps(report.exif.gps), '. Anyone who gets the original can find that place. Nothing was looked up or sent anywhere.');
            if (result) note.append(' The cleaned copy has no location.');
            li.append(note);
        }
        if (result) {
            const check = el('p', 't-good');
            check.append(icon('fa-circle-check'), ` ${verification(item)}`);
            li.append(check);
        }
        if (rows.length) li.append(renderDetails(item, rows));
    }
    return li;
}

function render() {
    list.replaceChildren(...items.map(renderItem));
    keepIcc.disabled = busy;
    orientationMode.disabled = busy;
    downloadAll.hidden = items.filter(item => item.result).length < 2;
    downloadAll.disabled = busy;
    clear.hidden = !items.length;
    clear.disabled = busy;
}

/* ---------- Events ---------- */

setupDropzone($('drop'), {
    paste: true,
    onFiles(files) {
        for (const file of files) items.push({ file, thumb: URL.createObjectURL(file), report: null, result: null, error: null });
        if (busy) render();
        else processPending();
    },
    onReject(files) {
        skipped += files.length;
        if (!busy) summarise();
    }
});

keepIcc.addEventListener('change', reprocess);
orientationMode.addEventListener('change', reprocess);

downloadAll.addEventListener('click', async () => {
    downloadAll.disabled = true;
    try {
        const used = new Map();
        const files = await Promise.all(items.filter(item => item.result).map(async ({ result }) => {
            const seen = used.get(result.name) ?? 0;
            used.set(result.name, seen + 1);
            return {
                name: seen ? result.name.replace(/(\.[^.]+)$/, ` (${seen})$1`) : result.name,
                data: new Uint8Array(await result.blob.arrayBuffer())
            };
        }));
        downloadBlob(await zipFiles(files), 'clean-photos.zip');
    } catch (error) {
        setStatus(status, errorMessage(error), 'error');
    } finally {
        downloadAll.disabled = false;
    }
});

clear.addEventListener('click', () => {
    for (const item of items) URL.revokeObjectURL(item.thumb);
    items = [];
    skipped = 0;
    setStatus(status, '');
    render();
});

updateControls();
render();
