import { initPage, loadLib, setupTabs, setStatus, copyText, downloadBlob, errorMessage } from './common.js';

initPage();

const $ = id => document.getElementById(id);

setupTabs(document.querySelector('[role="tablist"]'));

function indentOption(select) {
    return select.value === 'tab' ? '\t' : Number(select.value);
}

function setOutput(prefix, text) {
    $(`${prefix}Output`).value = text;
    $(`${prefix}Copy`).disabled = !text;
    $(`${prefix}Download`).disabled = !text;
}

/* ---------- JSON ---------- */

const jsonInput = $('jsonInput');
const jsonStatus = $('jsonStatus');

// Browsers report JSON errors differently (Chromium often gives no position at all),
// so a small scanner finds the exact offset of the first error.
export function findJsonError(text) {
    let i = 0;
    const fail = (message) => { throw { offset: i, message }; };
    const ws = () => { while (/[ \t\n\r]/.test(text[i] ?? '')) i++; };
    const describe = () => (i >= text.length ? 'unexpected end of input' : `unexpected ${JSON.stringify(text[i])}`);
    const literal = (word) => { if (text.startsWith(word, i)) i += word.length; else fail(describe()); };
    const string = () => {
        i++;
        while (i < text.length && text[i] !== '"') {
            if (text[i] === '\\') {
                i++;
                if (text[i] === 'u') {
                    if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 1, i + 5))) fail('invalid \\u escape');
                    i += 5;
                } else if ('"\\/bfnrt'.includes(text[i] ?? 'x')) i++;
                else fail('invalid escape sequence');
            } else if (text.charCodeAt(i) < 0x20) fail('unescaped control character (use \\n for line breaks)');
            else i++;
        }
        if (i >= text.length) fail('unterminated string');
        i++;
    };
    const value = () => {
        ws();
        const ch = text[i];
        if (ch === '{') {
            i++; ws();
            if (text[i] === '}') { i++; return; }
            for (;;) {
                ws();
                if (text[i] !== '"') fail(text[i] === '}' ? 'trailing comma' : `expected a "quoted" key, found ${describe().replace('unexpected ', '')}`);
                string(); ws();
                if (text[i] !== ':') fail('expected ":" after key');
                i++; value(); ws();
                if (text[i] === ',') { i++; continue; }
                if (text[i] === '}') { i++; return; }
                fail('expected "," or "}"');
            }
        } else if (ch === '[') {
            i++; ws();
            if (text[i] === ']') { i++; return; }
            for (;;) {
                ws();
                if (text[i] === ']') fail('trailing comma');
                value(); ws();
                if (text[i] === ',') { i++; continue; }
                if (text[i] === ']') { i++; return; }
                fail('expected "," or "]"');
            }
        } else if (ch === '"') string();
        else if (ch === 't') literal('true');
        else if (ch === 'f') literal('false');
        else if (ch === 'n') literal('null');
        else {
            const number = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
            if (!number) fail(ch === "'" ? 'strings must use double quotes' : describe());
            i += number[0].length;
        }
    };
    try {
        value(); ws();
        if (i < text.length) fail(`unexpected ${JSON.stringify(text[i])} after the end of the JSON`);
        return null;
    } catch (error) {
        if (!('offset' in error)) return null;
        const before = text.slice(0, error.offset).split('\n');
        return { ...error, line: before.length, column: before[before.length - 1].length + 1 };
    }
}

function sortKeys(value) {
    if (Array.isArray(value)) return value.map(sortKeys);
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.keys(value).sort((a, b) => a.localeCompare(b)).map(key => [key, sortKeys(value[key])]));
    }
    return value;
}

function parseJson() {
    const text = jsonInput.value.replace(/^\uFEFF/, '');
    if (!text.trim()) {
        setStatus(jsonStatus, 'Paste some JSON first.', 'error');
        return undefined;
    }
    try {
        return { value: JSON.parse(text), text };
    } catch (error) {
        const where = findJsonError(text);
        if (where) {
            setStatus(jsonStatus, `Invalid JSON at line ${where.line}, column ${where.column}: ${where.message}.`, 'error');
            jsonInput.focus();
            jsonInput.setSelectionRange(where.offset, Math.min(text.length, where.offset + 1));
        } else {
            setStatus(jsonStatus, `Invalid JSON: ${error.message}`, 'error');
        }
        setOutput('json', '');
        return undefined;
    }
}

// JSON.parse silently rounds integers beyond 2^53; warn so IDs aren't corrupted unnoticed.
function precisionWarning(text) {
    const numbers = text.replace(/"(?:[^"\\]|\\.)*"/g, '""').match(/(?<![\w.])-?\d{16,}(?![\w.])/g) || [];
    return numbers.some(n => !Number.isSafeInteger(Number(n)))
        ? ' Note: very large numbers were rounded by JavaScript; keep big IDs as strings.'
        : '';
}

$('jsonFormat').addEventListener('click', () => {
    const parsed = parseJson();
    if (!parsed) return;
    const value = $('jsonSort').checked ? sortKeys(parsed.value) : parsed.value;
    const output = JSON.stringify(value, null, indentOption($('jsonIndent')));
    setOutput('json', output);
    setStatus(jsonStatus, `Valid JSON, formatted (${output.split('\n').length} lines).${precisionWarning(parsed.text)}`, 'ok');
});

$('jsonMinify').addEventListener('click', () => {
    const parsed = parseJson();
    if (!parsed) return;
    const value = $('jsonSort').checked ? sortKeys(parsed.value) : parsed.value;
    const output = JSON.stringify(value);
    setOutput('json', output);
    const saved = parsed.text.length - output.length;
    setStatus(jsonStatus, `Valid JSON, minified (${saved > 0 ? `${saved.toLocaleString()} characters removed` : 'already compact'}).${precisionWarning(parsed.text)}`, 'ok');
});

$('jsonValidate').addEventListener('click', () => {
    const parsed = parseJson();
    if (!parsed) return;
    const kind = Array.isArray(parsed.value) ? `array with ${parsed.value.length} items`
        : parsed.value && typeof parsed.value === 'object' ? `object with ${Object.keys(parsed.value).length} keys`
            : typeof parsed.value;
    setStatus(jsonStatus, `Valid JSON: ${kind}.${precisionWarning(parsed.text)}`, 'ok');
});

$('jsonCopy').addEventListener('click', event => copyText($('jsonOutput').value, event.currentTarget));
$('jsonDownload').addEventListener('click', () => {
    downloadBlob(new Blob([$('jsonOutput').value], { type: 'application/json' }), 'formatted.json');
});
$('jsonSample').addEventListener('click', () => {
    jsonInput.value = '{"name":"Hitesh","skills":["SQL","Power BI","JavaScript"],"tools":{"free":true,"count":8},"links":[{"type":"portfolio","url":"https://hitesh-joshi.netlify.app/"}]}';
    $('jsonFormat').click();
});

/* ---------- SQL ---------- */

const sqlInput = $('sqlInput');
const sqlStatus = $('sqlStatus');

// Collapses whitespace outside strings/identifiers and turns -- comments into /* */ so the query stays valid on one line.
export function sqlToSingleLine(sql) {
    let out = '';
    let i = 0;
    while (i < sql.length) {
        const ch = sql[i];
        const closer = { "'": "'", '"': '"', '`': '`', '[': ']' }[ch];
        if (closer) {
            let j = i + 1;
            while (j < sql.length) {
                if (sql[j] === closer) {
                    if (sql[j + 1] === closer && closer !== ']') { j += 2; continue; }
                    break;
                }
                j++;
            }
            out += sql.slice(i, j + 1);
            i = j + 1;
        } else if (ch === '-' && sql[i + 1] === '-') {
            const end = sql.indexOf('\n', i);
            const comment = sql.slice(i + 2, end < 0 ? sql.length : end).trim().replace(/\*\//g, '* /');
            if (comment) out += `/* ${comment} */ `;
            i = end < 0 ? sql.length : end;
        } else if (ch === '/' && sql[i + 1] === '*') {
            const end = sql.indexOf('*/', i + 2);
            const stop = end < 0 ? sql.length : end + 2;
            out += sql.slice(i, stop);
            i = stop;
        } else if (/\s/.test(ch)) {
            while (i < sql.length && /\s/.test(sql[i])) i++;
            if (out && !out.endsWith(' ')) out += ' ';
        } else {
            out += ch;
            i++;
        }
    }
    return out.trim();
}

$('sqlFormat').addEventListener('click', async () => {
    if (!sqlInput.value.trim()) {
        setStatus(sqlStatus, 'Paste a SQL query first.', 'error');
        return;
    }
    try {
        const sqlFormatter = await loadLib('sqlFormatter');
        const keywordCase = $('sqlCase').value;
        const indent = $('sqlIndent').value;
        const output = sqlFormatter.format(sqlInput.value, {
            language: $('sqlDialect').value,
            keywordCase,
            dataTypeCase: keywordCase,
            functionCase: keywordCase,
            useTabs: indent === 'tab',
            tabWidth: indent === 'tab' ? 4 : Number(indent)
        });
        setOutput('sql', output);
        setStatus(sqlStatus, `Formatted (${output.split('\n').length} lines).`, 'ok');
    } catch (error) {
        setOutput('sql', '');
        setStatus(sqlStatus, `Could not format: ${errorMessage(error).split('\n')[0]}. Check the dialect matches your database.`, 'error');
    }
});

$('sqlMinify').addEventListener('click', () => {
    if (!sqlInput.value.trim()) {
        setStatus(sqlStatus, 'Paste a SQL query first.', 'error');
        return;
    }
    const output = sqlToSingleLine(sqlInput.value);
    setOutput('sql', output);
    setStatus(sqlStatus, 'Collapsed to a single line.', 'ok');
});

$('sqlCopy').addEventListener('click', event => copyText($('sqlOutput').value, event.currentTarget));
$('sqlDownload').addEventListener('click', () => {
    downloadBlob(new Blob([$('sqlOutput').value], { type: 'application/sql' }), 'formatted.sql');
});
$('sqlSample').addEventListener('click', () => {
    sqlInput.value = "select c.customer_id, c.name, count(o.order_id) as orders, sum(o.total) as revenue from customers c left join orders o on o.customer_id = c.customer_id where o.created_at >= '2024-01-01' and c.status = 'active' group by c.customer_id, c.name having sum(o.total) > 1000 order by revenue desc limit 10;";
    $('sqlFormat').click();
});
