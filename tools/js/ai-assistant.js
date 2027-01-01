import {
    initPage, setupTabs, setStatus, setProgress, formatBytes, copyText, downloadBlob,
    webGpuInfo, loadPdfJs, errorMessage, baseName
} from './common.js';

initPage();

const $ = id => document.getElementById(id);

const MODELS = {
    qwen: { id: 'onnx-community/Qwen2.5-0.5B-Instruct', name: 'Qwen2.5 0.5B', sizes: { q4f16: 461, q8: 488 } },
    smol: { id: 'HuggingFaceTB/SmolLM2-360M-Instruct', name: 'SmolLM2 360M', sizes: { q4f16: 260, q8: 348 } }
};
const CHUNK_CHARS = 6000;
const MAX_CHARS = 80000;
const CHAT_SYSTEM = 'You are a helpful, friendly assistant running privately in the user\'s web browser. '
    + 'Answer clearly and concisely. If you are not sure about a fact, say so.';
const SUMMARY_SYSTEM = 'You write clear, accurate summaries. Use only information that appears in the provided text. Do not add opinions or outside facts. '
    + 'Reply with the summary only, with no introduction or closing note.';

const modelSelect = $('model');
const loadButton = $('load');
const status = $('status');
const progress = $('progress');

let gpu = { available: false, f16: false };
const gpuReady = webGpuInfo();
let worker = null;
let ready = false;
let busy = false;
let stopRequested = false;
let nextId = 1;
const requests = new Map();
let loadPending = null;

/* ---------- Worker ---------- */

const GPU_SLOW_KEY = 'tools.ai.gpuSlow';

function gpuMarkedSlow() {
    try { return localStorage.getItem(GPU_SLOW_KEY) === '1'; } catch { return false; }
}

function attemptsFor() {
    return gpu.f16 && !gpuMarkedSlow()
        ? [{ device: 'webgpu', dtype: 'q4f16' }, { device: 'wasm', dtype: 'q8' }]
        : [{ device: 'wasm', dtype: 'q8' }];
}

function getWorker() {
    if (worker) return worker;
    worker = new Worker(new URL('./llm-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
        const request = requests.get(data.id);
        switch (data.type) {
            case 'progress':
                setProgress(progress, data.total ? data.loaded / data.total : 0);
                setStatus(status, `Downloading model… ${formatBytes(data.loaded)}${data.total ? ` of ${formatBytes(data.total)}` : ''}`);
                break;
            case 'status':
                setStatus(status, data.message);
                if (!data.message.startsWith('Downloading')) setProgress(progress, null);
                break;
            case 'ready':
                loadPending?.resolve(data.device);
                break;
            case 'token':
                request?.onToken(data.text);
                break;
            case 'done':
                requests.delete(data.id);
                request?.resolve(data);
                break;
            case 'error':
                if (request) {
                    requests.delete(data.id);
                    request.reject(new Error(data.message));
                } else {
                    loadPending?.reject(new Error(data.message));
                }
                break;
        }
    };
    worker.onerror = (event) => {
        const error = new Error(event.message || 'The AI worker could not start in this browser.');
        loadPending?.reject(error);
        for (const request of requests.values()) request.reject(error);
        requests.clear();
        worker = null;
    };
    return worker;
}

function generate(messages, options, onToken = () => {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
        requests.set(id, { resolve, reject, onToken });
        getWorker().postMessage({ type: 'generate', id, messages, options });
    });
}

function stop() {
    stopRequested = true;
    worker?.postMessage({ type: 'interrupt' });
}

/* ---------- Model loading ---------- */

function describeDevice() {
    const note = $('deviceNote');
    const lowMemory = navigator.deviceMemory && navigator.deviceMemory < 4;
    if (gpu.f16 && gpuMarkedSlow()) {
        note.textContent = 'Your graphics card was slower than your CPU with these models last time, so the model runs on your CPU.';
    } else if (gpu.f16) {
        note.textContent = 'WebGPU is available, so the model runs on your graphics card. If it turns out to be slow, the CPU build is used instead.';
    } else {
        note.textContent = `No WebGPU with fp16 support was found, so the model runs on your CPU. It works, but it's slower; the smaller model is recommended.${lowMemory ? ' This device has limited memory, so expect it to be slow.' : ''}`;
    }
    const dtype = attemptsFor()[0].dtype;
    for (const option of modelSelect.options) {
        const model = MODELS[option.value];
        option.textContent = `${option.textContent.replace(/ \(about .*\)$/, '')} (about ${model.sizes[dtype]} MB)`;
    }
}

function setReady(value) {
    ready = value;
    updateButtons();
}

function updateButtons() {
    $('summarize').disabled = !ready || busy;
    $('send').disabled = !ready || busy;
    loadButton.disabled = busy || Boolean(loadPending);
    modelSelect.disabled = busy || Boolean(loadPending);
}

loadButton.addEventListener('click', async () => {
    const model = MODELS[modelSelect.value];
    setReady(false);
    gpu = await gpuReady;
    const started = performance.now();
    try {
        const attempts = attemptsFor();
        const device = await new Promise((resolve, reject) => {
            loadPending = { resolve, reject };
            updateButtons();
            getWorker().postMessage({ type: 'load', model: model.id, attempts });
        });
        if (attempts[0].device === 'webgpu' && device !== 'webgpu') {
            try { localStorage.setItem(GPU_SLOW_KEY, '1'); } catch { /* storage unavailable */ }
            describeDevice();
        }
        setReady(true);
        loadButton.innerHTML = '<i class="fas fa-check" aria-hidden="true"></i> Loaded';
        setStatus(status, `${model.name} is ready on your ${device === 'webgpu' ? 'GPU' : 'CPU'} (${((performance.now() - started) / 1000).toFixed(0)} s).`, 'ok');
    } catch (error) {
        setStatus(status, `Could not load the model: ${errorMessage(error)}`, 'error');
    } finally {
        loadPending = null;
        setProgress(progress, null);
        updateButtons();
    }
});

modelSelect.addEventListener('change', () => {
    if (!ready) return;
    setReady(false);
    loadButton.innerHTML = '<i class="fas fa-download" aria-hidden="true"></i> Load model';
    setStatus(status, 'Press "Load model" to switch models.');
});

/* ---------- Summarize ---------- */

const source = $('source');
const summary = $('summary');

export function chunkText(text, size = CHUNK_CHARS) {
    const chunks = [];
    let current = '';
    const pieces = text.split(/\n\s*\n/).flatMap((paragraph) => {
        if (paragraph.length <= size) return [paragraph];
        const sentences = paragraph.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [paragraph];
        return sentences.flatMap(sentence => sentence.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')));
    });
    for (const piece of pieces) {
        if (current && current.length + piece.length + 2 > size) {
            chunks.push(current.trim());
            current = '';
        }
        current += `${piece}\n\n`;
    }
    if (current.trim()) chunks.push(current.trim());
    return chunks;
}

function summaryInstruction() {
    const bullets = $('format').value === 'bullets';
    const spec = {
        short: bullets ? '3 to 4 short bullet points' : '2 to 3 sentences',
        medium: bullets ? '5 to 7 bullet points' : 'one paragraph of 4 to 6 sentences',
        detailed: bullets ? '8 to 12 bullet points grouped by topic' : '2 to 3 paragraphs'
    }[$('length').value];
    const style = bullets ? ' Put each bullet point on its own line.' : '';
    return { spec: `${spec}.${style}`, maxTokens: { short: 180, medium: 360, detailed: 640 }[$('length').value] };
}

// Small models add chatty preambles and closing notes, use Markdown bold, and mix list markers
// ("* - ", "•", "1.") or run bullets together on one line.
export function tidySummary(text, bullets) {
    let blocks = text.trim().split(/\n\s*\n/);
    blocks[0] = blocks[0].replace(/^(?:sure|okay|certainly|here(?:'s| is| are)|below is)\b[^\n]*:[ \t]*(?:\n|$)/i, '');
    while (blocks.length > 1 && /^\s*(?:\*{0,2}note\b|i hope|let me know|if you)/i.test(blocks.at(-1))) blocks.pop();
    let result = blocks.map(block => block.trim()).filter(Boolean).join('\n\n').replace(/\*\*(.+?)\*\*/g, '$1');
    if (!bullets) return result;
    result = result
        .replace(/([.!?)"'])[ \t]+[*•](?:[ \t]*-)?[ \t]+(?=\S)/g, '$1\n- ')
        .split('\n')
        .map(line => line.replace(/^(\s*)(?:[*•‣▪](?!\*)[ \t]*(?:-[ \t]*)?|-[ \t]*[*•][ \t]*|\d{1,2}[.)][ \t]+)(?=\S)/, '$1- '))
        .join('\n');
    return result.trim();
}

async function summarizeOnce(text, instruction, maxTokens, onToken) {
    const result = await generate([
        { role: 'system', content: SUMMARY_SYSTEM },
        { role: 'user', content: `${instruction}\n\nText:\n"""\n${text}\n"""` }
    ], { max_new_tokens: maxTokens, temperature: 0 }, onToken);
    return result.text;
}

async function summarize(text) {
    const { spec, maxTokens } = summaryInstruction();
    let working = text;
    let round = 0;
    // Map-reduce: summarize parts into notes until everything fits in one prompt.
    while (working.length > CHUNK_CHARS && !stopRequested) {
        const parts = chunkText(working);
        const notes = [];
        round++;
        for (let i = 0; i < parts.length && !stopRequested; i++) {
            setStatus(status, `${round > 1 ? 'Condensing notes' : 'Reading'}: part ${i + 1} of ${parts.length}…`);
            setProgress(progress, i / parts.length);
            notes.push(await summarizeOnce(parts[i], 'Write concise bullet-point notes covering every key fact, name, number and decision in this part of a longer document.', 300));
        }
        working = notes.map((note, i) => `Part ${i + 1}:\n${note}`).join('\n\n');
    }
    setProgress(progress, null);
    if (stopRequested) return '';
    setStatus(status, 'Writing the summary…');
    summary.value = '';
    const prefix = round > 0 ? 'The text below contains notes taken from consecutive parts of one document. Summarize the whole document in' : 'Summarize the text in';
    return summarizeOnce(working, `${prefix} ${spec}`, maxTokens, (token) => {
        summary.value += token;
        summary.scrollTop = summary.scrollHeight;
    });
}

$('summarize').addEventListener('click', async () => {
    let text = source.value.trim();
    if (!text) {
        setStatus(status, 'Paste some text or open a file to summarize.', 'error');
        return;
    }
    if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS);
    busy = true;
    stopRequested = false;
    updateButtons();
    $('stopSummary').hidden = false;
    const started = performance.now();
    try {
        const result = await summarize(text);
        if (result) summary.value = tidySummary(result, $('format').value === 'bullets');
        $('copySummary').disabled = !summary.value;
        $('downloadSummary').disabled = !summary.value;
        const truncated = source.value.trim().length > MAX_CHARS ? ` Only the first ${MAX_CHARS.toLocaleString()} characters were used.` : '';
        setStatus(status, stopRequested
            ? 'Stopped.'
            : `Summary ready in ${((performance.now() - started) / 1000).toFixed(0)} s.${truncated}`, stopRequested ? '' : 'ok');
    } catch (error) {
        setStatus(status, `Summarizing failed: ${errorMessage(error)}`, 'error');
    } finally {
        busy = false;
        $('stopSummary').hidden = true;
        setProgress(progress, null);
        updateButtons();
    }
});

$('stopSummary').addEventListener('click', stop);
$('copySummary').addEventListener('click', event => copyText(summary.value, event.currentTarget));
let sourceName = 'text';
$('downloadSummary').addEventListener('click', () => {
    downloadBlob(new Blob([summary.value], { type: 'text/plain;charset=utf-8' }), `${sourceName}-summary.txt`);
});

function updateSourceInfo() {
    const length = source.value.trim().length;
    const words = source.value.trim() ? source.value.trim().split(/\s+/).length : 0;
    const parts = Math.max(1, Math.ceil(Math.min(length, MAX_CHARS) / CHUNK_CHARS));
    $('sourceInfo').textContent = length
        ? `${words.toLocaleString()} words${parts > 1 ? `. It will be summarized in ${parts} parts, then combined` : ''}${length > MAX_CHARS ? ` (only the first ${MAX_CHARS.toLocaleString()} characters are used)` : ''}.`
        : 'Long documents are summarized in parts, then combined.';
}
source.addEventListener('input', updateSourceInfo);

async function pdfText(file) {
    const pdfjs = await loadPdfJs();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    try {
        const pages = [];
        for (let i = 1; i <= pdf.numPages; i++) {
            const content = await (await pdf.getPage(i)).getTextContent();
            pages.push(content.items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').trim());
            if (pages.join('\n\n').length > MAX_CHARS) break;
        }
        return pages.join('\n\n');
    } finally {
        pdf.destroy();
    }
}

$('openFile').addEventListener('click', () => $('sourceFile').click());
$('sourceFile').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
        setStatus(status, `Reading ${file.name}…`);
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
        const text = isPdf ? await pdfText(file) : await file.text();
        if (!text.trim()) throw new Error(isPdf ? 'no selectable text was found. For scanned PDFs, use the Image to Text (OCR) tool first' : 'the file is empty');
        source.value = text;
        sourceName = baseName(file.name);
        updateSourceInfo();
        setStatus(status, `Loaded ${file.name}.${ready ? '' : ' Load a model to summarize it.'}`, 'ok');
    } catch (error) {
        setStatus(status, `Could not read ${file.name}: ${errorMessage(error)}.`, 'error');
    }
});

/* ---------- Chat ---------- */

const chat = $('chat');
const prompt = $('prompt');
let history = [];
let chatEpoch = 0;

function addMessage(role, text) {
    $('chatEmpty').hidden = true;
    const bubble = document.createElement('div');
    bubble.className = `t-msg ${role}`;
    bubble.textContent = text;
    chat.append(bubble);
    chat.scrollTop = chat.scrollHeight;
    return bubble;
}

function trimmedHistory() {
    // Keep the last 6 exchanges and about 12k characters so prompts stay fast on small devices.
    let recent = history.slice(-12);
    while (recent.length > 2 && recent.reduce((sum, m) => sum + m.content.length, 0) > 12000) recent = recent.slice(2);
    return [{ role: 'system', content: CHAT_SYSTEM }, ...recent];
}

$('chatForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = prompt.value.trim();
    if (!text || !ready || busy) return;
    prompt.value = '';
    history.push({ role: 'user', content: text });
    addMessage('user', text);
    const bubble = addMessage('assistant', '…');
    let streamed = '';
    const epoch = chatEpoch;
    busy = true;
    stopRequested = false;
    updateButtons();
    $('stopChat').hidden = false;
    try {
        const result = await generate(trimmedHistory(), { max_new_tokens: 768, temperature: 0.6 }, (token) => {
            streamed += token;
            bubble.textContent = streamed;
            chat.scrollTop = chat.scrollHeight;
        });
        const answer = result.text || streamed.trim();
        bubble.textContent = answer || '(no answer)';
        if (result.interrupted) bubble.textContent += ' [stopped]';
        if (epoch === chatEpoch) history.push({ role: 'assistant', content: answer });
    } catch (error) {
        if (epoch === chatEpoch) history.pop();
        bubble.textContent = `Error: ${errorMessage(error)}`;
    } finally {
        busy = false;
        $('stopChat').hidden = true;
        updateButtons();
        prompt.focus();
    }
});

prompt.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        $('chatForm').requestSubmit();
    }
});

$('stopChat').addEventListener('click', stop);
$('clearChat').addEventListener('click', () => {
    if (busy) stop();
    chatEpoch++;
    history = [];
    chat.querySelectorAll('.t-msg').forEach(message => message.remove());
    $('chatEmpty').hidden = false;
});

setupTabs(document.querySelector('[role="tablist"]'));

/* ---------- Init ---------- */

(async () => {
    gpu = await gpuReady;
    if (!gpu.f16) modelSelect.value = 'smol';
    describeDevice();
})();
updateButtons();
