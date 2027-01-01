// Shared helpers for the browser tools. Everything here runs client-side;
// libraries are pinned and loaded only when a tool needs them.

export const LIBS = {
    pdfLib: {
        src: 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js',
        integrity: 'sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI',
        global: 'PDFLib'
    },
    fflate: {
        src: 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js',
        integrity: 'sha384-DT0Ls0mO7JmjTnT+oBuMhEJzYJO1zUqzuuMXNdnOmOQRIpN2BgSjvBV/j50NngIT',
        global: 'fflate'
    },
    tesseract: {
        src: 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js',
        integrity: 'sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM',
        global: 'Tesseract'
    },
    qrcode: {
        src: 'https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.js',
        integrity: 'sha384-e9EFD6BGC90bkW9aDV5xbbBfzwN7G8YImHao2lfLVKV/hPB0E0go+H3I64h7oHtA',
        global: 'qrcode'
    },
    sqlFormatter: {
        src: 'https://cdn.jsdelivr.net/npm/sql-formatter@15.10.1/dist/sql-formatter.min.js',
        integrity: 'sha384-xhlRzNcM3bWskN9iXLgCYlAkgSKs5gHOcARcyvGT/aNfH0pE9asLZwUaui8zS8dH',
        global: 'sqlFormatter'
    }
};

export const PDFJS_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
export const PDFJS_WORKER_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';

const scriptLoads = new Map();

export function loadLib(name) {
    const lib = LIBS[name];
    if (window[lib.global]) return Promise.resolve(window[lib.global]);
    if (scriptLoads.has(name)) return scriptLoads.get(name);
    const pending = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = lib.src;
        script.integrity = lib.integrity;
        script.crossOrigin = 'anonymous';
        script.onload = () => window[lib.global]
            ? resolve(window[lib.global])
            : reject(new Error(`${name} loaded but is unavailable`));
        script.onerror = () => {
            script.remove();
            scriptLoads.delete(name);
            reject(new Error(`Could not download ${name}. Check your connection and try again.`));
        };
        document.head.append(script);
    });
    scriptLoads.set(name, pending);
    return pending;
}

let pdfjsPromise = null;

export function loadPdfJs() {
    pdfjsPromise ??= import(PDFJS_URL).then((pdfjs) => {
        pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
        return pdfjs;
    }).catch((error) => {
        pdfjsPromise = null;
        throw error;
    });
    return pdfjsPromise;
}

/* ---------- Page chrome ---------- */

function applyThemeIcon(button) {
    const dark = document.documentElement.dataset.theme === 'dark';
    button.innerHTML = `<i class="fas ${dark ? 'fa-sun' : 'fa-moon'}" aria-hidden="true"></i>`;
    button.setAttribute('aria-label', dark ? 'Switch to Formal view' : 'Switch to Creative view');
    button.title = button.getAttribute('aria-label');
}

export function initPage() {
    import('../../chat-widget.js').catch(() => {});
    const toggle = document.getElementById('themeToggle');
    if (!toggle) return;
    applyThemeIcon(toggle);
    toggle.addEventListener('click', () => {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem('theme', next); } catch { /* storage may be blocked */ }
        applyThemeIcon(toggle);
    });
}

/* ---------- Formatting / status ---------- */

export function formatBytes(bytes) {
    if (!Number.isFinite(bytes)) return '–';
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB'];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return `${value.toFixed(value < 10 ? 2 : 1)} ${units[unit]}`;
}

export function savingText(before, after) {
    const change = (1 - after / before) * 100;
    if (change >= 0.5) return { text: `${Math.round(change)}% smaller`, good: true };
    if (change <= -0.5) return { text: `${Math.round(-change)}% larger`, good: false };
    return { text: 'about the same size', good: false };
}

export function setStatus(element, message, kind = '') {
    element.textContent = message;
    element.classList.toggle('error', kind === 'error');
    element.classList.toggle('ok', kind === 'ok');
}

export function setProgress(bar, fraction) {
    const inner = bar.firstElementChild;
    bar.hidden = fraction == null;
    if (fraction != null) inner.style.width = `${Math.max(0, Math.min(1, fraction)) * 100}%`;
}

export function errorMessage(error) {
    return error?.message || String(error);
}

/* ---------- Files ---------- */

export function baseName(name) {
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(0, dot) : name;
}

export function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function zipFiles(files) {
    const fflate = await loadLib('fflate');
    const used = new Set();
    const entries = {};
    for (const { name, data } of files) {
        let unique = name;
        for (let n = 2; used.has(unique); n++) unique = `${baseName(name)} (${n})${name.slice(baseName(name).length)}`;
        used.add(unique);
        // Already-compressed formats (images, PDFs) don't benefit from deflate.
        entries[unique] = [data, { level: 0 }];
    }
    return new Blob([fflate.zipSync(entries)], { type: 'application/zip' });
}

function acceptsFile(file, accept) {
    if (!accept) return true;
    return accept.split(',').map(rule => rule.trim().toLowerCase()).some((rule) => {
        if (rule.startsWith('.')) return file.name.toLowerCase().endsWith(rule);
        if (rule.endsWith('/*')) return file.type.startsWith(rule.slice(0, -1));
        return file.type === rule;
    });
}

// Wires a .t-drop element (containing an <input type="file">) for click, drag-and-drop
// and, optionally, clipboard paste. Rejected files are reported through onReject.
export function setupDropzone(zone, { onFiles, onReject, paste = false }) {
    const input = zone.querySelector('input[type="file"]');
    const accept = input.getAttribute('accept') || '';
    const deliver = (list) => {
        const files = Array.from(list || []);
        const good = files.filter(file => acceptsFile(file, accept));
        const bad = files.filter(file => !good.includes(file));
        if (bad.length) onReject?.(bad);
        if (good.length) onFiles(input.multiple ? good : good.slice(0, 1));
    };
    input.addEventListener('change', () => {
        deliver(input.files);
        input.value = '';
    });
    zone.addEventListener('dragover', (event) => {
        event.preventDefault();
        zone.classList.add('is-over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
    zone.addEventListener('drop', (event) => {
        event.preventDefault();
        zone.classList.remove('is-over');
        deliver(event.dataTransfer.files);
    });
    if (paste) {
        document.addEventListener('paste', (event) => {
            const files = Array.from(event.clipboardData?.files || []);
            if (files.length) deliver(files);
        });
    }
}

/* ---------- Images ---------- */

export async function decodeImage(file) {
    try {
        return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
        // Fallback for formats createImageBitmap rejects in some browsers (e.g. SVG).
        const url = URL.createObjectURL(file);
        try {
            const image = new Image();
            image.decoding = 'async';
            image.src = url;
            await image.decode();
            return image;
        } catch {
            throw new Error(`${file.name} could not be read as an image in this browser.`);
        } finally {
            URL.revokeObjectURL(url);
        }
    }
}

export function imageSize(image) {
    return {
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height
    };
}

export function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('This browser could not encode the image.'));
        }, type, quality);
    });
}

export function hasTransparency(context, width, height) {
    // Sample a downscaled copy so large photos stay fast.
    const scale = Math.min(1, 256 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const probe = document.createElement('canvas');
    probe.width = w;
    probe.height = h;
    const probeContext = probe.getContext('2d', { willReadFrequently: true });
    probeContext.drawImage(context.canvas, 0, 0, w, h);
    const { data } = probeContext.getImageData(0, 0, w, h);
    for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
    return false;
}

const encoderSupport = new Map();

export async function supportsEncoding(type) {
    if (encoderSupport.has(type)) return encoderSupport.get(type);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2;
    const supported = await new Promise(resolve => canvas.toBlob(blob => resolve(blob?.type === type), type));
    encoderSupport.set(type, supported);
    return supported;
}

export function extensionFor(type) {
    return { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' }[type] || 'img';
}

/* ---------- Tabs ---------- */

export function setupTabs(tablist, onChange) {
    const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
    const select = (tab, focus = false) => {
        for (const other of tabs) {
            const selected = other === tab;
            other.setAttribute('aria-selected', String(selected));
            other.tabIndex = selected ? 0 : -1;
            document.getElementById(other.getAttribute('aria-controls')).hidden = !selected;
        }
        if (focus) tab.focus();
        onChange?.(tab);
    };
    tablist.addEventListener('click', (event) => {
        const tab = event.target.closest('[role="tab"]');
        if (tab) select(tab);
    });
    tablist.addEventListener('keydown', (event) => {
        const index = tabs.indexOf(document.activeElement);
        if (index < 0) return;
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (step) {
            event.preventDefault();
            select(tabs[(index + step + tabs.length) % tabs.length], true);
        } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            select(tabs[event.key === 'Home' ? 0 : tabs.length - 1], true);
        }
    });
    return select;
}

/* ---------- Ordered file list (merge / images to PDF) ---------- */

function iconButton(icon, label, onClick, extraClass = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `t-btn small ${extraClass}`.trim();
    button.setAttribute('aria-label', label);
    button.title = label;
    button.innerHTML = `<i class="fas ${icon}" aria-hidden="true"></i>`;
    button.addEventListener('click', onClick);
    return button;
}

// items: array mutated in place. describe(item) -> { name, meta, thumb?, error? }.
export function renderOrderedList(listElement, items, describe, onChange) {
    listElement.replaceChildren(...items.map((item, index) => {
        const info = describe(item);
        const li = document.createElement('li');
        li.className = 't-item';
        if (info.thumb) {
            const img = document.createElement('img');
            img.src = info.thumb;
            img.alt = '';
            img.loading = 'lazy';
            li.append(img);
        } else {
            const icon = document.createElement('div');
            icon.className = 't-thumb';
            icon.innerHTML = '<i class="fas fa-file-pdf" aria-hidden="true"></i>';
            li.append(icon);
        }
        const main = document.createElement('div');
        main.className = 't-item-main';
        const name = document.createElement('div');
        name.className = 't-item-name';
        name.textContent = `${index + 1}. ${info.name}`;
        name.title = info.name;
        const meta = document.createElement('div');
        meta.className = 't-item-meta';
        if (info.error) {
            const bad = document.createElement('span');
            bad.className = 't-bad';
            bad.textContent = info.error;
            meta.append(bad);
        } else {
            meta.textContent = info.meta;
        }
        main.append(name, meta);

        const move = (to) => {
            items.splice(to, 0, items.splice(index, 1)[0]);
            onChange();
        };
        const actions = document.createElement('div');
        actions.className = 't-item-actions';
        const up = iconButton('fa-arrow-up', `Move ${info.name} up`, () => move(index - 1));
        up.disabled = index === 0;
        const down = iconButton('fa-arrow-down', `Move ${info.name} down`, () => move(index + 1));
        down.disabled = index === items.length - 1;
        const remove = iconButton('fa-xmark', `Remove ${info.name}`, () => {
            const [removed] = items.splice(index, 1);
            if (removed?.thumb) URL.revokeObjectURL(removed.thumb);
            onChange();
        }, 'danger');
        actions.append(up, down, remove);
        li.append(main, actions);
        return li;
    }));
}

/* ---------- Clipboard ---------- */

export async function copyText(text, button) {
    try {
        await navigator.clipboard.writeText(text);
    } catch {
        const area = document.createElement('textarea');
        area.value = text;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.append(area);
        area.select();
        document.execCommand('copy');
        area.remove();
    }
    if (button) {
        const label = button.innerHTML;
        button.textContent = 'Copied!';
        setTimeout(() => { button.innerHTML = label; }, 1400);
    }
}

/* ---------- Device capability (AI tools) ---------- */

export async function webGpuInfo() {
    try {
        if (!navigator.gpu) return { available: false, f16: false };
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) return { available: false, f16: false };
        return { available: true, f16: adapter.features.has('shader-f16') };
    } catch {
        return { available: false, f16: false };
    }
}
