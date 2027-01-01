import { initPage, setStatus, copyText, downloadBlob, baseName, formatBytes, setupDropzone } from './common.js';
import { renderMarkdown } from './markdown-preview-render.js';

initPage();

const MAX_RENDER = 1000000;
const MAX_FILE = 2 * 1024 * 1024;

const SAMPLE = [
    '# Markdown preview',
    '',
    'Write on the left, read on the right. Everything is rendered in your browser.',
    '',
    '## Text styles',
    '',
    '**Bold**, *italic*, ~~strikethrough~~ and `inline code`. Visit https://example.com or follow [a link](https://example.com "Example").',
    '',
    '> Blockquotes work too.',
    '',
    '## Lists',
    '',
    '- Bullet one',
    '- Bullet two',
    '  - A nested item',
    '',
    '1. First',
    '2. Second',
    '',
    '- [x] A finished task',
    '- [ ] A task still to do',
    '',
    '## Code',
    '',
    '```js',
    'function greet(name) {',
    '    return `Hello, ${name}!`;',
    '}',
    '```',
    '',
    '## Table',
    '',
    '| Tool | Runs in | Uploads |',
    '|:-----|:-------:|--------:|',
    '| Markdown preview | Browser | None |',
    '| Text diff | Browser | None |',
    '',
    '## Image',
    '',
    '![Site icon](../images/favicon-32.png)',
    '',
    'Raw HTML such as <script>alert(1)</script> is shown as plain text and never runs.',
].join('\n');

const EXPORT_CSS = 'body{font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1f2933}'
    + 'img{max-width:100%}pre,code{font-family:ui-monospace,Menlo,Consolas,monospace}pre{padding:.8rem;overflow:auto;background:#f3f4f6;border-radius:6px}'
    + 'code{padding:.1em .3em;background:#f3f4f6;border-radius:4px}pre code{padding:0;background:none}'
    + 'blockquote{margin-left:0;padding-left:1rem;border-left:4px solid #d1d5db;color:#4b5563}'
    + 'table{border-collapse:collapse}th,td{padding:.4rem .7rem;border:1px solid #d1d5db}.task-list-item{list-style:none}';

const $ = (id) => document.getElementById(id);
const editor = $('editor');
const preview = $('preview');
const work = $('work');
const counts = $('counts');
const notice = $('notice');
const status = $('status');
const copyHtmlButton = $('copyHtml');
const downloadMdButton = $('downloadMd');
const downloadHtmlButton = $('downloadHtml');
const fmt = (n) => n.toLocaleString('en-US');

let fileName = 'document';
let timer = 0;
let lastMs = 0;

/* ---------- Rendering ---------- */

function currentSource() {
    const text = editor.value;
    if (text.length <= MAX_RENDER) return { source: text, truncated: false };
    const cut = text.lastIndexOf('\n', MAX_RENDER) + 1;
    return { source: text.slice(0, cut || MAX_RENDER), truncated: true };
}

function countWords(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let text = '';
    let lastBlock = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const block = node.parentElement.closest('p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote');
        if (block !== lastBlock) text += ' ';
        lastBlock = block;
        text += node.data;
    }
    return (text.match(/\S+/g) || []).length;
}

function updateCounts() {
    const words = countWords(preview);
    const chars = editor.value.length;
    const minutes = Math.max(1, Math.round(words / 200));
    counts.textContent = `${fmt(words)} ${words === 1 ? 'word' : 'words'}, ${fmt(chars)} ${chars === 1 ? 'character' : 'characters'}${words ? `, about ${minutes} min read` : ''}`;
    const empty = !editor.value.trim();
    copyHtmlButton.disabled = empty;
    downloadMdButton.disabled = empty;
    downloadHtmlButton.disabled = empty;
}

function render() {
    clearTimeout(timer);
    const started = performance.now();
    const { source, truncated } = currentSource();
    try {
        preview.replaceChildren(renderMarkdown(source));
    } catch (error) {
        setStatus(status, `The preview could not be updated: ${error.message}`, 'error');
        return;
    }
    for (const scroller of preview.querySelectorAll('pre, table')) scroller.tabIndex = 0;
    notice.hidden = !truncated;
    lastMs = performance.now() - started;
    updateCounts();
}

function schedule() {
    clearTimeout(timer);
    timer = setTimeout(render, Math.min(1000, Math.max(120, lastMs * 2)));
}

/* ---------- Export ---------- */

function exportHtml() {
    const box = document.createElement('div');
    box.append(renderMarkdown(currentSource().source));
    return {
        title: box.querySelector('h1, h2, h3')?.textContent.trim() || fileName,
        html: box.innerHTML.replace(/(<\/(?:p|h[1-6]|ul|ol|pre|blockquote|table)>|<hr>)(?=<)/g, '$1\n'),
    };
}

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

copyHtmlButton.addEventListener('click', async () => {
    await copyText(exportHtml().html, copyHtmlButton);
    setStatus(status, 'HTML copied to the clipboard.', 'ok');
});

downloadMdButton.addEventListener('click', () => {
    downloadBlob(new Blob([editor.value], { type: 'text/markdown;charset=utf-8' }), `${fileName}.md`);
    setStatus(status, `Downloaded ${fileName}.md.`, 'ok');
});

downloadHtmlButton.addEventListener('click', () => {
    const { title, html } = exportHtml();
    const page = `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n<style>${EXPORT_CSS}</style>\n</head>\n<body>\n${html}\n</body>\n</html>\n`;
    downloadBlob(new Blob([page], { type: 'text/html;charset=utf-8' }), `${fileName}.html`);
    setStatus(status, `Downloaded ${fileName}.html.`, 'ok');
});

/* ---------- Editing helpers ---------- */

function replaceRange(start, end, text, selectFrom, selectTo) {
    editor.focus();
    editor.setSelectionRange(start, end);
    let done = false;
    try {
        done = document.execCommand('insertText', false, text);
    } catch { /* execCommand is not available everywhere */ }
    if (!done) {
        editor.setRangeText(text, start, end, 'end');
        editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
    editor.setSelectionRange(selectFrom, selectTo);
}

function lineBounds() {
    const { value, selectionStart: from, selectionEnd: to } = editor;
    const start = from === 0 ? 0 : value.lastIndexOf('\n', from - 1) + 1;
    const last = to > from && value[to - 1] === '\n' ? to - 1 : to;
    const end = value.indexOf('\n', last);
    return [start, end < 0 ? value.length : end];
}

function wrap(before, after, placeholder) {
    const { value, selectionStart: s, selectionEnd: e } = editor;
    const selected = value.slice(s, e);
    if (s >= before.length && value.startsWith(before, s - before.length) && value.startsWith(after, e)) {
        replaceRange(s - before.length, e + after.length, selected, s - before.length, s - before.length + selected.length);
        return;
    }
    const text = selected || placeholder;
    replaceRange(s, e, before + text + after, s + before.length, s + before.length + text.length);
}

const actions = {
    bold: () => wrap('**', '**', 'bold text'),
    italic: () => wrap('_', '_', 'italic text'),
    heading() {
        const [start, end] = lineBounds();
        const line = editor.value.slice(start, end);
        const level = /^(#{1,6}) /.exec(line)?.[1].length ?? 0;
        const next = level >= 3 ? 0 : level + 1;
        const text = (next ? `${'#'.repeat(next)} ` : '') + line.replace(/^#{1,6} /, '');
        replaceRange(start, end, text, start + text.length, start + text.length);
    },
    list() {
        const [start, end] = lineBounds();
        const lines = editor.value.slice(start, end).split('\n');
        const marked = lines.every((line) => !line.trim() || line.startsWith('- '));
        const text = lines.map((line) => (marked ? line.replace(/^- /, '') : line.trim() ? `- ${line}` : line)).join('\n');
        replaceRange(start, end, text, start, start + text.length);
    },
    link() {
        const { value, selectionStart: s, selectionEnd: e } = editor;
        const selected = value.slice(s, e);
        if (/^https?:\/\/\S+$/.test(selected)) {
            replaceRange(s, e, `[link text](${selected})`, s + 1, s + 10);
            return;
        }
        const label = selected || 'link text';
        replaceRange(s, e, `[${label}](https://)`, s + label.length + 3, s + label.length + 11);
    },
    code() {
        const { value, selectionStart: s, selectionEnd: e } = editor;
        const selected = value.slice(s, e);
        if (!selected.includes('\n')) {
            wrap('`', '`', 'code');
            return;
        }
        const lead = s === 0 || value[s - 1] === '\n' ? '' : '\n';
        replaceRange(s, e, `${lead}\`\`\`\n${selected}\n\`\`\``, s + lead.length + 4, s + lead.length + 4 + selected.length);
    },
};

document.querySelectorAll('[data-action]').forEach((button) => button.addEventListener('click', () => actions[button.dataset.action]()));

editor.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    const action = { b: 'bold', i: 'italic', k: 'link' }[event.key.toLowerCase()];
    if (!action) return;
    event.preventDefault();
    actions[action]();
});

editor.addEventListener('input', schedule);

/* ---------- View modes ---------- */

const chips = document.querySelectorAll('[data-view]');
chips.forEach((chip) => chip.addEventListener('click', () => {
    work.dataset.mode = chip.dataset.view;
    chips.forEach((other) => other.setAttribute('aria-pressed', String(other === chip)));
}));

/* ---------- Files and buttons ---------- */

async function loadFile(file) {
    if (file.size > MAX_FILE) {
        setStatus(status, `${file.name} is ${formatBytes(file.size)}. Files up to ${formatBytes(MAX_FILE)} are supported.`, 'error');
        return;
    }
    const text = await file.text();
    if (text.includes('\u0000')) {
        setStatus(status, `${file.name} does not look like a text file.`, 'error');
        return;
    }
    editor.value = text;
    fileName = baseName(file.name) || 'document';
    render();
    setStatus(status, `Opened ${file.name} (${formatBytes(file.size)}).`, 'ok');
}

setupDropzone($('editPane'), {
    onFiles: ([file]) => loadFile(file),
    onReject: () => setStatus(status, 'Drop a Markdown or text file (.md, .markdown or .txt).', 'error'),
});
$('open').addEventListener('click', () => $('file').click());

$('sample').addEventListener('click', () => {
    editor.value = SAMPLE;
    fileName = 'document';
    render();
    setStatus(status, 'Sample loaded.');
});

$('clear').addEventListener('click', () => {
    editor.value = '';
    fileName = 'document';
    render();
    setStatus(status, '');
    editor.focus();
});

render();
