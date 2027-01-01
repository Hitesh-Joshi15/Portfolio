import { initPage, loadLib, setStatus, downloadBlob, canvasToBlob, errorMessage } from './common.js';

initPage();

const $ = id => document.getElementById(id);
const value = id => $(id).value.trim();
const type = $('type');
const canvas = $('qr');
const status = $('status');

let current = null; // { qr, payload }
let qrLib = null;

// Wi-Fi QR format (ZXing): \ ; , : " must be backslash-escaped.
const escapeWifi = text => text.replace(/([\\;,:"])/g, '\\$1');
// vCard 3.0 text values: escape \ , ; and newlines.
const escapeVcard = text => text.replace(/([\\,;])/g, '\\$1').replace(/\r?\n/g, '\\n');

function normaliseUrl(url) {
    if (!url) return '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
    return /^[\w-]+(\.[\w-]+)+/.test(url) ? `https://${url}` : url;
}

function payload() {
    switch (type.value) {
        case 'url':
            return normaliseUrl(value('url'));
        case 'text':
            return $('text').value;
        case 'wifi': {
            const ssid = $('ssid').value;
            if (!ssid) return '';
            const security = $('security').value;
            const password = security === 'nopass' ? '' : `P:${escapeWifi($('wifiPassword').value)};`;
            return `WIFI:T:${security};S:${escapeWifi(ssid)};${password}${$('hidden').checked ? 'H:true;' : ''};`;
        }
        case 'vcard': {
            const first = value('firstName');
            const last = value('lastName');
            const fields = [
                ['ORG', value('org')], ['TITLE', value('title')], ['TEL;TYPE=CELL', value('vPhone')],
                ['EMAIL', value('vEmail')], ['URL', normaliseUrl(value('vUrl'))]
            ].filter(([, v]) => v);
            if (!first && !last && !fields.length) return '';
            return [
                'BEGIN:VCARD', 'VERSION:3.0',
                `N:${escapeVcard(last)};${escapeVcard(first)};;;`,
                `FN:${escapeVcard([first, last].filter(Boolean).join(' '))}`,
                ...fields.map(([key, v]) => `${key}:${escapeVcard(v)}`),
                'END:VCARD'
            ].join('\r\n');
        }
        case 'email': {
            const to = value('emailTo');
            if (!to) return '';
            const params = [['subject', value('emailSubject')], ['body', $('emailBody').value]]
                .filter(([, v]) => v)
                .map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
            return `mailto:${to}${params.length ? `?${params.join('&')}` : ''}`;
        }
        case 'phone': {
            const phone = value('phone').replace(/[^\d+]/g, '');
            return phone ? `tel:${phone}` : '';
        }
        case 'sms': {
            const phone = value('smsNumber').replace(/[^\d+]/g, '');
            return phone ? `SMSTO:${phone}:${$('smsBody').value}` : '';
        }
        default:
            return '';
    }
}

function luminance(hex) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function colourWarning() {
    const fg = luminance($('fg').value);
    const bg = luminance($('bg').value);
    if (fg > bg) return 'Warning: a light code on a dark background is not supported by many scanners.';
    if ((bg + 0.05) / (fg + 0.05) < 4) return 'Warning: the colors are low contrast, so the code may not scan reliably.';
    return '';
}

function draw(target, qr, cell) {
    const margin = Number($('margin').value);
    const count = qr.getModuleCount();
    const total = (count + margin * 2) * cell;
    target.width = total;
    target.height = total;
    const context = target.getContext('2d');
    context.fillStyle = $('bg').value;
    context.fillRect(0, 0, total, total);
    context.fillStyle = $('fg').value;
    for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) {
            if (qr.isDark(row, col)) context.fillRect((col + margin) * cell, (row + margin) * cell, cell, cell);
        }
    }
    return target;
}

function renderSvg(qr) {
    const margin = Number($('margin').value);
    const count = qr.getModuleCount();
    const total = count + margin * 2;
    let path = '';
    for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) {
            if (qr.isDark(row, col)) path += `M${col + margin} ${row + margin}h1v1h-1z`;
        }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">`
        + `<rect width="100%" height="100%" fill="${$('bg').value}"/>`
        + `<path d="${path}" fill="${$('fg').value}"/></svg>`;
}

function exportCanvas() {
    const margin = Number($('margin').value);
    const modules = current.qr.getModuleCount() + margin * 2;
    const cell = Math.max(1, Math.round(Number($('size').value) / modules));
    return draw(document.createElement('canvas'), current.qr, cell);
}

function setActionsEnabled(enabled) {
    for (const id of ['downloadPng', 'downloadSvg', 'copyImage']) $(id).disabled = !enabled;
}

async function render() {
    const data = payload();
    if (!data) {
        current = null;
        canvas.hidden = true;
        setActionsEnabled(false);
        setStatus(status, 'Fill in the details to create your QR code.');
        return;
    }
    try {
        qrLib ||= await loadLib('qrcode');
        qrLib.stringToBytes = text => Array.from(new TextEncoder().encode(text));
        const qr = qrLib(0, $('ecl').value);
        qr.addData(data, 'Byte');
        qr.make();
        current = { qr, payload: data };
        draw(canvas, qr, 8);
        canvas.hidden = false;
        setActionsEnabled(true);
        const warning = colourWarning();
        const bytes = new TextEncoder().encode(data).length;
        setStatus(status, warning || `${qr.getModuleCount()}×${qr.getModuleCount()} modules · ${bytes} bytes encoded`, warning ? 'error' : '');
    } catch (error) {
        current = null;
        canvas.hidden = true;
        setActionsEnabled(false);
        const message = errorMessage(error);
        setStatus(status, /overflow/i.test(message)
            ? 'Too much data for a QR code. Shorten the text or choose a lower error correction level.'
            : `Could not create the QR code: ${message}`, 'error');
    }
}

let timer = 0;
const scheduleRender = () => {
    clearTimeout(timer);
    timer = setTimeout(render, 120);
};

type.addEventListener('change', () => {
    for (const group of document.querySelectorAll('[data-type]')) group.hidden = group.dataset.type !== type.value;
    render();
});
document.querySelector('.t-main').addEventListener('input', scheduleRender);
document.querySelector('.t-main').addEventListener('change', (event) => {
    if (event.target !== type) scheduleRender();
});

const fileName = () => `qr-${type.value}`;

$('downloadPng').addEventListener('click', async () => {
    if (!current) return;
    downloadBlob(await canvasToBlob(exportCanvas(), 'image/png'), `${fileName()}.png`);
});

$('downloadSvg').addEventListener('click', () => {
    if (!current) return;
    downloadBlob(new Blob([renderSvg(current.qr)], { type: 'image/svg+xml' }), `${fileName()}.svg`);
});

$('copyImage').addEventListener('click', async (event) => {
    if (!current) return;
    const button = event.currentTarget;
    try {
        const blob = await canvasToBlob(exportCanvas(), 'image/png');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        const label = button.innerHTML;
        button.textContent = 'Copied!';
        setTimeout(() => { button.innerHTML = label; }, 1400);
    } catch {
        setStatus(status, 'Your browser blocked copying images. Use Download PNG instead.', 'error');
    }
});

render();
