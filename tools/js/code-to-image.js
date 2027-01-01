import { initPage, setStatus, downloadBlob, canvasToBlob, errorMessage } from './common.js';
import { LANGUAGES } from './code-to-image-tokenizer.js';
import { THEMES, BACKGROUNDS, LIMITS, buildModel, drawCanvas, toSvg, maxScale } from './code-to-image-render.js';

initPage();

const SAMPLES = {
    javascript: `async function fetchJson(url, retries = 3) {
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            const res = await fetch(url);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return await res.json();
        } catch (error) {
            if (attempt === retries) throw error;
        }
    }
}`,
    typescript: `interface User {
    id: number;
    name: string;
    email?: string;
}

export function greet(user: User): string {
    // Fall back to the name when there is no email
    return 'Hello, ' + (user.email ?? user.name) + '!';
}`,
    python: `from dataclasses import dataclass

@dataclass
class Point:
    x: float
    y: float

    def distance_to(self, other: "Point") -> float:
        return ((self.x - other.x) ** 2 + (self.y - other.y) ** 2) ** 0.5

print(Point(0, 0).distance_to(Point(3, 4)))  # 5.0`,
    html: `<!DOCTYPE html>
<html lang="en">
<head>
    <title>Hello</title>
    <style>
        h1 { color: #2563eb; }
    </style>
</head>
<body>
    <h1 class="title">Hello &amp; welcome</h1>
    <script>
        console.log('ready');
    </script>
</body>
</html>`,
    css: `:root {
    --accent: #2563eb;
}

.card:hover > .title {
    color: var(--accent);
    margin: 0 auto 1.5rem;
    transition: color 0.2s ease-in-out;
}

@media (max-width: 600px) {
    .card { padding: 12px; }
}`,
    json: `{
    "name": "code-to-image",
    "version": "1.0.0",
    "private": true,
    "scripts": { "build": "vite build" },
    "keywords": ["code", "image"],
    "license": null
}`,
    sql: `SELECT u.name, COUNT(o.id) AS orders
FROM users u
LEFT JOIN orders o ON o.user_id = u.id
WHERE u.created_at >= '2024-01-01' -- recent users
GROUP BY u.name
HAVING COUNT(o.id) > 5
ORDER BY orders DESC
LIMIT 10;`,
    bash: `#!/usr/bin/env bash
set -euo pipefail

for f in *.log; do
    echo "Compressing $f"
    gzip -9 "$f" || exit 1
done`,
    plain: 'Any text works here.\n\tTabs are expanded, long lines can wrap, and nothing is highlighted.'
};

const $ = (id) => document.getElementById(id);
const status = $('status');
const canvas = $('canvas');
const stage = $('stage');

let model = null;
let scheduled = false;

function swatches(container, name, items, selected, build) {
    for (const [value, item] of Object.entries(items)) {
        const label = document.createElement('label');
        label.className = 'cti-swatch';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = name;
        input.value = value;
        input.checked = value === selected;
        const chip = document.createElement('span');
        chip.className = 'cti-chip';
        build(chip, item, input, label);
        label.append(input, chip);
        container.append(label);
    }
}

for (const lang of LANGUAGES) $('language').add(new Option(lang.label, lang.id));

swatches($('themes'), 'theme', THEMES, 'midnight', (chip, theme) => {
    chip.style.background = theme.bg;
    chip.style.color = theme.fg;
    const sample = document.createElement('span');
    sample.textContent = 'Aa';
    sample.style.color = theme.keyword;
    chip.append(sample, theme.name);
});

const gradient = ({ stops }) => `linear-gradient(135deg, ${stops[0]}, ${stops[1]})`;
const backgroundItems = {
    ...BACKGROUNDS,
    solid: { name: 'Solid colour' },
    transparent: { name: 'Transparent' }
};
swatches($('backgrounds'), 'background', backgroundItems, 'sunset', (chip, item, input, label) => {
    chip.classList.add('cti-dot');
    input.setAttribute('aria-label', item.name);
    label.title = item.name;
    if (item.stops) chip.style.background = gradient(item);
    else if (input.value === 'solid') chip.id = 'solidChip';
    else chip.classList.add('cti-none');
});

const checked = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
const clampInt = (value, min, max, fallback) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

function readOptions() {
    return {
        theme: checked('theme'),
        background: checked('background'),
        solidColor: $('solidColor').value,
        chrome: $('chrome').value,
        title: $('winTitle').value,
        padding: Number($('padding').value),
        radius: Number($('radius').value),
        fontSize: Number($('fontSize').value),
        tabSize: Number($('tabSize').value),
        shadow: $('shadow').checked,
        lineNumbers: $('lineNumbers').checked,
        wrap: $('wrap').checked,
        wrapCols: clampInt($('wrapCols').value, 20, 200, 80)
    };
}

const fmt = (n) => Math.round(n).toLocaleString();

function describe(m, scale) {
    const parts = [`Image: ${fmt(m.width)} × ${fmt(m.height)} px`];
    const limit = maxScale(m);
    if (limit >= scale) parts.push(`PNG at ${scale}x: ${fmt(m.width * scale)} × ${fmt(m.height * scale)} px`);
    else if (limit >= 1) parts.push(`PNG at ${scale}x is too large for browsers, try ${Math.floor(limit)}x`);
    else parts.push('PNG is too large, so use SVG or shorten the code');
    let text = `${parts.join('. ')}.`;
    if (m.truncated) text += ` Only the first ${LIMITS.rows.toLocaleString()} lines or ${LIMITS.chars.toLocaleString()} characters are drawn.`;
    if (m.clippedLines) text += ` ${m.clippedLines.toLocaleString()} long ${m.clippedLines === 1 ? 'line was' : 'lines were'} cut. Turn on wrapping to keep them.`;
    return text;
}

function update() {
    scheduled = false;
    $('paddingVal').textContent = $('padding').value;
    $('radiusVal').textContent = $('radius').value;
    $('fontSizeVal').textContent = $('fontSize').value;
    $('wrapCols').disabled = !$('wrap').checked;
    $('solidChip').style.background = $('solidColor').value;

    const options = readOptions();
    model = buildModel($('code').value, $('language').value, options);
    const scale = Number($('scale').value);
    const empty = model.empty;

    canvas.hidden = empty;
    $('emptyMsg').hidden = !empty;
    stage.classList.toggle('t-checker', options.background === 'transparent');
    $('sizeInfo').textContent = empty ? '' : describe(model, scale);
    const pngOk = !empty && maxScale(model) >= scale;
    $('downloadPng').disabled = !pngOk;
    $('copyImage').disabled = !pngOk;
    $('downloadSvg').disabled = empty;
    if (empty) return;

    const limit = Math.min(window.devicePixelRatio || 1, 2, maxScale(model), Math.sqrt(LIMITS.previewArea / (model.width * model.height)));
    drawCanvas(canvas, model, limit);
    canvas.style.width = `${model.width}px`;
}

function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(update);
}

for (const el of document.querySelectorAll('.cti-style input, .cti-style select, #winTitle, #code, #scale')) {
    el.addEventListener('input', schedule);
}
$('wrapCols').addEventListener('change', () => {
    $('wrapCols').value = clampInt($('wrapCols').value, 20, 200, 80);
});

$('solidColor').addEventListener('input', () => {
    document.querySelector('input[name="background"][value="solid"]').checked = true;
});

let sampleLanguage = 'javascript';
$('language').value = sampleLanguage;
$('language').addEventListener('change', () => {
    // Swap an untouched example for the new language's example
    if ($('code').value === SAMPLES[sampleLanguage]) $('code').value = SAMPLES[$('language').value];
    sampleLanguage = $('language').value;
    schedule();
});

$('loadSample').addEventListener('click', () => {
    sampleLanguage = $('language').value;
    $('code').value = SAMPLES[sampleLanguage];
    setStatus(status, '');
    schedule();
});

$('clearCode').addEventListener('click', () => {
    $('code').value = '';
    setStatus(status, '');
    $('code').focus();
    schedule();
});

async function renderPng(scale) {
    const target = document.createElement('canvas');
    drawCanvas(target, model, scale);
    try {
        return await canvasToBlob(target, 'image/png');
    } finally {
        target.width = target.height = 0;
    }
}

const suffix = (scale) => (scale > 1 ? `@${scale}x` : '');

$('downloadPng').addEventListener('click', async () => {
    const scale = Number($('scale').value);
    try {
        downloadBlob(await renderPng(scale), `code-image${suffix(scale)}.png`);
        setStatus(status, `Saved a ${fmt(model.width * scale)} × ${fmt(model.height * scale)} px PNG.`, 'ok');
    } catch (error) {
        setStatus(status, `Could not create the PNG. ${errorMessage(error)}`, 'error');
    }
});

$('downloadSvg').addEventListener('click', () => {
    downloadBlob(new Blob([toSvg(model)], { type: 'image/svg+xml' }), 'code-image.svg');
    setStatus(status, 'Saved the SVG. Text stays selectable and sharp at any size.', 'ok');
});

$('copyImage').addEventListener('click', async () => {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        setStatus(status, 'This browser cannot copy images to the clipboard. Use Download PNG instead.', 'error');
        return;
    }
    try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': renderPng(Number($('scale').value)) })]);
        setStatus(status, 'Image copied to the clipboard.', 'ok');
    } catch (error) {
        setStatus(status, 'The browser did not allow copying the image. Use Download PNG instead.', 'error');
    }
});

$('code').value = SAMPLES.javascript;
update();
