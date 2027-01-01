// Module worker: Whisper speech recognition (Transformers.js) off the main thread.
import {
    pipeline, env, Tensor, WhisperTextStreamer
} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
import { serve } from './worker-kit.js';

env.allowLocalModels = false;

const SAMPLE_RATE = 16000;
const CHUNK_SECONDS = 30;
const STRIDE_SECONDS = 5;
const EVENT_INTERVAL_MS = 120;

// Whisper's language tokens, in vocabulary order. They follow <|startoftranscript|> in the multilingual vocabulary.
const START_TOKEN = 50258;
const LANGUAGES = [
    'en', 'zh', 'de', 'es', 'ru', 'ko', 'fr', 'ja', 'pt', 'tr', 'pl', 'ca', 'nl', 'ar', 'sv', 'it', 'id', 'hi', 'fi', 'vi',
    'he', 'uk', 'el', 'ms', 'cs', 'ro', 'da', 'hu', 'ta', 'no', 'th', 'ur', 'hr', 'bg', 'lt', 'la', 'mi', 'ml', 'cy', 'sk',
    'te', 'fa', 'lv', 'bn', 'sr', 'az', 'sl', 'kn', 'et', 'mk', 'br', 'eu', 'is', 'hy', 'ne', 'mn', 'bs', 'kk', 'sq', 'sw',
    'gl', 'mr', 'pa', 'si', 'km', 'sn', 'yo', 'so', 'af', 'oc', 'ka', 'be', 'tg', 'sd', 'gu', 'am', 'yi', 'lo', 'uz', 'fo',
    'ht', 'ps', 'tk', 'nn', 'mt', 'sa', 'lb', 'my', 'bo', 'tl', 'mg', 'as', 'tt', 'haw', 'ln', 'ha', 'ba', 'jw', 'su'
];

let recognizer = null;
let loadedKey = null;
let active = null;

// Single-threaded WASM inference never returns to the event loop on its own, so a "cancel"
// message would wait until the whole file was done. Yield once per decoding step and stop there.
const yieldChannel = new MessageChannel();
const yieldQueue = [];
yieldChannel.port1.onmessage = () => yieldQueue.shift()?.();
const nextTask = () => new Promise((resolve) => {
    yieldQueue.push(resolve);
    yieldChannel.port2.postMessage(null);
});

function makeCancellable(model) {
    const forward = model.forward.bind(model);
    model.forward = async (...args) => {
        await nextTask();
        if (active?.cancelled()) throw new Error('Cancelled');
        return forward(...args);
    };
}

async function ensureModel({ model, attempts }, ctx) {
    const key = JSON.stringify({ model, attempts });
    if (recognizer && loadedKey === key) return recognizer;
    await recognizer?.dispose?.();
    recognizer = null;
    loadedKey = null;
    let lastError;
    for (const attempt of attempts) {
        const label = attempt.device === 'webgpu' ? 'GPU' : 'CPU';
        try {
            ctx.status(`Downloading the speech model (${label} build)…`);
            const created = await pipeline('automatic-speech-recognition', model, { ...attempt, progress_callback: ctx.download });
            makeCancellable(created.model);
            if (attempt !== attempts.at(-1)) {
                // A short silent run compiles GPU shaders and proves the GPU build really works.
                ctx.status('Warming up…');
                await created(new Float32Array(SAMPLE_RATE), { return_timestamps: true });
            }
            created.__device = attempt.device;
            recognizer = created;
            loadedKey = key;
            return recognizer;
        } catch (error) {
            lastError = error;
            if (ctx.cancelled()) break;
        }
    }
    throw lastError;
}

// Mirrors the windowing in the Transformers.js pipeline so progress can be reported per window.
function countWindows(length) {
    const window = SAMPLE_RATE * CHUNK_SECONDS;
    const jump = window - 2 * SAMPLE_RATE * STRIDE_SECONDS;
    let count = 1;
    for (let offset = 0; offset + window < length; offset += jump) count++;
    return count;
}

// Transformers.js does not detect the language itself (it assumes English), so ask the decoder
// which language token it expects first. Windows from the start and middle are averaged.
async function detectLanguage(model, audio) {
    const window = CHUNK_SECONDS * SAMPLE_RATE;
    const offsets = audio.length > 3 * window ? [0, Math.floor((audio.length - window) / 2)] : [0];
    const scores = new Float64Array(LANGUAGES.length);
    for (const offset of offsets) {
        const { input_features } = await model.processor(audio.subarray(offset, offset + window));
        const { logits } = await model.model.forward({
            input_features,
            decoder_input_ids: new Tensor('int64', [BigInt(START_TOKEN)], [1, 1])
        });
        const data = logits.to('float32').data;
        const logit = index => data[START_TOKEN + 1 + index];
        const peak = Math.max(...LANGUAGES.map((_, index) => logit(index)));
        const exps = LANGUAGES.map((_, index) => Math.exp(logit(index) - peak));
        const sum = exps.reduce((a, b) => a + b, 0);
        exps.forEach((value, index) => { scores[index] += value / sum; });
    }
    let best = 0;
    scores.forEach((score, index) => { if (score > scores[best]) best = index; });
    if (!Number.isFinite(scores[best])) throw new Error('The language scores were not usable.');
    return LANGUAGES[best];
}

async function recognize(loaded, audio, { language, task }, ctx) {
    const total = countWindows(audio.length);
    const started = performance.now();
    let done = 0;
    let committed = '';
    let current = '';
    let lastEvent = 0;
    const emit = (force = false) => {
        const now = performance.now();
        if (!force && now - lastEvent < EVENT_INTERVAL_MS) return;
        lastEvent = now;
        ctx.event({ done, total, text: `${committed}${current}`.trim(), elapsed: (now - started) / 1000 });
    };
    const streamer = new WhisperTextStreamer(loaded.tokenizer, {
        skip_prompt: true,
        callback_function: (text) => {
            current += text;
            emit();
        },
        on_finalize: () => {
            committed += `${current.trim()} `;
            current = '';
            done++;
            emit(true);
        }
    });
    ctx.status(`Transcribing on your ${loaded.__device === 'webgpu' ? 'GPU' : 'CPU'}…`);
    const output = await loaded(audio, {
        language,
        task,
        chunk_length_s: CHUNK_SECONDS,
        stride_length_s: STRIDE_SECONDS,
        return_timestamps: true,
        streamer
    });
    return {
        text: output.text.trim(),
        chunks: (output.chunks || []).map(chunk => ({
            text: chunk.text.trim(),
            start: chunk.timestamp?.[0] ?? 0,
            end: chunk.timestamp?.[1] ?? null
        })),
        device: loaded.__device,
        language,
        seconds: (performance.now() - started) / 1000
    };
}

serve({
    async load(payload, ctx) {
        const loaded = await ensureModel(payload, ctx);
        return { device: loaded.__device };
    },

    async transcribe({ audio, model, attempts, language, task }, ctx) {
        const loaded = await ensureModel({ model, attempts }, ctx);
        if (ctx.cancelled()) throw new Error('Cancelled');
        active = ctx;
        try {
            let spoken = language;
            if (!spoken) {
                ctx.status('Detecting the spoken language…');
                try {
                    spoken = await detectLanguage(loaded, audio);
                    ctx.event({ language: spoken });
                } catch (error) {
                    if (ctx.cancelled()) throw error;
                    spoken = 'en';
                    ctx.event({ language: spoken, guessed: true });
                }
            }
            return await recognize(loaded, audio, { language: spoken, task }, ctx);
        } finally {
            active = null;
        }
    }
});
