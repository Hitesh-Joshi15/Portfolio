import {
    initPage, loadLib, setupDropzone, renderOrderedList, decodeImage, imageSize, canvasToBlob,
    hasTransparency, formatBytes, downloadBlob, setStatus, errorMessage
} from './common.js';

initPage();

const $ = id => document.getElementById(id);
const list = $('list');
const run = $('run');
const clear = $('clear');
const status = $('status');

const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] };
const QUALITY = {
    high: { quality: 0.92, maxSide: Infinity },
    balanced: { quality: 0.82, maxSide: 2480 },
    small: { quality: 0.65, maxSide: 1600 }
};
const PX_TO_PT = 72 / 96;

const items = [];

function render() {
    renderOrderedList(list, items, item => ({
        name: item.file.name,
        meta: formatBytes(item.file.size),
        thumb: item.thumb
    }), render);
    run.disabled = !items.length;
    clear.hidden = !items.length;
}

// Re-encodes through a canvas so EXIF rotation is applied and any browser-readable
// format works. Transparent PNGs stay PNG; everything else becomes JPEG.
async function prepareImage(file, { quality, maxSide }) {
    const image = await decodeImage(file);
    try {
        const { width, height } = imageSize(image);
        const scale = Math.min(1, maxSide / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const keepAlpha = file.type === 'image/png' && hasTransparency(context, canvas.width, canvas.height);
        if (!keepAlpha) {
            context.globalCompositeOperation = 'destination-over';
            context.fillStyle = '#ffffff';
            context.fillRect(0, 0, canvas.width, canvas.height);
        }
        const blob = await canvasToBlob(canvas, keepAlpha ? 'image/png' : 'image/jpeg', quality);
        return { bytes: await blob.arrayBuffer(), png: keepAlpha, width, height };
    } finally {
        image.close?.();
    }
}

function pageFor(width, height) {
    const size = $('pageSize').value;
    const orientation = $('orientation').value;
    if (size === 'fit') {
        const margin = Number($('margin').value);
        return [width * PX_TO_PT + margin * 2, height * PX_TO_PT + margin * 2];
    }
    const [short, long] = PAGE_SIZES[size];
    const landscape = orientation === 'landscape' || (orientation === 'auto' && width > height);
    return landscape ? [long, short] : [short, long];
}

run.addEventListener('click', async () => {
    run.disabled = true;
    try {
        const { PDFDocument } = await loadLib('pdfLib');
        const pdf = await PDFDocument.create();
        const settings = QUALITY[$('quality').value];
        const margin = Number($('margin').value);
        for (let i = 0; i < items.length; i++) {
            setStatus(status, `Adding image ${i + 1} of ${items.length}…`);
            const prepared = await prepareImage(items[i].file, settings);
            const embedded = prepared.png ? await pdf.embedPng(prepared.bytes) : await pdf.embedJpg(prepared.bytes);
            const [pageWidth, pageHeight] = pageFor(prepared.width, prepared.height);
            const boxWidth = pageWidth - margin * 2;
            const boxHeight = pageHeight - margin * 2;
            const fit = Math.min(boxWidth / prepared.width, boxHeight / prepared.height);
            const drawWidth = prepared.width * fit;
            const drawHeight = prepared.height * fit;
            pdf.addPage([pageWidth, pageHeight]).drawImage(embedded, {
                x: (pageWidth - drawWidth) / 2,
                y: (pageHeight - drawHeight) / 2,
                width: drawWidth,
                height: drawHeight
            });
        }
        const bytes = await pdf.save();
        downloadBlob(new Blob([bytes], { type: 'application/pdf' }), items.length === 1 ? `${items[0].file.name.replace(/\.[^.]+$/, '')}.pdf` : 'images.pdf');
        setStatus(status, `Created a ${items.length}-page PDF (${formatBytes(bytes.length)}).`, 'ok');
    } catch (error) {
        setStatus(status, errorMessage(error), 'error');
    } finally {
        run.disabled = !items.length;
    }
});

setupDropzone($('drop'), {
    paste: true,
    onFiles(files) {
        for (const file of files) items.push({ file, thumb: URL.createObjectURL(file) });
        setStatus(status, '');
        render();
    },
    onReject: files => setStatus(status, `Skipped ${files.length} file(s) that aren't images.`, 'error')
});

clear.addEventListener('click', () => {
    for (const item of items) URL.revokeObjectURL(item.thumb);
    items.length = 0;
    setStatus(status, '');
    render();
});

render();
