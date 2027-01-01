import {
    initPage, loadLib, loadPdfJs, setupDropzone, setupTabs, renderOrderedList, canvasToBlob,
    baseName, formatBytes, savingText, downloadBlob, zipFiles, setStatus, setProgress, errorMessage
} from './common.js';

initPage();

const $ = id => document.getElementById(id);
setupTabs(document.querySelector('.t-tabs'));

function friendlyPdfError(error) {
    const message = errorMessage(error);
    if (/encrypt|password/i.test(message)) return 'This PDF is password-protected. Remove the password first, then try again.';
    if (/invalid pdf|failed to parse|no pdf header|expected/i.test(message)) return 'This file doesn\'t look like a valid PDF.';
    return message;
}

async function loadPdf(bytes) {
    const { PDFDocument } = await loadLib('pdfLib');
    return PDFDocument.load(bytes);
}

const pdfBlob = bytes => new Blob([bytes], { type: 'application/pdf' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/* ---------- Merge ---------- */

const mergeItems = [];
const mergeList = $('mergeList');
const mergeRun = $('mergeRun');
const mergeClear = $('mergeClear');
const mergeStatus = $('mergeStatus');

function renderMerge() {
    renderOrderedList(mergeList, mergeItems, item => ({
        name: item.file.name,
        meta: item.pages == null ? `${formatBytes(item.file.size)} · reading…` : `${plural(item.pages, 'page')} · ${formatBytes(item.file.size)}`,
        error: item.error
    }), renderMerge);
    const ready = mergeItems.filter(item => item.pages && !item.error);
    mergeRun.disabled = ready.length < 2 || mergeItems.some(item => item.pages == null && !item.error);
    mergeClear.hidden = !mergeItems.length;
    if (mergeItems.length === 1) setStatus(mergeStatus, 'Add at least one more PDF to merge.');
}

setupDropzone($('mergeDrop'), {
    async onFiles(files) {
        setStatus(mergeStatus, '');
        const added = files.map(file => ({ file, pages: null, error: null, bytes: null }));
        mergeItems.push(...added);
        renderMerge();
        await Promise.all(added.map(async (item) => {
            try {
                item.bytes = new Uint8Array(await item.file.arrayBuffer());
                item.pages = (await loadPdf(item.bytes)).getPageCount();
            } catch (error) {
                item.error = friendlyPdfError(error);
            }
        }));
        renderMerge();
    },
    onReject: files => setStatus(mergeStatus, `Skipped ${plural(files.length, 'file')} that aren't PDFs.`, 'error')
});

mergeRun.addEventListener('click', async () => {
    const ready = mergeItems.filter(item => item.pages && !item.error);
    mergeRun.disabled = true;
    setStatus(mergeStatus, 'Merging…');
    try {
        const { PDFDocument } = await loadLib('pdfLib');
        const merged = await PDFDocument.create();
        for (const item of ready) {
            const source = await PDFDocument.load(item.bytes);
            const pages = await merged.copyPages(source, source.getPageIndices());
            for (const page of pages) merged.addPage(page);
        }
        const bytes = await merged.save();
        downloadBlob(pdfBlob(bytes), 'merged.pdf');
        const skipped = mergeItems.length - ready.length;
        setStatus(mergeStatus, `Merged ${plural(ready.length, 'file')} (${plural(merged.getPageCount(), 'page')}, ${formatBytes(bytes.length)}).${skipped ? ` Skipped ${plural(skipped, 'file')} with errors.` : ''}`, 'ok');
    } catch (error) {
        setStatus(mergeStatus, friendlyPdfError(error), 'error');
    } finally {
        renderMerge();
    }
});

mergeClear.addEventListener('click', () => {
    mergeItems.length = 0;
    setStatus(mergeStatus, '');
    renderMerge();
});

/* ---------- Split ---------- */

let splitSource = null;
const splitMode = $('splitMode');
const splitRanges = $('splitRanges');
const splitChunk = $('splitChunk');
const splitRun = $('splitRun');
const splitStatus = $('splitStatus');

// "1-3, 5, 8-" -> zero-based page indices in the order given (duplicates dropped).
export function parseRanges(text, pageCount) {
    const indices = [];
    const seen = new Set();
    const parts = text.split(',').map(part => part.trim()).filter(Boolean);
    if (!parts.length) throw new Error('Enter the pages to extract, for example 1-3, 5.');
    for (const part of parts) {
        const match = /^(\d*)\s*(?:-\s*(\d*))?$/.exec(part);
        if (!match || (!match[1] && !match[2] && part !== '-')) throw new Error(`"${part}" isn't a page or range.`);
        const isRange = part.includes('-');
        const start = match[1] ? Number(match[1]) : 1;
        const end = isRange ? (match[2] ? Number(match[2]) : pageCount) : start;
        if (start < 1 || end < 1 || start > pageCount || end > pageCount) {
            throw new Error(`"${part}" is outside this PDF's ${plural(pageCount, 'page')}.`);
        }
        const step = start <= end ? 1 : -1;
        for (let page = start; step > 0 ? page <= end : page >= end; page += step) {
            if (!seen.has(page)) {
                seen.add(page);
                indices.push(page - 1);
            }
        }
    }
    return indices;
}

function updateSplitControls() {
    const each = splitMode.value === 'each';
    $('rangeField').hidden = each;
    $('chunkField').hidden = !each;
    splitRun.disabled = !splitSource;
}

setupDropzone($('splitDrop'), {
    async onFiles([file]) {
        splitSource = null;
        updateSplitControls();
        $('splitFileInfo').textContent = `${file.name} · reading…`;
        setStatus(splitStatus, '');
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            const doc = await loadPdf(bytes);
            splitSource = { file, doc, pages: doc.getPageCount() };
            $('splitFileInfo').textContent = `${file.name} · ${plural(splitSource.pages, 'page')} · ${formatBytes(file.size)}`;
            splitRanges.placeholder = `e.g. 1-${Math.min(3, splitSource.pages)}${splitSource.pages > 3 ? `, ${splitSource.pages}` : ''}`;
            splitChunk.max = String(splitSource.pages);
        } catch (error) {
            $('splitFileInfo').textContent = 'One file at a time';
            setStatus(splitStatus, friendlyPdfError(error), 'error');
        }
        updateSplitControls();
    },
    onReject: () => setStatus(splitStatus, 'Please choose a PDF file.', 'error')
});

splitMode.addEventListener('change', updateSplitControls);

async function buildPdf(source, indices) {
    const { PDFDocument } = await loadLib('pdfLib');
    const out = await PDFDocument.create();
    for (const page of await out.copyPages(source, indices)) out.addPage(page);
    return out.save();
}

splitRun.addEventListener('click', async () => {
    if (!splitSource) return;
    const { file, doc, pages } = splitSource;
    const name = baseName(file.name);
    splitRun.disabled = true;
    try {
        if (splitMode.value === 'extract') {
            const indices = parseRanges(splitRanges.value, pages);
            setStatus(splitStatus, 'Extracting…');
            const bytes = await buildPdf(doc, indices);
            downloadBlob(pdfBlob(bytes), `${name}-pages.pdf`);
            setStatus(splitStatus, `Extracted ${plural(indices.length, 'page')} (${formatBytes(bytes.length)}).`, 'ok');
        } else {
            const size = Math.max(1, Math.floor(Number(splitChunk.value) || 1));
            const outputs = [];
            for (let start = 0; start < pages; start += size) {
                const indices = Array.from({ length: Math.min(size, pages - start) }, (_, i) => start + i);
                setStatus(splitStatus, `Creating file ${outputs.length + 1} of ${Math.ceil(pages / size)}…`);
                const label = indices.length === 1 ? `page-${start + 1}` : `pages-${start + 1}-${start + indices.length}`;
                outputs.push({ name: `${name}-${label}.pdf`, data: await buildPdf(doc, indices) });
            }
            if (outputs.length === 1) {
                downloadBlob(pdfBlob(outputs[0].data), outputs[0].name);
            } else {
                setStatus(splitStatus, 'Packing ZIP…');
                downloadBlob(await zipFiles(outputs), `${name}-split.zip`);
            }
            setStatus(splitStatus, `Created ${plural(outputs.length, 'PDF')}${outputs.length > 1 ? ' in a ZIP file' : ''}.`, 'ok');
        }
    } catch (error) {
        setStatus(splitStatus, friendlyPdfError(error), 'error');
    } finally {
        updateSplitControls();
    }
});

/* ---------- Compress ---------- */

let compressFile = null;
let compressResult = null;
const compressLevel = $('compressLevel');
const compressRun = $('compressRun');
const compressDownload = $('compressDownload');
const compressStatus = $('compressStatus');
const compressProgress = $('compressProgress');

const LEVELS = {
    strong: { dpi: 150, quality: 0.72 },
    extreme: { dpi: 96, quality: 0.6 }
};
const MAX_CANVAS_SIDE = 5000;

function updateCompressHint() {
    $('compressHint').textContent = compressLevel.value === 'basic'
        ? 'Rebuilds the file structure without touching content. Small gains, but text stays sharp and selectable.'
        : 'Turns every page into a compressed image. Great for scanned documents. Text will no longer be selectable or searchable.';
}

function resetCompressResult() {
    compressResult = null;
    compressDownload.hidden = true;
}

setupDropzone($('compressDrop'), {
    onFiles([file]) {
        compressFile = file;
        resetCompressResult();
        $('compressFileInfo').textContent = `${file.name} · ${formatBytes(file.size)}`;
        setStatus(compressStatus, '');
        compressRun.disabled = false;
    },
    onReject: () => setStatus(compressStatus, 'Please choose a PDF file.', 'error')
});

compressLevel.addEventListener('change', () => {
    updateCompressHint();
    resetCompressResult();
});

async function compressBasic(bytes) {
    const doc = await loadPdf(bytes);
    return doc.save({ useObjectStreams: true });
}

async function compressRaster(bytes, { dpi, quality }) {
    const [{ PDFDocument }, pdfjs] = await Promise.all([loadLib('pdfLib'), loadPdfJs()]);
    const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false });
    let pdf;
    try {
        pdf = await task.promise;
    } catch (error) {
        if (error?.name === 'PasswordException') throw new Error('password');
        throw error;
    }
    try {
        const out = await PDFDocument.create();
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { alpha: false });
        for (let number = 1; number <= pdf.numPages; number++) {
            setStatus(compressStatus, `Compressing page ${number} of ${pdf.numPages}…`);
            setProgress(compressProgress, (number - 1) / pdf.numPages);
            const page = await pdf.getPage(number);
            const base = page.getViewport({ scale: 1 });
            const scale = Math.min(dpi / 72, MAX_CANVAS_SIDE / Math.max(base.width, base.height));
            const viewport = page.getViewport({ scale });
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            context.fillStyle = '#ffffff';
            context.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: context, viewport }).promise;
            const jpeg = await canvasToBlob(canvas, 'image/jpeg', quality);
            const image = await out.embedJpg(await jpeg.arrayBuffer());
            out.addPage([base.width, base.height]).drawImage(image, { x: 0, y: 0, width: base.width, height: base.height });
            page.cleanup();
        }
        setProgress(compressProgress, 1);
        return out.save();
    } finally {
        await pdf.destroy();
    }
}

compressRun.addEventListener('click', async () => {
    if (!compressFile) return;
    compressRun.disabled = true;
    resetCompressResult();
    setStatus(compressStatus, 'Compressing…');
    try {
        const bytes = new Uint8Array(await compressFile.arrayBuffer());
        const level = compressLevel.value;
        const output = level === 'basic' ? await compressBasic(bytes) : await compressRaster(bytes, LEVELS[level]);
        const saving = savingText(compressFile.size, output.length);
        if (output.length < compressFile.size) {
            compressResult = { blob: pdfBlob(output), name: `${baseName(compressFile.name)}-compressed.pdf` };
            compressDownload.hidden = false;
            setStatus(compressStatus, `${formatBytes(compressFile.size)} → ${formatBytes(output.length)} (${saving.text}).`, 'ok');
        } else {
            const advice = level === 'basic'
                ? 'Try Strong if it contains scans or photos.'
                : 'Page-image compression only helps PDFs with scans or photos; text-only PDFs are usually already small.';
            setStatus(compressStatus, `This PDF is already well optimized: the result was ${saving.text} (${formatBytes(output.length)}). ${advice}`, 'error');
        }
    } catch (error) {
        setStatus(compressStatus, friendlyPdfError(error), 'error');
    } finally {
        setProgress(compressProgress, null);
        compressRun.disabled = false;
    }
});

compressDownload.addEventListener('click', () => {
    if (compressResult) downloadBlob(compressResult.blob, compressResult.name);
});

updateSplitControls();
updateCompressHint();
renderMerge();
