// Shared building blocks for the on-device AI tools: worker RPC, the language model,
// embeddings, audio helpers and document text extraction.
import {
    setStatus, setProgress, formatBytes, webGpuInfo, loadLib, loadPdfJs, errorMessage
} from './common.js';

/* ---------- Worker RPC (pairs with worker-kit.js) ---------- */

// ui: { status, progress } elements. Download progress and status messages sent by the worker
// are mirrored there automatically.
export function createWorkerClient(url, ui = {}) {
    let worker = null;
    let nextId = 1;
    const pending = new Map();

    function failAll(error) {
        for (const request of pending.values()) request.reject(error);
        pending.clear();
        worker = null;
    }

    function spawn() {
        if (worker) return worker;
        worker = new Worker(url, { type: 'module' });
        worker.onmessage = ({ data }) => {
            const request = pending.get(data.id);
            if (!request) return;
            switch (data.type) {
                case 'progress':
                    if (ui.progress) setProgress(ui.progress, data.total ? data.loaded / data.total : 0);
                    if (ui.status) {
                        setStatus(ui.status, `Downloading model… ${formatBytes(data.loaded)}${data.total ? ` of ${formatBytes(data.total)}` : ''}`);
                    }
                    break;
                case 'status':
                    if (ui.status) setStatus(ui.status, data.message);
                    if (ui.progress && !data.message.startsWith('Downloading')) setProgress(ui.progress, null);
                    break;
                case 'event':
                    request.onEvent?.(data.value);
                    break;
                case 'result':
                    pending.delete(data.id);
                    request.resolve(data.result);
                    break;
                case 'error': {
                    pending.delete(data.id);
                    const error = new Error(data.message);
                    error.cancelled = Boolean(data.cancelled);
                    request.reject(error);
                    break;
                }
            }
        };
        worker.onerror = (event) => {
            failAll(new Error(event.message || 'The worker could not start in this browser.'));
        };
        return worker;
    }

    return {
        // Resolves with the handler's return value. The promise has a cancel() method that asks the
        // worker to stop (handlers see it through ctx.cancelled()).
        call(type, payload = {}, { transfer = [], onEvent } = {}) {
            const id = nextId++;
            const promise = new Promise((resolve, reject) => {
                pending.set(id, { resolve, reject, onEvent });
                try {
                    spawn().postMessage({ id, type, ...payload }, transfer);
                } catch (error) {
                    pending.delete(id);
                    reject(error);
                }
            });
            promise.cancel = () => worker?.postMessage({ type: 'cancel', target: id });
            return promise;
        },
        terminate() {
            worker?.terminate();
            failAll(new Error('Stopped.'));
        }
    };
}

/* ---------- Language model (llm-worker.js) ---------- */

export const LLM_MODELS = {
    qwen: { id: 'onnx-community/Qwen2.5-0.5B-Instruct', name: 'Qwen2.5 0.5B', note: 'balanced', sizes: { q4f16: 461, q8: 488 } },
    smol: { id: 'HuggingFaceTB/SmolLM2-360M-Instruct', name: 'SmolLM2 360M', note: 'smallest and fastest', sizes: { q4f16: 260, q8: 348 } },
    qwen15: { id: 'onnx-community/Qwen2.5-1.5B-Instruct', name: 'Qwen2.5 1.5B', note: 'best quality, needs a GPU', sizes: { q4f16: 1165 }, gpuOnly: true }
};

const GPU_SLOW_KEY = 'tools.ai.gpuSlow';

function gpuMarkedSlow() {
    try { return localStorage.getItem(GPU_SLOW_KEY) === '1'; } catch { return false; }
}

function llmAttempts(model, gpu) {
    if (model.gpuOnly) return [{ device: 'webgpu', dtype: 'q4f16' }];
    return gpu.f16 && !gpuMarkedSlow()
        ? [{ device: 'webgpu', dtype: 'q4f16' }, { device: 'wasm', dtype: 'q8' }]
        : [{ device: 'wasm', dtype: 'q8' }];
}

// ui: { status, progress }. Streams tokens to onToken and supports stop().
export function createLlm(ui = {}) {
    let worker = null;
    let nextId = 1;
    let loadPending = null;
    const requests = new Map();
    const state = { ready: false, busy: false, modelKey: null, device: null, loading: false };

    function getWorker() {
        if (worker) return worker;
        worker = new Worker(new URL('./llm-worker.js', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }) => {
            const request = requests.get(data.id);
            switch (data.type) {
                case 'progress':
                    if (ui.progress) setProgress(ui.progress, data.total ? data.loaded / data.total : 0);
                    if (ui.status) setStatus(ui.status, `Downloading model… ${formatBytes(data.loaded)}${data.total ? ` of ${formatBytes(data.total)}` : ''}`);
                    break;
                case 'status':
                    if (ui.status) setStatus(ui.status, data.message);
                    if (ui.progress && !data.message.startsWith('Downloading')) setProgress(ui.progress, null);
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
            state.ready = false;
        };
        return worker;
    }

    return {
        state,
        models: LLM_MODELS,

        async load(key) {
            const model = LLM_MODELS[key];
            if (!model) throw new Error('Unknown model.');
            const gpu = await webGpuInfo();
            if (model.gpuOnly && !gpu.f16) throw new Error(`${model.name} needs a graphics card with WebGPU fp16 support.`);
            const attempts = llmAttempts(model, gpu);
            state.ready = false;
            state.loading = true;
            try {
                const device = await new Promise((resolve, reject) => {
                    loadPending = { resolve, reject };
                    getWorker().postMessage({ type: 'load', model: model.id, attempts });
                });
                if (attempts[0].device === 'webgpu' && device !== 'webgpu' && !model.gpuOnly) {
                    try { localStorage.setItem(GPU_SLOW_KEY, '1'); } catch { /* storage unavailable */ }
                }
                Object.assign(state, { ready: true, modelKey: key, device });
                return device;
            } finally {
                loadPending = null;
                state.loading = false;
                if (ui.progress) setProgress(ui.progress, null);
            }
        },

        // messages: [{ role: 'system' | 'user' | 'assistant', content }]
        generate(messages, options = {}, onToken = () => {}) {
            if (!state.ready) return Promise.reject(new Error('Load a model first.'));
            const id = nextId++;
            state.busy = true;
            return new Promise((resolve, reject) => {
                requests.set(id, { resolve, reject, onToken });
                getWorker().postMessage({ type: 'generate', id, messages, options });
            }).finally(() => { state.busy = false; });
        },

        ask(system, user, options = {}, onToken) {
            return this.generate([{ role: 'system', content: system }, { role: 'user', content: user }], options, onToken);
        },

        stop() {
            worker?.postMessage({ type: 'interrupt' });
        }
    };
}

// Wires a model <select>, a "Load model" button and the status/progress elements to an LLM.
// Calls onChange(ready) whenever the model becomes ready or is invalidated.
export function setupLlmPanel({ select, button, note, status, progress, onChange = () => {}, defaultModel = 'qwen' }) {
    const llm = createLlm({ status, progress });
    const idleLabel = '<i class="fas fa-download" aria-hidden="true"></i> Load model';
    const gpuReady = webGpuInfo();

    async function describe() {
        const gpu = await gpuReady;
        const slow = gpuMarkedSlow();
        const dtype = gpu.f16 && !slow ? 'q4f16' : 'q8';
        select.innerHTML = '';
        for (const [key, model] of Object.entries(LLM_MODELS)) {
            const option = document.createElement('option');
            option.value = key;
            const size = model.sizes[dtype] ?? model.sizes.q4f16;
            option.textContent = `${model.name}: ${model.note} (about ${size >= 1000 ? `${(size / 1000).toFixed(1)} GB` : `${size} MB`})`;
            if (model.gpuOnly && !gpu.f16) option.disabled = true;
            select.append(option);
        }
        select.value = gpu.f16 ? defaultModel : 'smol';
        if (note) {
            note.textContent = gpu.f16 && !slow
                ? 'WebGPU is available, so the model runs on your graphics card. If it turns out slow, the CPU build is used instead.'
                : 'No usable WebGPU was found, so the model runs on your CPU. It works but is slower; the smallest model is recommended.';
        }
    }

    button.addEventListener('click', async () => {
        const key = select.value;
        const started = performance.now();
        button.disabled = true;
        select.disabled = true;
        onChange(false);
        try {
            const device = await llm.load(key);
            button.innerHTML = '<i class="fas fa-check" aria-hidden="true"></i> Loaded';
            setStatus(status, `${LLM_MODELS[key].name} is ready on your ${device === 'webgpu' ? 'GPU' : 'CPU'} (${((performance.now() - started) / 1000).toFixed(0)} s).`, 'ok');
            onChange(true);
        } catch (error) {
            button.innerHTML = idleLabel;
            setStatus(status, `Could not load the model: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
            select.disabled = false;
        }
    });

    select.addEventListener('change', () => {
        if (!llm.state.ready) return;
        llm.state.ready = false;
        button.innerHTML = idleLabel;
        setStatus(status, 'Press "Load model" to switch models.');
        onChange(false);
    });

    describe();
    return llm;
}

// Sentences and paragraphs are kept together; chunks are at most `size` characters.
export function splitText(text, size = 6000) {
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

/* ---------- Embeddings (embed-worker.js) ---------- */

export function createEmbedder(ui = {}) {
    const client = createWorkerClient(new URL('./embed-worker.js', import.meta.url), ui);
    return {
        load: () => client.call('load'),
        // Resolves with one normalized Float32Array(384) per text. onProgress(done, total) is optional.
        async embed(texts, onProgress) {
            const { dims, data } = await client.call('embed', { texts }, {
                onEvent: value => onProgress?.(value.done, value.total)
            });
            return texts.map((_, index) => data.subarray(index * dims, (index + 1) * dims));
        },
        terminate: () => client.terminate()
    };
}

// Vectors from createEmbedder are normalized, so the dot product is the cosine similarity.
export function dot(a, b) {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
}

// Returns the indexes of the k vectors most similar to `query`, best first, with their scores.
export function topK(query, vectors, k = 5) {
    return vectors
        .map((vector, index) => ({ index, score: dot(query, vector) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, k);
}

/* ---------- Audio ---------- */

// Decodes any audio or video file the browser understands to mono float samples at `sampleRate`.
export async function decodeAudio(fileOrBlob, sampleRate = 16000) {
    const Context = window.AudioContext || window.webkitAudioContext;
    const context = new Context({ sampleRate });
    try {
        const buffer = await context.decodeAudioData(await fileOrBlob.arrayBuffer());
        const mono = new Float32Array(buffer.length);
        for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
            const data = buffer.getChannelData(channel);
            for (let i = 0; i < data.length; i++) mono[i] += data[i] / buffer.numberOfChannels;
        }
        return mono;
    } finally {
        context.close?.();
    }
}

// 16-bit PCM mono WAV.
export function encodeWav(samples, sampleRate) {
    const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
    const write = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
    write(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    write(8, 'WAVE');
    write(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
        const sample = Math.max(-1, Math.min(1, samples[i]));
        view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
    return new Blob([view], { type: 'audio/wav' });
}

export function formatDuration(seconds) {
    const total = Math.max(0, Math.round(seconds));
    const minutes = Math.floor(total / 60);
    return `${minutes}:${String(total % 60).padStart(2, '0')}`;
}

/* ---------- Document text ---------- */

// Returns [{ page, text }] for each page. onPage(done, total) reports progress.
export async function extractPdfPages(file, { maxPages = Infinity, onPage } = {}) {
    const pdfjs = await loadPdfJs();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    try {
        const pages = [];
        const count = Math.min(pdf.numPages, maxPages);
        for (let number = 1; number <= count; number++) {
            const content = await (await pdf.getPage(number)).getTextContent();
            const text = content.items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').trim();
            pages.push({ page: number, text });
            onPage?.(number, count);
        }
        return pages;
    } finally {
        pdf.destroy();
    }
}

export async function extractDocxText(file) {
    const fflate = await loadLib('fflate');
    const files = fflate.unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: entry => entry.name === 'word/document.xml' });
    const xml = files['word/document.xml'];
    if (!xml) throw new Error('this is not a valid .docx file');
    return fflate.strFromU8(xml)
        .replace(/<\/w:p>/g, '\n')
        .replace(/<w:(?:tab|br)\b[^>]*\/>/g, '\t')
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
        .replace(/[ \t]+\n/g, '\n')
        .trim();
}

// Plain text, Markdown, PDF or Word documents. Returns { text, pages } where pages is
// [{ page, text }] for PDFs and null otherwise.
export async function readDocument(file, { onPage } = {}) {
    const name = file.name.toLowerCase();
    if (file.type === 'application/pdf' || name.endsWith('.pdf')) {
        const pages = await extractPdfPages(file, { onPage });
        const text = pages.map(page => page.text).join('\n\n').trim();
        if (!text) throw new Error('no selectable text was found. For a scanned PDF, run the Image to Text (OCR) tool first');
        return { text, pages };
    }
    if (name.endsWith('.docx')) return { text: await extractDocxText(file), pages: null };
    if (name.endsWith('.doc')) throw new Error('old .doc files are not supported. Save the file as .docx or PDF first');
    return { text: (await file.text()).trim(), pages: null };
}
