// Kokoro text to speech. kokoro-js bundles its own copy of Transformers.js, so it is loaded
// on demand from the CDN instead of the shared 4.x import used by the other workers.
import { serve } from './worker-kit.js';

const KOKORO_URL = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';
const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const MIN_TRACKED_BYTES = 1_000_000;

let engine = null;
let loading = null;

const nextTask = () => new Promise(resolve => setTimeout(resolve, 0));

function trackDownload(ctx) {
    const files = new Map();
    return (event) => {
        if (event.status !== 'progress' || !event.file || !(event.total >= MIN_TRACKED_BYTES)) return;
        files.set(event.file, { loaded: event.loaded, total: event.total });
        let loaded = 0;
        let total = 0;
        for (const file of files.values()) {
            loaded += file.loaded;
            total += file.total;
        }
        ctx.progress(loaded, total);
    };
}

async function loadEngine(ctx) {
    ctx.status('Loading the voice engine…');
    const { KokoroTTS } = await import(KOKORO_URL);
    const tts = await KokoroTTS.from_pretrained(MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: trackDownload(ctx)
    });
    ctx.status('Starting the voice model…');
    return tts;
}

serve({
    async load(_payload, ctx) {
        if (!engine) {
            loading ??= loadEngine(ctx).finally(() => { loading = null; });
            engine = await loading;
        }
        return { voices: Object.keys(engine.voices || {}) };
    },

    async speak({ sentences, voice, speed }, ctx) {
        if (!engine) throw new Error('The voice model is not loaded yet.');
        let done = 0;
        let failure = '';
        for (let index = 0; index < sentences.length; index++) {
            await nextTask();
            if (ctx.cancelled()) return { done, stopped: true, failure };
            try {
                const audio = await engine.generate(sentences[index], { voice, speed });
                ctx.event({ index, total: sentences.length, samples: audio.audio, rate: audio.sampling_rate });
                done++;
            } catch (error) {
                failure = error?.message || String(error);
                ctx.event({ index, total: sentences.length, skipped: true });
            }
        }
        return { done, stopped: false, failure };
    }
});
