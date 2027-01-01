// Module worker: runs a small instruction-tuned language model off the main thread.
import {
    pipeline, env, TextStreamer, InterruptableStoppingCriteria
} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

env.allowLocalModels = false;

const stopping = new InterruptableStoppingCriteria();
let generator = null;
let loadedKey = null;
let busy = false;

function onProgress(event) {
    if (event.status === 'progress_total') {
        self.postMessage({ type: 'progress', loaded: event.loaded, total: event.total });
    }
}

// Single-threaded WASM inference never returns to the event loop during generate(), so an
// "interrupt" message would wait until the answer finished. Yield once per decoding step.
const yieldChannel = new MessageChannel();
const yieldQueue = [];
yieldChannel.port1.onmessage = () => yieldQueue.shift()?.();
const nextTask = () => new Promise((resolve) => {
    yieldQueue.push(resolve);
    yieldChannel.port2.postMessage(null);
});

function yieldBetweenTokens(model) {
    const forward = model.forward.bind(model);
    model.forward = async (...args) => {
        await nextTask();
        return forward(...args);
    };
}

// Some integrated GPUs run 4-bit matmuls far slower than the CPU build, so time a short generation.
const BENCH_TOKENS = 8;
const BENCH_LIMIT_MS = 4000;

async function gpuIsFastEnough(created) {
    self.postMessage({ type: 'status', message: 'Checking GPU speed…' });
    const benchStop = new InterruptableStoppingCriteria();
    const timer = setTimeout(() => benchStop.interrupt(), BENCH_LIMIT_MS);
    try {
        await created([{ role: 'user', content: 'Count from 1 to 20.' }], {
            max_new_tokens: BENCH_TOKENS,
            min_new_tokens: BENCH_TOKENS,
            do_sample: false,
            stopping_criteria: benchStop
        });
    } finally {
        clearTimeout(timer);
    }
    return !benchStop.interrupted;
}

async function load({ model, attempts }) {
    const key = JSON.stringify({ model, attempts });
    if (generator && loadedKey === key) {
        self.postMessage({ type: 'ready', device: generator.__device });
        return;
    }
    await generator?.dispose?.();
    generator = null;
    loadedKey = null;
    let lastError;
    for (const attempt of attempts) {
        try {
            self.postMessage({ type: 'status', message: `Downloading model (${attempt.device === 'webgpu' ? 'GPU' : 'CPU'} build)…` });
            const created = await pipeline('text-generation', model, { ...attempt, progress_callback: onProgress });
            yieldBetweenTokens(created.model);
            self.postMessage({ type: 'status', message: 'Warming up…' });
            // A one-token run compiles GPU shaders so the first real answer starts quickly.
            await created([{ role: 'user', content: 'Hi' }], { max_new_tokens: 1 });
            const hasFallback = attempt !== attempts.at(-1);
            if (attempt.device === 'webgpu' && hasFallback && !(await gpuIsFastEnough(created))) {
                self.postMessage({ type: 'status', message: 'Your GPU is slow with this model, switching to the CPU build…' });
                await created.dispose?.();
                continue;
            }
            created.__device = attempt.device;
            generator = created;
            loadedKey = key;
            self.postMessage({ type: 'ready', device: attempt.device });
            return;
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError;
}

async function generate({ id, messages, options }) {
    if (!generator) throw new Error('The model is not loaded yet.');
    if (busy) throw new Error('Already generating. Stop the current answer first.');
    busy = true;
    stopping.reset();
    try {
        const streamer = new TextStreamer(generator.tokenizer, {
            skip_prompt: true,
            skip_special_tokens: true,
            callback_function: text => self.postMessage({ type: 'token', id, text })
        });
        const temperature = options.temperature ?? 0.3;
        const config = {
            max_new_tokens: options.max_new_tokens ?? 512,
            do_sample: temperature > 0,
            repetition_penalty: 1.1,
            streamer,
            stopping_criteria: stopping
        };
        if (temperature > 0) Object.assign(config, { temperature, top_p: 0.9 });
        const output = await generator(messages, config);
        const generated = output[0]?.generated_text;
        const text = Array.isArray(generated) ? generated.at(-1)?.content ?? '' : String(generated ?? '');
        self.postMessage({ type: 'done', id, text: text.trim(), interrupted: stopping.interrupted });
    } finally {
        busy = false;
    }
}

self.onmessage = async ({ data }) => {
    try {
        if (data.type === 'load') await load(data);
        else if (data.type === 'generate') await generate(data);
        else if (data.type === 'interrupt') stopping.interrupt();
    } catch (error) {
        self.postMessage({ type: 'error', id: data.id, message: error?.message || String(error) });
    }
};
