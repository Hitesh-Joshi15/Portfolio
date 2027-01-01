import {
    initPage, loadLib, setupDropzone, baseName, downloadBlob, copyText, setStatus, setProgress, errorMessage
} from './common.js';

initPage();

const $ = id => document.getElementById(id);
const language = $('language');
const run = $('run');
const output = $('output');
const copy = $('copy');
const download = $('download');
const status = $('status');
const progress = $('progress');

let file = null;
let previewUrl = null;
let worker = null;
let workerLanguage = null;

const STAGES = {
    'loading tesseract core': 'Loading OCR engine…',
    'initializing tesseract': 'Starting OCR engine…',
    'loading language traineddata': 'Downloading language data…',
    'initializing api': 'Preparing…',
    'recognizing text': 'Reading text…'
};

function onLog(message) {
    const label = STAGES[message.status];
    if (!label) return;
    setStatus(status, message.status === 'recognizing text' ? `${label} ${Math.round(message.progress * 100)}%` : label);
    setProgress(progress, Number.isFinite(message.progress) ? message.progress : 0);
}

async function getWorker(lang) {
    if (worker && workerLanguage === lang) return worker;
    if (worker) await worker.terminate();
    worker = null;
    const Tesseract = await loadLib('tesseract');
    worker = await Tesseract.createWorker(lang, 1, { logger: onLog });
    workerLanguage = lang;
    return worker;
}

setupDropzone($('drop'), {
    paste: true,
    onFiles([selected]) {
        file = selected;
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = URL.createObjectURL(file);
        $('previewImage').src = previewUrl;
        $('preview').hidden = false;
        run.disabled = false;
        setStatus(status, `Ready: ${file.name || 'pasted image'}. Pick the language and press "Extract text".`);
    },
    onReject: () => setStatus(status, 'Please choose an image file. For PDFs, take a screenshot of the page first.', 'error')
});

run.addEventListener('click', async () => {
    if (!file) return;
    run.disabled = true;
    language.disabled = true;
    setStatus(status, 'Starting…');
    setProgress(progress, 0);
    try {
        const ocr = await getWorker(language.value);
        const { data } = await ocr.recognize(file);
        const text = data.text.trim();
        output.value = text;
        copy.disabled = download.disabled = !text;
        if (!text) {
            setStatus(status, 'No text found. Try a sharper, higher-contrast image or another language.', 'error');
        } else {
            const words = text.split(/\s+/).filter(Boolean).length;
            setStatus(status, `Found ${words} word${words === 1 ? '' : 's'} (confidence ${Math.round(data.confidence)}%).`, data.confidence >= 60 ? 'ok' : '');
        }
    } catch (error) {
        if (worker) await worker.terminate().catch(() => {});
        worker = null;
        setStatus(status, `OCR failed: ${errorMessage(error)}`, 'error');
    } finally {
        setProgress(progress, null);
        run.disabled = false;
        language.disabled = false;
    }
});

output.addEventListener('input', () => {
    copy.disabled = download.disabled = !output.value.trim();
});
copy.addEventListener('click', () => copyText(output.value, copy));
download.addEventListener('click', () => {
    const name = file?.name ? `${baseName(file.name)}.txt` : 'extracted-text.txt';
    downloadBlob(new Blob([output.value], { type: 'text/plain;charset=utf-8' }), name);
});
