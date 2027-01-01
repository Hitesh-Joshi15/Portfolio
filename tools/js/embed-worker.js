// Module worker: turns text into sentence embeddings (all-MiniLM-L6-v2, about 22 MB quantized).
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
import { serve, withTransfer } from './worker-kit.js';

env.allowLocalModels = false;

const MODEL = 'Xenova/all-MiniLM-L6-v2';
const BATCH = 16;
let extractor = null;

async function ensureModel(ctx) {
    if (extractor) return extractor;
    ctx.status('Downloading the embedding model…');
    extractor = await pipeline('feature-extraction', MODEL, { device: 'wasm', dtype: 'q8', progress_callback: ctx.download });
    return extractor;
}

serve({
    async load(_, ctx) {
        await ensureModel(ctx);
        return { model: MODEL };
    },

    // Returns every vector packed into one Float32Array so it can be transferred without copying.
    async embed({ texts }, ctx) {
        const model = await ensureModel(ctx);
        const dims = 384;
        const data = new Float32Array(texts.length * dims);
        for (let start = 0; start < texts.length; start += BATCH) {
            if (ctx.cancelled()) throw new Error('Cancelled');
            const batch = texts.slice(start, start + BATCH);
            const output = await model(batch, { pooling: 'mean', normalize: true });
            data.set(output.data, start * dims);
            ctx.event({ done: Math.min(start + BATCH, texts.length), total: texts.length });
        }
        return withTransfer({ dims, data }, [data.buffer]);
    }
});
