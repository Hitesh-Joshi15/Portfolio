import {
    initPage, setupTabs, setupDropzone, setStatus, setProgress, downloadBlob, copyText,
    decodeImage, imageSize, canvasToBlob, loadLib, loadPdfJs, errorMessage, baseName, formatBytes
} from './common.js';
import { createWorkerClient, readDocument, extractPdfPages } from './ai-client.js';
import {
    CATEGORIES, DEFAULT_CATEGORIES, CATEGORY_LABELS, findPII, findTerms, redactText, countByCategory, selfTest
} from './pii.js';

initPage();

const $ = id => document.getElementById(id);
setupTabs(document.querySelector('.t-tabs'));

const MAX_TEXT_CHARS = 300000;
const MAX_PAGES = 30;
const MAX_IMAGE_SIDE = 4000;
const PDF_VIEW_SCALE = 1.5;
const PDF_OCR_SCALE = 2.5;
const PDF_EXPORT_SCALE = 2;
const MIN_TEXT_CHARS = 20;
const NAMES_SIZE = '104 MB';

const stopped = () => Object.assign(new Error('Stopped.'), { cancelled: true });

/* ---------- Shared: category checkboxes, own phrases, name model ---------- */

function createOptions({ prefix, cats, terms, onChange }) {
    const selected = new Set(DEFAULT_CATEGORIES);
    const phrases = [];

    const grid = document.createElement('div');
    grid.className = 'pii-cat-grid';
    for (const category of CATEGORIES) {
        const label = document.createElement('label');
        label.className = 'pii-cat';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = selected.has(category.id);
        const text = document.createElement('span');
        text.append(category.label);
        const hint = document.createElement('small');
        hint.textContent = category.optional ? `${category.hint}. Optional download of about ${NAMES_SIZE}` : category.hint;
        text.append(hint);
        label.append(box, text);
        grid.append(label);
        box.addEventListener('change', () => {
            if (box.checked) selected.add(category.id);
            else selected.delete(category.id);
            onChange(category.id);
        });
    }
    cats.append(grid);

    terms.innerHTML = `
        <div class="t-field">
            <label for="${prefix}Term">Your own words and phrases</label>
            <div class="t-actions">
                <input type="text" id="${prefix}Term" autocomplete="off" placeholder="A name, project or address to always redact">
                <button class="t-btn" type="button"><i class="fas fa-plus" aria-hidden="true"></i> Add</button>
            </div>
        </div>
        <ul class="t-chips" aria-label="Words and phrases to redact"></ul>`;
    const input = terms.querySelector('input');
    const list = terms.querySelector('ul');

    function drawPhrases() {
        list.replaceChildren(...phrases.map((phrase) => {
            const item = document.createElement('li');
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 't-chip';
            chip.setAttribute('aria-label', `Remove ${phrase}`);
            chip.append(phrase, ' ');
            chip.insertAdjacentHTML('beforeend', '<i class="fas fa-xmark" aria-hidden="true"></i>');
            chip.addEventListener('click', () => {
                phrases.splice(phrases.indexOf(phrase), 1);
                drawPhrases();
                onChange('terms');
                input.focus();
            });
            item.append(chip);
            return item;
        }));
    }

    function add() {
        const phrase = input.value.trim();
        if (phrase.length < 2 || phrases.includes(phrase)) return;
        phrases.push(phrase);
        input.value = '';
        drawPhrases();
        onChange('terms');
    }

    terms.querySelector('button').addEventListener('click', add);
    input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        add();
    });

    return {
        categories: () => [...selected],
        phrases: () => [...phrases],
        has: id => selected.has(id)
    };
}

const nerUi = {};
let nerClient = null;
let nerReady = false;

function scanNames(text, ui, onEvent) {
    nerClient ??= createWorkerClient(new URL('./ner-worker.js', import.meta.url), nerUi);
    nerUi.status = ui.status;
    nerUi.progress = ui.progress;
    const call = nerClient.call('scan', { text }, { onEvent });
    call.then(() => { nerReady = true; }, () => {});
    return call;
}

function namesMessage(scanned) {
    if (scanned != null) return `Found ${scanned} names, organisations and places. They are listed with the other detections and can be switched off one by one.`;
    if (nerReady) return 'The name-detection model is ready. Scan to find names, organisations and places.';
    return `Names, organisations and places are found with a small AI model (bert-base-NER, about ${NAMES_SIZE}). It downloads once, is cached by your browser, and runs on your device. Nothing is downloaded until you press the button.`;
}

const scanLabel = again => `<i class="fas fa-user-tag" aria-hidden="true"></i> ${again ? 'Scan again' : (nerReady ? 'Scan for names' : `Download model (${NAMES_SIZE}) and scan`)}`;

/* ---------- Text tab ---------- */

const textInput = $('textInput');
const textPreview = $('textPreview');
const textOutput = $('textOutput');
const textStatus = $('textStatus');
const textProgress = $('textProgress');
const textStyle = $('textStyle');
const textCopy = $('textCopy');
const textDownload = $('textDownload');
const textScan = $('textScan');
const textScanStop = $('textScanStop');

let textName = 'redacted';
let textDetections = [];
let textEntities = [];
let textScanned = null;
const textKept = new Set();
let textTimer = 0;
let textScanCall = null;

const textOptions = createOptions({
    prefix: 'text',
    cats: $('textCats'),
    terms: $('textTerms'),
    onChange: (id) => {
        if (id === 'names') drawTextNamesNote();
        renderText();
    }
});

const detectionKey = detection => `${detection.start}:${detection.end}`;

function drawTextNamesNote() {
    const note = $('textNamesNote');
    note.hidden = !textOptions.has('names');
    const current = textScanned === textInput.value && textInput.value !== '';
    $('textNamesMsg').textContent = namesMessage(current ? textEntities.length : null);
    if (!textScan.disabled) textScan.innerHTML = scanLabel(current);
}

function findTextDetections() {
    const value = textInput.value;
    const extra = findTerms(value, textOptions.phrases());
    if (textOptions.has('names') && textScanned === value) extra.push(...textEntities);
    return findPII(value, { categories: textOptions.categories(), extra });
}

function drawHit(button, detection) {
    const keep = textKept.has(detectionKey(detection));
    button.classList.toggle('is-kept', keep);
    button.setAttribute('aria-pressed', String(!keep));
    button.firstElementChild.textContent = keep ? `KEPT ${detection.label}` : detection.label;
}

function renderText() {
    const value = textInput.value;
    textDetections = findTextDetections();
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const detection of textDetections) {
        if (detection.start > cursor) fragment.append(value.slice(cursor, detection.start));
        const mark = document.createElement('mark');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'pii-hit';
        button.dataset.key = detectionKey(detection);
        button.setAttribute('aria-label', `Redact ${CATEGORY_LABELS[detection.category]}: ${detection.text}`);
        const tag = document.createElement('span');
        tag.className = 'pii-tag';
        button.append(tag, detection.text);
        drawHit(button, detection);
        mark.append(button);
        fragment.append(mark);
        cursor = detection.end;
    }
    fragment.append(value.slice(cursor));
    textPreview.replaceChildren(fragment);
    drawTextNamesNote();
    updateTextOutput();
}

function updateTextOutput() {
    const value = textInput.value;
    const active = textDetections.filter(detection => !textKept.has(detectionKey(detection)));
    textOutput.value = redactText(value, active, textStyle.value);
    const counts = $('textCounts');
    counts.replaceChildren(...countByCategory(active).map((entry) => {
        const item = document.createElement('li');
        item.append(`${entry.label}: `);
        const number = document.createElement('strong');
        number.textContent = entry.count;
        item.append(number);
        return item;
    }));
    const kept = textDetections.length - active.length;
    if (kept) {
        const item = document.createElement('li');
        item.textContent = `Kept (not redacted): ${kept}`;
        counts.append(item);
    }
    textCopy.disabled = textDownload.disabled = !value.trim();
    if (!value.trim()) setStatus(textStatus, '');
    else if (!textDetections.length) setStatus(textStatus, 'Nothing found with the selected categories. Read the text yourself before you share it.');
    else setStatus(textStatus, `${active.length} of ${textDetections.length} detections will be redacted.`);
}

function scheduleText() {
    textKept.clear();
    clearTimeout(textTimer);
    textTimer = setTimeout(renderText, 200);
}

textInput.addEventListener('input', scheduleText);
textStyle.addEventListener('change', updateTextOutput);

textPreview.addEventListener('click', (event) => {
    const button = event.target.closest('.pii-hit');
    if (!button) return;
    const key = button.dataset.key;
    if (textKept.has(key)) textKept.delete(key);
    else textKept.add(key);
    drawHit(button, textDetections.find(detection => detectionKey(detection) === key));
    updateTextOutput();
});

textCopy.addEventListener('click', () => copyText(textOutput.value, textCopy));
textDownload.addEventListener('click', () => {
    downloadBlob(new Blob([textOutput.value], { type: 'text/plain;charset=utf-8' }), `${baseName(textName)}-redacted.txt`);
});

$('textClear').addEventListener('click', () => {
    textInput.value = '';
    textName = 'redacted';
    textKept.clear();
    renderText();
    textInput.focus();
});

$('textSample').addEventListener('click', () => {
    textInput.value = [
        'From: Priya Sharma <priya.sharma@example.com>',
        'Phone: +91 98765 43210 (office: 020 2567 8901)',
        'DOB: 14/03/1990',
        'PAN ABCPE1234F, SSN 123-45-6789',
        'Card 4111 1111 1111 1111, IBAN GB82 WEST 1234 5698 7654 32',
        'Server 192.168.1.25, see https://intranet.example.com/hr/priya',
        'api_key=3f9a1c7e5b2d48a6b0c4d9e1f2a3b4c5',    // gitleaks:allow
        '',
        'Priya Sharma joined Acme Corp in Mumbai last year. Please send the form to Priya Sharma by Friday.'
    ].join('\n');
    textName = 'example';
    textKept.clear();
    renderText();
});

const TEXT_TYPES = /\.(txt|md|markdown|csv|log|json|pdf|docx)$/i;

$('textOpen').addEventListener('click', () => $('textFile').click());
$('textFile').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (!TEXT_TYPES.test(file.name) && !file.type.startsWith('text/')) {
        setStatus(textStatus, `${file.name} is not a text, Markdown, PDF or Word file. For images and scans use the "Image or PDF" tab.`, 'error');
        return;
    }
    setStatus(textStatus, `Reading ${file.name}…`);
    try {
        const doc = await readDocument(file, { onPage: (done, total) => setProgress(textProgress, done / total) });
        if (doc.text.length > MAX_TEXT_CHARS) {
            throw new Error(`it has ${doc.text.length.toLocaleString()} characters and the limit is ${MAX_TEXT_CHARS.toLocaleString()}`);
        }
        textInput.value = doc.text;
        textName = file.name;
        textKept.clear();
        renderText();
        setStatus(textStatus, `Opened ${file.name}: ${doc.text.length.toLocaleString()} characters. ${textDetections.length} detections found.`, 'ok');
    } catch (error) {
        setStatus(textStatus, `Could not open ${file.name}: ${errorMessage(error)}.`, 'error');
    } finally {
        setProgress(textProgress, null);
    }
});

textScan.addEventListener('click', async () => {
    const value = textInput.value;
    if (!value.trim()) {
        setStatus(textStatus, 'Add some text first.', 'error');
        return;
    }
    textScan.disabled = true;
    textScanStop.hidden = false;
    textScanCall = scanNames(value, { status: textStatus, progress: textProgress }, ({ done, total }) => {
        setStatus(textStatus, `Looking for names… part ${done} of ${total}`);
        setProgress(textProgress, done / total);
    });
    try {
        textEntities = await textScanCall;
        if (textInput.value !== value) {
            setStatus(textStatus, 'The text changed while it was being scanned. Scan again.', 'error');
        } else {
            textScanned = value;
            renderText();
            setStatus(textStatus, `Scan finished: ${textEntities.length} names, organisations and places found. Check the highlighted text.`, 'ok');
        }
    } catch (error) {
        if (error.cancelled) setStatus(textStatus, 'Stopped.');
        else setStatus(textStatus, `Could not scan for names: ${errorMessage(error)}`, 'error');
    } finally {
        textScan.disabled = false;
        textScanStop.hidden = true;
        textScanCall = null;
        setProgress(textProgress, null);
        drawTextNamesNote();
    }
});

textScanStop.addEventListener('click', () => textScanCall?.cancel());

$('runTests').addEventListener('click', () => {
    const results = selfTest();
    const passed = results.filter(result => result.ok).length;
    setStatus($('testSummary'), `${passed} of ${results.length} checks passed.`, passed === results.length ? 'ok' : 'error');
    $('testResults').replaceChildren(...results.map((result) => {
        const item = document.createElement('li');
        item.textContent = `${result.ok ? 'PASS' : 'FAIL'}: ${result.name} (${result.detail})`;
        return item;
    }));
});

renderText();

/* ---------- Image or PDF tab ---------- */

const docCanvas = $('docCanvas');
const docStage = $('docStage');
const docStatus = $('docStatus');
const docProgress = $('docProgress');
const docStop = $('docStop');
const docStyle = $('docStyle');
const docDraw = $('docDraw');
const docExport = $('docExport');
const docScan = $('docScan');
const docDetectionList = $('docDetections');
const docBoxList = $('docBoxes');
const docFileInput = $('docFile');

let doc = null;
let docBusy = false;
let docStopAction = null;
let pageIndex = 0;
let view = null;
let viewToken = 0;
let drag = null;
let boxCounter = 0;
const docKept = new Set();
const docInputs = new Map();
let manualBoxes = [];

const docOptions = createOptions({
    prefix: 'doc',
    cats: $('docCats'),
    terms: $('docTerms'),
    onChange: (id) => {
        if (id === 'names') drawDocNamesNote();
        if (doc) refreshDetections();
    }
});

function setDocBusy(busy, stopAction = null) {
    docBusy = busy;
    docFileInput.disabled = busy;
    docStop.hidden = !busy;
    docStopAction = busy ? stopAction : null;
    docExport.disabled = busy || !doc;
    docScan.disabled = busy;
    docDraw.disabled = busy;
    $('docPrev').disabled = busy || pageIndex === 0;
    $('docNext').disabled = busy || !doc || pageIndex >= doc.pages.length - 1;
}

/* Words and positions: PDF text layer */

let measureContext = null;

const FONT_STACKS = {
    'sans-serif': 'Arial, Helvetica, "Liberation Sans", sans-serif',
    serif: '"Times New Roman", Times, "Liberation Serif", serif',
    monospace: '"Courier New", Courier, "Liberation Mono", monospace'
};

function splitWords(item, style, viewport, pdfjs) {
    const [a, b, c, d, e, f] = pdfjs.Util.transform(viewport.transform, item.transform);
    const size = Math.hypot(c, d) || Math.hypot(a, b) || 1;
    const run = Math.hypot(a, b) || 1;
    const ux = a / run;
    const uy = b / run;
    const nx = c / size;
    const ny = d / size;
    const width = item.width * viewport.scale;
    measureContext ??= document.createElement('canvas').getContext('2d');
    measureContext.font = `100px ${FONT_STACKS[style?.fontFamily] || style?.fontFamily || FONT_STACKS['sans-serif']}`;
    measureContext.fontKerning = 'none';
    const total = measureContext.measureText(item.str).width || item.str.length;
    const at = index => (measureContext.measureText(item.str.slice(0, index)).width / total) * width;
    // Word positions inside an item are estimated from font metrics, so boxes grow with the estimate's uncertainty.
    const slack = Math.min(0.12, 0.02 + Math.abs((total * size) / 100 - width) / Math.max(width, 1));
    const words = [];
    for (const match of item.str.matchAll(/\S+/g)) {
        const from = at(match.index);
        const to = at(match.index + match[0].length);
        const xs = [];
        const ys = [];
        for (const along of [from - slack * Math.min(from, width - from), to + slack * Math.min(to, width - to)]) {
            for (const up of [-0.22, 0.88]) {
                xs.push(e + ux * along + nx * up * size);
                ys.push(f + uy * along + ny * up * size);
            }
        }
        const x0 = Math.min(...xs);
        const x1 = Math.max(...xs);
        const y0 = Math.min(...ys);
        const y1 = Math.max(...ys);
        words.push({
            text: match[0],
            x0, y0, x1, y1,
            size,
            upright: Math.abs(uy) < 0.2,
            lead: match.index > 0 && /\s/.test(item.str[match.index - 1]),
            trail: match.index + match[0].length < item.str.length,
            eol: false
        });
    }
    if (words.length && item.hasEOL) words.at(-1).eol = true;
    return words;
}

function wordsFromTextLayer(content, viewport, pdfjs) {
    const raw = [];
    for (const item of content.items) {
        if (typeof item.str !== 'string') continue;
        if (!item.str.trim()) {
            if (item.hasEOL && raw.length) raw.at(-1).eol = true;
            continue;
        }
        raw.push(...splitWords(item, content.styles[item.fontName], viewport, pdfjs));
    }
    const words = [];
    let line = 0;
    let previous = null;
    for (const word of raw) {
        if (previous) {
            const size = Math.max(word.size, previous.size);
            const sameLine = word.upright && previous.upright && Math.abs((word.y0 + word.y1) / 2 - (previous.y0 + previous.y1) / 2) < size * 0.5;
            const gap = word.x0 - previous.x1;
            if (sameLine && !previous.trail && !word.lead && gap < size * 0.2 && gap > -size * 0.6) {
                previous.text += word.text;
                previous.x1 = Math.max(previous.x1, word.x1);
                previous.y0 = Math.min(previous.y0, word.y0);
                previous.y1 = Math.max(previous.y1, word.y1);
                previous.trail = word.trail;
                previous.eol = word.eol;
                continue;
            }
            if (!sameLine || previous.eol) line++;
        }
        word.line = line;
        words.push(word);
        previous = word;
    }
    return words;
}

/* Words and positions: OCR */

async function getOcr(run) {
    if (run.ocr) return run.ocr;
    const Tesseract = await loadLib('tesseract');
    const stages = {
        'loading tesseract core': 'Loading the OCR engine…',
        'initializing tesseract': 'Starting the OCR engine…',
        'loading language traineddata': 'Downloading English language data…',
        'initializing api': 'Preparing OCR…'
    };
    run.ocr = await Tesseract.createWorker('eng', 1, {
        logger: (message) => {
            if (run.stopped) return;
            if (message.status === 'recognizing text') {
                setStatus(docStatus, `${run.label} ${Math.round(message.progress * 100)}%`);
            } else if (stages[message.status]) {
                setStatus(docStatus, stages[message.status]);
            }
        }
    });
    if (run.stopped) throw stopped();
    return run.ocr;
}

async function ocrWords(run, canvas, scale) {
    const worker = await getOcr(run);
    let result;
    try {
        result = await worker.recognize(canvas, {}, { blocks: true });
    } catch (error) {
        if (run.stopped) throw stopped();
        throw error;
    }
    const words = [];
    let line = 0;
    for (const block of result.data.blocks || []) {
        for (const paragraph of block.paragraphs || []) {
            for (const row of paragraph.lines || []) {
                for (const word of row.words || []) {
                    const text = (word.text || '').trim();
                    if (!text) continue;
                    words.push({
                        text,
                        x0: word.bbox.x0 / scale, y0: word.bbox.y0 / scale,
                        x1: word.bbox.x1 / scale, y1: word.bbox.y1 / scale,
                        line
                    });
                }
                line++;
            }
        }
    }
    return words;
}

function buildPage(base, words) {
    let text = '';
    words.forEach((word, index) => {
        if (index) text += word.line !== words[index - 1].line ? '\n' : ' ';
        word.start = text.length;
        text += word.text;
        word.end = text.length;
    });
    return { ...base, words, text, detections: [], entities: [] };
}

/* Loading a file */

async function loadImage(run, file) {
    const bitmap = await decodeImage(file);
    const size = imageSize(bitmap);
    const fit = Math.min(1, MAX_IMAGE_SIDE / Math.max(size.width, size.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(size.width * fit));
    canvas.height = Math.max(1, Math.round(size.height * fit));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    run.label = 'Reading the image…';
    setStatus(docStatus, run.label);
    const words = await ocrWords(run, canvas, 1);
    return {
        kind: 'image',
        name: file.name,
        pages: [buildPage({ number: 1, width: canvas.width, height: canvas.height, canvas, source: 'ocr', scaled: fit < 1 }, words)]
    };
}

async function loadPdf(run, file) {
    const pdfjs = await loadPdfJs();
    let pdf;
    try {
        pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    } catch (error) {
        if (error?.name === 'PasswordException') throw new Error('this PDF is password-protected. Remove the password first');
        throw new Error('this does not look like a readable PDF');
    }
    run.pdf = pdf;
    if (pdf.numPages > MAX_PAGES) {
        throw new Error(`this PDF has ${pdf.numPages} pages and the limit is ${MAX_PAGES}, because every page is turned into an image`);
    }
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
        if (run.stopped) throw stopped();
        setStatus(docStatus, `Reading page ${number} of ${pdf.numPages}…`);
        setProgress(docProgress, (number - 1) / pdf.numPages);
        const proxy = await pdf.getPage(number);
        const viewport = proxy.getViewport({ scale: 1 });
        let words = wordsFromTextLayer(await proxy.getTextContent(), viewport, pdfjs);
        let source = 'text';
        if (words.reduce((sum, word) => sum + word.text.length, 0) < MIN_TEXT_CHARS) {
            source = 'ocr';
            run.label = `Reading page ${number} of ${pdf.numPages} with OCR…`;
            setStatus(docStatus, run.label);
            const canvas = document.createElement('canvas');
            const scaled = proxy.getViewport({ scale: PDF_OCR_SCALE });
            canvas.width = Math.ceil(scaled.width);
            canvas.height = Math.ceil(scaled.height);
            await proxy.render({ canvasContext: canvas.getContext('2d'), viewport: scaled, background: '#ffffff' }).promise;
            words = await ocrWords(run, canvas, PDF_OCR_SCALE);
        }
        pages.push(buildPage({ number, width: viewport.width, height: viewport.height, source }, words));
    }
    return { kind: 'pdf', name: file.name, pages, pdf };
}

function closeDoc() {
    doc?.pdf?.destroy();
    doc = null;
    view = null;
    viewToken++;
    docKept.clear();
    manualBoxes = [];
    $('docWork').hidden = true;
    docExport.disabled = true;
}

async function openDocument(file) {
    if (docBusy) {
        setStatus(docStatus, 'Wait for the current file to finish, or press Stop.', 'error');
        return;
    }
    closeDoc();
    const run = { stopped: false, ocr: null, pdf: null, label: '' };
    setDocBusy(true, () => {
        run.stopped = true;
        run.ocr?.terminate().catch(() => {});
    });
    setProgress(docProgress, 0);
    setStatus(docStatus, `Opening ${file.name}…`);
    try {
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
        const loaded = isPdf ? await loadPdf(run, file) : await loadImage(run, file);
        if (run.stopped) throw stopped();
        doc = loaded;
        pageIndex = 0;
        refreshDetections();
        $('docWork').hidden = false;
        drawDocNamesNote();
        $('docPdfNote').hidden = doc.kind !== 'pdf';
        $('docPrev').parentElement.hidden = doc.pages.length < 2;
        const found = doc.pages.reduce((sum, page) => sum + page.detections.length, 0);
        const method = doc.pages.filter(page => page.source === 'ocr').length;
        setStatus(docStatus, `${file.name}: ${doc.pages.length} page${doc.pages.length === 1 ? '' : 's'}${method ? `, ${method} read with OCR` : ''}. ${found} items found. Review each page before you download.`, 'ok');
        setDocBusy(false);
        await showPage(0);
    } catch (error) {
        run.pdf?.destroy();
        closeDoc();
        setStatus(docStatus, error.cancelled ? 'Stopped.' : `Could not open ${file.name}: ${errorMessage(error)}.`, error.cancelled ? '' : 'error');
    } finally {
        await run.ocr?.terminate().catch(() => {});
        setProgress(docProgress, null);
        setDocBusy(false);
    }
}

setupDropzone($('docDrop'), {
    onFiles: ([file]) => openDocument(file),
    onReject: ([file]) => setStatus(docStatus, `${file.name} is not a PNG, JPG, WebP or PDF file.`, 'error')
});

docStop.addEventListener('click', () => docStopAction?.());

/* Detections and boxes */

function rectsFor(page, detection) {
    const byLine = new Map();
    for (const word of page.words) {
        if (word.end <= detection.start || word.start >= detection.end) continue;
        const rect = byLine.get(word.line);
        if (rect) {
            rect.x0 = Math.min(rect.x0, word.x0);
            rect.y0 = Math.min(rect.y0, word.y0);
            rect.x1 = Math.max(rect.x1, word.x1);
            rect.y1 = Math.max(rect.y1, word.y1);
        } else {
            byLine.set(word.line, { x0: word.x0, y0: word.y0, x1: word.x1, y1: word.y1 });
        }
    }
    return [...byLine.values()].map((rect) => {
        const height = rect.y1 - rect.y0;
        const padX = Math.max(2, height * 0.3);
        const padY = Math.max(1.5, height * 0.15);
        return { x0: Math.max(0, rect.x0 - padX), y0: Math.max(0, rect.y0 - padY), x1: rect.x1 + padX, y1: rect.y1 + padY };
    });
}

function refreshDetections() {
    const categories = docOptions.categories();
    doc.pages.forEach((page, index) => {
        const extra = findTerms(page.text, docOptions.phrases());
        if (categories.includes('names')) extra.push(...page.entities);
        page.detections = findPII(page.text, { categories, extra })
            .map(detection => ({ ...detection, id: `${index}:${detection.start}:${detection.end}`, rects: rectsFor(page, detection) }))
            .filter(detection => detection.rects.length);
    });
    if (view) {
        drawView();
        renderLists();
    }
    updateDocCounts();
}

function boxesFor(index) {
    const redact = [];
    const kept = [];
    for (const detection of doc.pages[index].detections) (docKept.has(detection.id) ? kept : redact).push(...detection.rects);
    for (const box of manualBoxes) if (box.page === index) redact.push(box);
    return { redact, kept };
}

function updateDocCounts() {
    const active = doc.pages.flatMap(page => page.detections.filter(detection => !docKept.has(detection.id)));
    const counts = $('docCounts');
    counts.replaceChildren(...countByCategory(active).map((entry) => {
        const item = document.createElement('li');
        item.append(`${entry.label}: `);
        const number = document.createElement('strong');
        number.textContent = entry.count;
        item.append(number);
        return item;
    }));
    const extras = [];
    if (manualBoxes.length) extras.push(`Boxes you drew: ${manualBoxes.length}`);
    const kept = doc.pages.reduce((sum, page) => sum + page.detections.filter(detection => docKept.has(detection.id)).length, 0);
    if (kept) extras.push(`Kept (not covered): ${kept}`);
    for (const text of extras) {
        const item = document.createElement('li');
        item.textContent = text;
        counts.append(item);
    }
}

/* Drawing a page */

async function renderPage(page, scale) {
    const canvas = document.createElement('canvas');
    if (doc.kind === 'image') {
        canvas.width = Math.max(1, Math.round(page.width * scale));
        canvas.height = Math.max(1, Math.round(page.height * scale));
        canvas.getContext('2d').drawImage(page.canvas, 0, 0, canvas.width, canvas.height);
        return canvas;
    }
    const proxy = await doc.pdf.getPage(page.number);
    const viewport = proxy.getViewport({ scale });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await proxy.render({ canvasContext: canvas.getContext('2d'), viewport, background: '#ffffff' }).promise;
    return canvas;
}

const viewScale = page => (doc.kind === 'pdf' ? PDF_VIEW_SCALE : Math.min(1, 1400 / page.width));

function paintRedacted(source, target, scale, rects, style) {
    const context = target.getContext('2d');
    context.drawImage(source, 0, 0, target.width, target.height);
    for (const rect of rects) {
        const x = Math.max(0, Math.floor(rect.x0 * scale));
        const y = Math.max(0, Math.floor(rect.y0 * scale));
        const w = Math.min(target.width, Math.ceil(rect.x1 * scale)) - x;
        const h = Math.min(target.height, Math.ceil(rect.y1 * scale)) - y;
        if (w <= 0 || h <= 0) continue;
        if (style === 'black') {
            context.fillStyle = '#000000';
            context.fillRect(x, y, w, h);
            continue;
        }
        const cell = Math.max(4, Math.round(h * 0.45));
        const small = document.createElement('canvas');
        small.width = Math.max(1, Math.ceil(w / cell));
        small.height = Math.max(1, Math.ceil(h / cell));
        const smallContext = small.getContext('2d');
        smallContext.imageSmoothingQuality = 'high';
        smallContext.drawImage(source, x, y, w, h, 0, 0, small.width, small.height);
        context.imageSmoothingEnabled = style === 'blur';
        context.drawImage(small, 0, 0, small.width, small.height, x, y, w, h);
        context.imageSmoothingEnabled = true;
    }
}

function outline(context, x, y, w, h) {
    context.lineWidth = 4;
    context.setLineDash([]);
    context.strokeStyle = '#ffffff';
    context.strokeRect(x, y, w, h);
    context.lineWidth = 2;
    context.setLineDash([7, 5]);
    context.strokeStyle = '#2563eb';
    context.strokeRect(x, y, w, h);
    context.setLineDash([]);
}

function drawView() {
    if (!view) return;
    const { redact, kept } = boxesFor(view.index);
    paintRedacted(view.base, docCanvas, view.scale, redact, docStyle.value);
    const context = docCanvas.getContext('2d');
    for (const rect of kept) outline(context, rect.x0 * view.scale, rect.y0 * view.scale, (rect.x1 - rect.x0) * view.scale, (rect.y1 - rect.y0) * view.scale);
    if (drag) outline(context, Math.min(drag.x0, drag.x1) * view.scale, Math.min(drag.y0, drag.y1) * view.scale, Math.abs(drag.x1 - drag.x0) * view.scale, Math.abs(drag.y1 - drag.y0) * view.scale);
}

async function showPage(index) {
    const token = ++viewToken;
    pageIndex = index;
    const page = doc.pages[index];
    const scale = viewScale(page);
    $('docPageLabel').textContent = `Page ${index + 1} of ${doc.pages.length}`;
    $('docPrev').disabled = index === 0;
    $('docNext').disabled = index >= doc.pages.length - 1;
    const base = await renderPage(page, scale);
    if (token !== viewToken || !doc) return;
    view = { index, scale, base };
    docCanvas.width = base.width;
    docCanvas.height = base.height;
    docCanvas.setAttribute('aria-label', `Page ${index + 1} preview with detected items covered. Use the lists next to the page to change what is covered.`);
    drawView();
    renderLists();
    docExport.disabled = docBusy;
    const words = page.words.length;
    $('docSource').textContent = page.source === 'ocr'
        ? `Page ${index + 1} was read with OCR (${words} words). OCR can misread or miss text, so check this page closely and draw boxes over anything missed.`
        : `Page ${index + 1} was read from the PDF's own text (${words} words).${page.words.length ? '' : ' No text was found on this page.'}`;
}

$('docPrev').addEventListener('click', () => pageIndex > 0 && showPage(pageIndex - 1));
$('docNext').addEventListener('click', () => doc && pageIndex < doc.pages.length - 1 && showPage(pageIndex + 1));
docStyle.addEventListener('change', drawView);

function emptyItem(text) {
    const item = document.createElement('li');
    item.className = 'pii-empty';
    item.textContent = text;
    return item;
}

function renderLists() {
    const page = doc.pages[pageIndex];
    docInputs.clear();
    docDetectionList.replaceChildren(...(page.detections.length ? page.detections.map((detection) => {
        const item = document.createElement('li');
        const label = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = !docKept.has(detection.id);
        box.addEventListener('change', () => toggleDetection(detection.id, !box.checked));
        const tag = document.createElement('span');
        tag.className = 'pii-tag';
        tag.textContent = detection.label;
        const text = document.createElement('span');
        text.className = 'pii-item-text';
        text.textContent = detection.text;
        text.title = detection.text;
        label.append(box, tag, text);
        item.append(label);
        docInputs.set(detection.id, box);
        return item;
    }) : [emptyItem('Nothing found on this page.')]));
    const mine = manualBoxes.filter(box => box.page === pageIndex);
    docBoxList.replaceChildren(...(mine.length ? mine.map((box, number) => {
        const item = document.createElement('li');
        const text = document.createElement('span');
        text.className = 'pii-item-text';
        text.textContent = `Box ${number + 1}`;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 't-btn small';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', `Remove box ${number + 1} on page ${pageIndex + 1}`);
        remove.addEventListener('click', () => {
            manualBoxes = manualBoxes.filter(other => other !== box);
            drawView();
            renderLists();
            updateDocCounts();
            docDraw.focus();
        });
        item.className = 'pii-box-row';
        item.append(text, remove);
        return item;
    }) : [emptyItem('None yet. Turn on "Draw a box" and drag over the page.')]));
}

function toggleDetection(id, keep) {
    if (keep) docKept.add(id);
    else docKept.delete(id);
    const box = docInputs.get(id);
    if (box) box.checked = !keep;
    drawView();
    updateDocCounts();
}

/* Pointer input: toggle a detection, or draw a manual box */

function pagePoint(event) {
    const rect = docCanvas.getBoundingClientRect();
    return {
        x: ((event.clientX - rect.left) * docCanvas.width / rect.width) / view.scale,
        y: ((event.clientY - rect.top) * docCanvas.height / rect.height) / view.scale
    };
}

docDraw.addEventListener('click', () => {
    const on = docDraw.getAttribute('aria-pressed') !== 'true';
    docDraw.setAttribute('aria-pressed', String(on));
    docStage.classList.toggle('is-drawing', on);
    setStatus(docStatus, on ? 'Draw mode is on: drag over the area to cover.' : 'Draw mode is off: select a covered area to keep or cover it.');
});

docCanvas.addEventListener('pointerdown', (event) => {
    if (!view || docBusy || event.button > 0) return;
    const point = pagePoint(event);
    if (docDraw.getAttribute('aria-pressed') === 'true') {
        docCanvas.setPointerCapture(event.pointerId);
        drag = { x0: point.x, y0: point.y, x1: point.x, y1: point.y };
        return;
    }
    const hit = doc.pages[view.index].detections.find(detection => detection.rects.some(rect => point.x >= rect.x0 && point.x <= rect.x1 && point.y >= rect.y0 && point.y <= rect.y1));
    if (hit) toggleDetection(hit.id, !docKept.has(hit.id));
});

docCanvas.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const point = pagePoint(event);
    drag.x1 = point.x;
    drag.y1 = point.y;
    drawView();
});

function endDrag(commit) {
    if (!drag) return;
    const finished = drag;
    drag = null;
    if (commit && Math.abs(finished.x1 - finished.x0) * view.scale > 5 && Math.abs(finished.y1 - finished.y0) * view.scale > 5) {
        manualBoxes.push({
            id: ++boxCounter,
            page: view.index,
            x0: Math.max(0, Math.min(finished.x0, finished.x1)),
            y0: Math.max(0, Math.min(finished.y0, finished.y1)),
            x1: Math.max(finished.x0, finished.x1),
            y1: Math.max(finished.y0, finished.y1)
        });
        renderLists();
        updateDocCounts();
    }
    drawView();
}

docCanvas.addEventListener('pointerup', () => endDrag(true));
docCanvas.addEventListener('pointercancel', () => endDrag(false));

/* Names in documents */

function drawDocNamesNote() {
    $('docNamesNote').hidden = !docOptions.has('names');
    if (!doc) return;
    const scanned = doc.namesScanned ? doc.pages.reduce((sum, page) => sum + page.entities.length, 0) : null;
    $('docNamesMsg').textContent = namesMessage(scanned);
    if (!docScan.disabled) docScan.innerHTML = scanLabel(doc.namesScanned);
}

docScan.addEventListener('click', async () => {
    if (!doc || docBusy) return;
    const current = doc;
    const offsets = [];
    let joined = '';
    for (const page of current.pages) {
        offsets.push(joined.length);
        joined += `${page.text}\n\n`;
    }
    if (!joined.trim()) {
        setStatus(docStatus, 'There is no text on these pages to scan.', 'error');
        return;
    }
    let call = null;
    setDocBusy(true, () => call?.cancel());
    call = scanNames(joined, { status: docStatus, progress: docProgress }, ({ done, total }) => {
        setStatus(docStatus, `Looking for names… part ${done} of ${total}`);
        setProgress(docProgress, done / total);
    });
    try {
        const entities = await call;
        if (doc !== current) return;
        current.pages.forEach((page, index) => {
            const start = offsets[index];
            const end = start + page.text.length;
            page.entities = entities
                .filter(entity => entity.start >= start && entity.end <= end)
                .map(entity => ({ ...entity, start: entity.start - start, end: entity.end - start }));
        });
        current.namesScanned = true;
        refreshDetections();
        setStatus(docStatus, `Scan finished: ${entities.length} names, organisations and places found. Check each page.`, 'ok');
    } catch (error) {
        if (error.cancelled) setStatus(docStatus, 'Stopped.');
        else setStatus(docStatus, `Could not scan for names: ${errorMessage(error)}`, 'error');
    } finally {
        setProgress(docProgress, null);
        setDocBusy(false);
        drawDocNamesNote();
    }
});

/* Export */

async function exportDocument() {
    if (!doc || docBusy) return;
    const current = doc;
    const style = docStyle.value;
    let cancelled = false;
    setDocBusy(true, () => { cancelled = true; });
    try {
        if (current.kind === 'image') {
            const page = current.pages[0];
            const out = document.createElement('canvas');
            out.width = page.canvas.width;
            out.height = page.canvas.height;
            paintRedacted(page.canvas, out, 1, boxesFor(0).redact, style);
            downloadBlob(await canvasToBlob(out, 'image/png'), `${baseName(current.name)}-redacted.png`);
            setStatus(docStatus, 'Downloaded a PNG with the selected areas covered. Camera data such as location is not copied into it. Look at the image once more before you share it.', 'ok');
            return;
        }
        const { PDFDocument } = await loadLib('pdfLib');
        const output = await PDFDocument.create();
        output.setProducer('PII redactor');
        output.setCreator('PII redactor');
        for (let index = 0; index < current.pages.length; index++) {
            if (cancelled) throw stopped();
            setStatus(docStatus, `Flattening page ${index + 1} of ${current.pages.length}…`);
            setProgress(docProgress, index / current.pages.length);
            const page = current.pages[index];
            const base = await renderPage(page, PDF_EXPORT_SCALE);
            const out = document.createElement('canvas');
            out.width = base.width;
            out.height = base.height;
            paintRedacted(base, out, PDF_EXPORT_SCALE, boxesFor(index).redact, style);
            const jpeg = new Uint8Array(await (await canvasToBlob(out, 'image/jpeg', 0.92)).arrayBuffer());
            const image = await output.embedJpg(jpeg);
            output.addPage([page.width, page.height]).drawImage(image, { x: 0, y: 0, width: page.width, height: page.height });
        }
        const bytes = await output.save();
        const blob = new Blob([bytes], { type: 'application/pdf' });
        setStatus(docStatus, 'Checking the new PDF for any remaining text…');
        const check = await extractPdfPages(blob);
        const leftover = check.reduce((sum, page) => sum + page.text.replace(/\s/g, '').length, 0);
        downloadBlob(blob, `${baseName(current.name)}-redacted.pdf`);
        setStatus(docStatus, leftover
            ? `Downloaded ${formatBytes(blob.size)}, but ${leftover} characters of text were found in it. Do not share this file.`
            : `Downloaded ${formatBytes(blob.size)}. Checked: the new PDF has ${check.length} image-only page${check.length === 1 ? '' : 's'} and no selectable text, so covered data cannot be copied out. Look through every page before you share it.`, leftover ? 'error' : 'ok');
    } catch (error) {
        setStatus(docStatus, error.cancelled ? 'Stopped.' : `Could not create the file: ${errorMessage(error)}`, error.cancelled ? '' : 'error');
    } finally {
        setProgress(docProgress, null);
        setDocBusy(false);
    }
}

docExport.addEventListener('click', exportDocument);
