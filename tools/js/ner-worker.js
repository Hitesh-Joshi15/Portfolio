// Module worker: finds people, organisations and places with bert-base-NER (about 104 MB quantized).
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
import { serve } from './worker-kit.js';
import { chunkForNer, entitiesFromTokens, propagateEntities } from './pii.js';

env.allowLocalModels = false;

const MODEL = 'Xenova/bert-base-NER';
let classifier = null;

async function ensureModel(ctx) {
    if (classifier) return classifier;
    ctx.status('Downloading the name-detection model…');
    classifier = await pipeline('token-classification', MODEL, { device: 'wasm', dtype: 'q8', progress_callback: ctx.download });
    return classifier;
}

// Single-threaded WASM inference never returns to the event loop, so yield between chunks to let a cancel arrive.
const pause = () => new Promise(resolve => setTimeout(resolve, 0));

serve({
    async load(_, ctx) {
        await ensureModel(ctx);
        return { model: MODEL };
    },

    async scan({ text }, ctx) {
        const model = await ensureModel(ctx);
        const chunks = chunkForNer(text);
        const entities = [];
        for (let i = 0; i < chunks.length; i++) {
            await pause();
            if (ctx.cancelled()) throw new Error('Cancelled');
            const { start, end } = chunks[i];
            const piece = text.slice(start, end);
            const tokens = await model(piece);
            entities.push(...entitiesFromTokens(tokens, piece, { offset: start }));
            ctx.event({ done: i + 1, total: chunks.length });
        }
        return propagateEntities(text, entities);
    },

    // Raw model output for one string, used to check the token format.
    async tokens({ text }, ctx) {
        return (await ensureModel(ctx))(text);
    }
});
