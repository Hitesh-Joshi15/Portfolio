import { initPage, setStatus, copyText, decodeImage, imageSize, setupDropzone, setupTabs } from './common.js';
import { classify } from './qr-scanner-parse.js';

initPage();

const JSQR_URL = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
const JSQR_INTEGRITY = 'sha384-b5Ya4Bq3qCyz39m2ISh+4DxjAIljdeFwK/BsXLuj9gugaNwAcj/ia15fxNZL9Nlx';
const IMAGE_SCAN_LIMITS = [1600, 800];
const FRAME_LIMIT = 960;
const FRAME_INTERVAL_MS = 120;
const MAX_HISTORY = 20;
const MASK = '••••••••';

const $ = id => document.getElementById(id);
const statusEl = $('status');
const video = $('video');
const cameraBox = $('cameraBox');
const startButton = $('startCamera');
const stopButton = $('stopCamera');
const resultCard = $('resultCard');
const fieldList = $('resultFields');
const rawBox = $('rawBox');
const copyButton = $('copyBtn');
const openLink = $('openLink');
const historyCard = $('historyCard');
const historyList = $('historyList');

const scans = [];
let current = null;
let stream = null;
let cameraSession = 0;
let imageSession = 0;

/* ---------- Decoder engines ---------- */

let nativePromise = null;
let jsQrPromise = null;

function getNativeDetector() {
    nativePromise ??= (async () => {
        try {
            if (window.BarcodeDetector && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
                return new BarcodeDetector({ formats: ['qr_code'] });
            }
        } catch { /* jsQR is used instead */ }
        return null;
    })();
    return nativePromise;
}

function loadJsQr() {
    jsQrPromise ??= new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = JSQR_URL;
        script.integrity = JSQR_INTEGRITY;
        script.crossOrigin = 'anonymous';
        script.onload = () => resolve(window.jsQR);
        script.onerror = () => {
            script.remove();
            jsQrPromise = null;
            reject(new Error('Could not download the QR decoder. Check your connection and try again.'));
        };
        document.head.append(script);
    });
    return jsQrPromise;
}

async function prepareEngine() {
    if (await getNativeDetector()) return;
    setStatus(statusEl, 'Loading the QR decoder…');
    await loadJsQr();
}

// "thorough" also tries inverted codes and falls back to jsQR when the native detector finds nothing.
async function scanCanvas(canvas, thorough) {
    const native = await getNativeDetector();
    if (native) {
        try {
            const found = (await native.detect(canvas)).map(code => code.rawValue).filter(Boolean);
            if (found.length) return found;
        } catch { /* try jsQR below */ }
        if (!thorough) return [];
    }
    let jsQR;
    try {
        jsQR = await loadJsQr();
    } catch (error) {
        if (native) return [];
        throw error;
    }
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height);
    const code = jsQR(pixels.data, width, height, { inversionAttempts: thorough ? 'attemptBoth' : 'dontInvert' });
    return code?.data ? [code.data] : [];
}

/* ---------- Result display ---------- */

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function secretValue(value) {
    const wrap = el('div', 'qs-secret');
    const shown = el('code', '', MASK);
    const toggle = el('button', 't-btn small', 'Show');
    toggle.type = 'button';
    toggle.setAttribute('aria-label', 'Show password');
    let visible = false;
    toggle.addEventListener('click', () => {
        visible = !visible;
        shown.textContent = visible ? value : MASK;
        toggle.textContent = visible ? 'Hide' : 'Show';
        toggle.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
    });
    wrap.append(shown, toggle);
    return wrap;
}

function fieldRows({ label, value, secret }) {
    const detail = el('dd');
    if (secret) detail.append(secretValue(value));
    else detail.textContent = value;
    return [el('dt', '', label), detail];
}

function setButtonLabel(button, icon, label) {
    const glyph = el('i', `fas ${icon}`);
    glyph.setAttribute('aria-hidden', 'true');
    button.replaceChildren(glyph, ` ${label}`);
}

function render(result) {
    current = result;
    $('resultType').textContent = result.type;
    $('resultWarning').hidden = !result.warning;
    $('warningText').textContent = result.warning || '';
    fieldList.replaceChildren(...result.fields.flatMap(fieldRows));
    fieldList.hidden = !result.fields.length;
    rawBox.hidden = Boolean(result.hideRaw);
    rawBox.open = Boolean(result.rawOpen);
    $('rawText').textContent = result.raw;
    setButtonLabel(copyButton, 'fa-copy', result.copyLabel);
    if (result.link) openLink.href = result.link;
    else openLink.removeAttribute('href');
    openLink.hidden = !result.link;
    resultCard.hidden = false;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    resultCard.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
}

function historyItem(scan) {
    const item = el('li', 't-item');
    const main = el('div', 't-item-main');
    const time = scan.time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    main.append(el('div', 't-item-name', scan.summary), el('div', 't-item-meta', `${scan.type} · ${time}`));
    const view = el('button', 't-btn small', 'View');
    view.type = 'button';
    view.setAttribute('aria-label', `Show result: ${scan.summary}`);
    view.addEventListener('click', () => render(scan));
    const actions = el('div', 't-item-actions');
    actions.append(view);
    item.append(main, actions);
    return item;
}

function renderHistory() {
    historyCard.hidden = !scans.length;
    historyList.replaceChildren(...scans.map(historyItem));
}

function remember(result) {
    const index = scans.findIndex(scan => scan.raw === result.raw);
    if (index >= 0) scans.splice(index, 1);
    scans.unshift({ ...result, time: new Date() });
    scans.length = Math.min(scans.length, MAX_HISTORY);
}

function showCodes(values) {
    const results = [...new Set(values)].map(classify);
    results.slice().reverse().forEach(remember);
    renderHistory();
    render(results[0]);
    setStatus(statusEl, results.length > 1
        ? `Found ${results.length} QR codes. Showing the first; the others are in the history.`
        : `QR code read: ${results[0].type}.`, 'ok');
}

copyButton.addEventListener('click', () => copyText(current.copyText, copyButton));

$('clearHistory').addEventListener('click', () => {
    scans.length = 0;
    renderHistory();
    setStatus(statusEl, 'Scan history cleared.');
});

/* ---------- Camera ---------- */

function cameraErrorMessage(error) {
    switch (error?.name) {
        case 'NotAllowedError':
        case 'SecurityError':
        case 'PermissionDeniedError':
            return 'Camera permission was denied. Allow camera access for this site in your browser settings and try again, or use the Image tab.';
        case 'NotFoundError':
        case 'DevicesNotFoundError':
        case 'OverconstrainedError':
            return 'No camera was found on this device. Use the Image tab to scan a photo or screenshot instead.';
        case 'NotReadableError':
        case 'AbortError':
            return 'The camera could not be opened. Another app or tab may be using it; close it and try again.';
        default:
            return `The camera could not be started${error?.name ? ` (${error.name})` : ''}. Use the Image tab instead.`;
    }
}

function stopCamera() {
    cameraSession++;
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
    cameraBox.hidden = true;
    startButton.disabled = false;
    stopButton.disabled = true;
}

function scanFrames(session) {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    let last = 0;
    const tick = async (now) => {
        if (session !== cameraSession) return;
        if (now - last >= FRAME_INTERVAL_MS && video.videoWidth) {
            last = now;
            const scale = Math.min(1, FRAME_LIMIT / Math.max(video.videoWidth, video.videoHeight));
            canvas.width = Math.round(video.videoWidth * scale);
            canvas.height = Math.round(video.videoHeight * scale);
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            try {
                const found = await scanCanvas(canvas, false);
                if (session !== cameraSession) return;
                if (found.length) {
                    stopCamera();
                    showCodes(found);
                    return;
                }
            } catch (error) {
                if (session === cameraSession) {
                    stopCamera();
                    setStatus(statusEl, error.message, 'error');
                }
                return;
            }
        }
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}

async function startCamera() {
    if (stream) return;
    if (!window.isSecureContext) {
        setStatus(statusEl, 'The camera only works on secure (https) pages. Open this page over https, or use the Image tab.', 'error');
        return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
        setStatus(statusEl, 'This browser does not offer camera access to web pages. Use the Image tab instead.', 'error');
        return;
    }
    const session = ++cameraSession;
    startButton.disabled = true;
    setStatus(statusEl, 'Waiting for camera permission…');
    let media;
    try {
        media = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false
        });
    } catch (error) {
        if (session === cameraSession) {
            startButton.disabled = false;
            setStatus(statusEl, cameraErrorMessage(error), 'error');
        }
        return;
    }
    if (session !== cameraSession) {
        media.getTracks().forEach(track => track.stop());
        return;
    }
    stream = media;
    video.srcObject = media;
    cameraBox.hidden = false;
    stopButton.disabled = false;
    try {
        await video.play();
        await prepareEngine();
    } catch (error) {
        if (session === cameraSession) {
            stopCamera();
            setStatus(statusEl, error.message || cameraErrorMessage(error), 'error');
        }
        return;
    }
    if (session !== cameraSession) return;
    setStatus(statusEl, 'Scanning… hold a QR code inside the frame.');
    scanFrames(session);
}

startButton.addEventListener('click', startCamera);
stopButton.addEventListener('click', () => {
    stopCamera();
    setStatus(statusEl, 'Camera stopped.');
});
document.addEventListener('visibilitychange', () => {
    if (document.hidden && stream) {
        stopCamera();
        setStatus(statusEl, 'Camera stopped because the tab was hidden.');
    }
});
addEventListener('pagehide', stopCamera);

/* ---------- Image ---------- */

async function scanImage(file) {
    const session = ++imageSession;
    setStatus(statusEl, 'Looking for a QR code…');
    let image;
    try {
        image = await decodeImage(file);
    } catch {
        setStatus(statusEl, 'That file could not be read as an image.', 'error');
        return;
    }
    const { width, height } = imageSize(image);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const tried = new Set();
    let found = [];
    try {
        for (const limit of IMAGE_SCAN_LIMITS) {
            const scale = Math.min(1, limit / Math.max(width, height));
            if (tried.has(scale)) continue;
            tried.add(scale);
            const drawWidth = Math.max(1, Math.round(width * scale));
            const drawHeight = Math.max(1, Math.round(height * scale));
            // A white border gives codes that touch the image edge the quiet zone they need.
            const margin = Math.round(Math.max(drawWidth, drawHeight) * 0.05);
            canvas.width = drawWidth + margin * 2;
            canvas.height = drawHeight + margin * 2;
            context.fillStyle = '#fff';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(image, margin, margin, drawWidth, drawHeight);
            found = await scanCanvas(canvas, true);
            if (found.length) break;
        }
    } catch (error) {
        if (session === imageSession) setStatus(statusEl, error.message, 'error');
        return;
    } finally {
        image.close?.();
    }
    if (session !== imageSession) return;
    if (found.length) showCodes(found);
    else setStatus(statusEl, 'No QR code was found. Try a sharper, closer or better-lit picture, or crop the image to the code.', 'error');
}

/* ---------- Wiring ---------- */

const selectTab = setupTabs($('tabs'), () => {
    stopCamera();
    setStatus(statusEl, '');
});

setupDropzone($('drop'), {
    paste: true,
    onFiles: ([file]) => {
        selectTab($('tab-image'));
        scanImage(file);
    },
    onReject: () => setStatus(statusEl, 'Please choose an image file (PNG, JPEG, WebP or similar).', 'error')
});
