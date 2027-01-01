// Module worker: translates text piece by piece with Opus-MT (one model per language pair)
// or NLLB-200 (one model for 200 languages). Only one model stays loaded at a time.
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
import { serve } from './worker-kit.js';

env.allowLocalModels = false;

let loadedModel = null;
let translator = null;

// Single-threaded WASM inference blocks the worker, so give pending messages (Stop) a turn between pieces.
const channel = new MessageChannel();
const waiting = [];
channel.port1.onmessage = () => waiting.shift()?.();
const nextTask = () => new Promise((resolve) => {
    waiting.push(resolve);
    channel.port2.postMessage(null);
});

async function ensureModel(model, ctx) {
    if (translator && loadedModel === model) return translator;
    await translator?.dispose?.();
    translator = null;
    loadedModel = null;
    ctx.status('Loading the translation model…');
    translator = await pipeline('translation', model, { device: 'wasm', dtype: 'q8', progress_callback: ctx.download });
    loadedModel = model;
    return translator;
}

serve({
    async load({ model }, ctx) {
        await ensureModel(model, ctx);
        return { model };
    },

    // pieces: strings to translate. Each finished piece is reported with ctx.event so a Stop keeps the partial result.
    async translate({ model, pieces, srcLang, tgtLang, prefix = '' }, ctx) {
        const engine = await ensureModel(model, ctx);
        ctx.event({ phase: 'ready' });
        for (let index = 0; index < pieces.length; index++) {
            await nextTask();
            if (ctx.cancelled()) throw new Error('Stopped.');
            const options = { max_new_tokens: Math.min(512, 96 + pieces[index].length * 2) };
            if (srcLang) Object.assign(options, { src_lang: srcLang, tgt_lang: tgtLang });
            const output = await engine(prefix + pieces[index], options);
            const first = Array.isArray(output) ? output[0] : output;
            ctx.event({ index, text: (first?.translation_text ?? '').trim() });
        }
        return { count: pieces.length };
    }
});
