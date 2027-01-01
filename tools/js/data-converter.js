import { initPage, setStatus, copyText, downloadBlob, setupDropzone, baseName, formatBytes } from './common.js';
import {
    ConvertError, parseJson, parseCsv, formatCsv, detectFormat, detectDelimiter, rowsToData, dataToRows, locate
} from './data-converter-formats.js';

initPage();

const $ = id => document.getElementById(id);
const el = Object.fromEntries([
    'from', 'to', 'swap', 'indent', 'inDelimiter', 'outDelimiter', 'header', 'flatten', 'unflatten', 'infer',
    'input', 'output', 'status', 'goto', 'copy', 'download', 'sample', 'clear', 'openFile', 'fileInput', 'inputPane'
].map(id => [id, $(id)]));

const LABELS = { json: 'JSON', csv: 'CSV', yaml: 'YAML' };
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const SAMPLE = [
    { id: 1, name: 'Asha Rao', email: 'asha@example.com', active: true, address: { city: 'Pune', country: 'India' }, tags: ['admin', 'beta'] },
    { id: 2, name: 'Ben "Ace" Carter', email: 'ben@example.com', active: false, address: { city: 'Austin', country: 'USA' }, tags: ['editor'], note: 'Prefers email.\nCall after 5 pm.' },
    { id: 3, name: 'Chen Wei', email: null, active: true, address: { city: 'Singapore', country: 'Singapore' }, tags: ['viewer'] }
];

/* ---------- YAML (js-yaml is downloaded on first use) ---------- */

const YAML_LIB = {
    src: 'https://cdn.jsdelivr.net/npm/js-yaml@4.1.0/dist/js-yaml.min.js',
    integrity: 'sha384-+pxiN6T7yvpryuJmE1gM9PX7yQit15auDb+ZwwvJOd/4be2Cie5/IuVXgQb/S9du'
};
let yamlLoad = null;

function loadYaml() {
    if (window.jsyaml) return Promise.resolve(window.jsyaml);
    yamlLoad ??= new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = YAML_LIB.src;
        script.integrity = YAML_LIB.integrity;
        script.crossOrigin = 'anonymous';
        script.onload = () => resolve(window.jsyaml);
        script.onerror = () => {
            script.remove();
            yamlLoad = null;
            reject(new ConvertError('The YAML library could not be downloaded. Check your connection and try again.'));
        };
        document.head.append(script);
    });
    return yamlLoad;
}

// Core schema keeps dates as text; merge keys (<<) still work.
function parseYaml(yaml, text, notes) {
    let docs;
    try {
        docs = yaml.loadAll(text, { schema: yaml.CORE_SCHEMA.extend({ implicit: [yaml.types.merge] }) });
    } catch (error) {
        if (error.name !== 'YAMLException' || !error.mark) throw new ConvertError(error.message);
        throw new ConvertError(error.reason, { offset: error.mark.position, line: error.mark.line + 1, column: error.mark.column + 1 });
    }
    if (!docs.length) throw new ConvertError('the YAML has no data');
    if (docs.length > 1) notes.push(`${docs.length} YAML documents were combined into a list.`);
    return docs.length === 1 ? docs[0] : docs;
}

/* ---------- Conversion ---------- */

let run = 0;
let last = { from: null, delimiter: ',' };
let fileName = '';
let errorOffset = null;

const plural = (count, word) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;

function readData(text, from, yaml, notes) {
    if (from === 'json') return parseJson(text);
    if (from === 'yaml') return parseYaml(yaml, text, notes);
    const delimiter = el.inDelimiter.value === 'auto' ? detectDelimiter(text) : el.inDelimiter.value;
    last.delimiter = delimiter;
    const { rows, starts } = parseCsv(text, delimiter);
    const { data, badRows } = rowsToData(rows, { header: el.header.checked, infer: el.infer.checked, unflatten: el.unflatten.checked });
    if (badRows.length) {
        const row = badRows[0];
        const others = badRows.length > 1 ? ` ${plural(badRows.length - 1, 'other row')} differ too.` : '';
        notes.push(`Line ${locate(text, starts[row]).line} has ${plural(rows[row].length, 'field')} but the first row has ${rows[0].length}; short rows were padded.${others}`);
    }
    return data;
}

function writeData(data, to, yaml, notes) {
    if (to === 'json') return { output: JSON.stringify(data, null, el.indent.value === 'tab' ? '\t' : Number(el.indent.value)) };
    if (to === 'yaml') {
        if (el.indent.value === 'tab') notes.push('YAML cannot be indented with tabs, so 2 spaces were used.');
        return { output: yaml.dump(data, { indent: el.indent.value === '4' ? 4 : 2, lineWidth: -1, noRefs: true }) };
    }
    const rows = dataToRows(data, { header: el.header.checked, flatten: el.flatten.checked });
    const records = rows.length - (el.header.checked ? 1 : 0);
    return { output: formatCsv(rows, el.outDelimiter.value), detail: `${records.toLocaleString()} rows, ${rows[0]?.length ?? 0} columns` };
}

function showResult(output, message, kind) {
    el.output.value = output;
    el.copy.disabled = el.download.disabled = !output;
    setStatus(el.status, message, kind);
}

async function convert() {
    const current = ++run;
    errorOffset = null;
    el.goto.hidden = true;
    const text = el.input.value.replace(/^\uFEFF/, '');
    if (!text.trim()) {
        showResult('', 'Paste, type or drop some data to convert.');
        return;
    }
    const from = el.from.value === 'auto' ? detectFormat(text) : el.from.value;
    const to = el.to.value;
    const notes = [];
    let stage = 'load';
    try {
        const yaml = from === 'yaml' || to === 'yaml' ? await loadYaml() : null;
        if (current !== run) return;
        stage = 'read';
        const data = readData(text, from, yaml, notes);
        stage = 'write';
        const { output, detail } = writeData(data, to, yaml, notes);
        last.from = from;
        if (!output) {
            showResult('', 'The data is empty, so there is nothing to convert.');
            return;
        }
        const detected = el.from.value === 'auto' ? ' (detected)' : '';
        const size = formatBytes(new Blob([output]).size);
        showResult(output, `Converted ${LABELS[from]}${detected} to ${LABELS[to]}: ${detail ?? size}. ${notes.join(' ')}`.trim(), 'ok');
    } catch (error) {
        if (current !== run) return;
        let message = error instanceof RangeError ? 'the data is nested too deeply' : error.message;
        if (error.line) {
            message = `${LABELS[from]} error at line ${error.line}, column ${error.column}: ${message}.`;
            errorOffset = error.offset;
            el.goto.hidden = errorOffset == null;
        } else if (stage !== 'load') {
            message = stage === 'read' ? `Could not read the ${LABELS[from]}: ${message}.` : `Could not write ${LABELS[to]}: ${message}.`;
        }
        showResult('', message, 'error');
    }
}

let timer = 0;
const convertSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(convert, 300);
};

el.input.addEventListener('input', convertSoon);
for (const id of ['from', 'to', 'indent', 'inDelimiter', 'outDelimiter', 'header', 'flatten', 'unflatten', 'infer']) {
    el[id].addEventListener('change', convert);
}

/* ---------- Actions ---------- */

el.goto.addEventListener('click', () => {
    el.input.focus();
    el.input.setSelectionRange(errorOffset, Math.min(el.input.value.length, errorOffset + 1));
});

el.swap.addEventListener('click', () => {
    const output = el.output.value;
    const previousFrom = el.from.value === 'auto' ? last.from : el.from.value;
    if (output && previousFrom) {
        el.input.value = output;
        el.from.value = el.to.value;
        el.to.value = previousFrom;
        el.inDelimiter.value = el.outDelimiter.value;
        el.outDelimiter.value = last.delimiter;
    } else {
        [el.from.value, el.to.value] = [el.to.value, el.from.value === 'auto' ? 'json' : el.from.value];
    }
    convert();
});

el.copy.addEventListener('click', event => copyText(el.output.value, event.currentTarget));

el.download.addEventListener('click', () => {
    const to = el.to.value;
    const tabs = to === 'csv' && el.outDelimiter.value === '\t';
    const extension = tabs ? 'tsv' : { json: 'json', csv: 'csv', yaml: 'yaml' }[to];
    const type = { json: 'application/json', csv: 'text/csv', yaml: 'text/yaml' }[to];
    downloadBlob(new Blob([el.output.value], { type: `${type};charset=utf-8` }), `${fileName || 'converted'}.${extension}`);
});

el.sample.addEventListener('click', () => {
    el.input.value = JSON.stringify(SAMPLE, null, 2);
    el.from.value = 'auto';
    el.to.value = 'csv';
    fileName = '';
    convert();
});

el.clear.addEventListener('click', () => {
    el.input.value = '';
    fileName = '';
    convert();
    el.input.focus();
});

el.openFile.addEventListener('click', () => el.fileInput.click());

setupDropzone(el.inputPane, {
    onFiles: async ([file]) => {
        if (file.size > MAX_FILE_BYTES) {
            setStatus(el.status, `${file.name} is ${formatBytes(file.size)}; the limit is ${formatBytes(MAX_FILE_BYTES)}.`, 'error');
            return;
        }
        el.input.value = await file.text();
        fileName = baseName(file.name);
        convert();
    },
    onReject: ([file]) => setStatus(el.status, `${file.name} is not a JSON, CSV, TSV, YAML or text file.`, 'error')
});

convert();
