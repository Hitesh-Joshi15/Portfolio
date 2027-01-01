// Module worker: reads one line of handwriting per image with TrOCR, off the main thread.
import { pipeline, RawImage, InterruptableStoppingCriteria, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
import { serve } from './worker-kit.js';

env.allowLocalModels = false;

const MODELS = {
    small: 'Xenova/trocr-small-handwritten',
    base: 'Xenova/trocr-base-handwritten'
};

let loaded = { key: null, recognizer: null };
let stopper = null;

self.addEventListener('message', ({ data }) => {
    if (data.type === 'cancel') stopper?.interrupt();
});

async function ensureModel(key, ctx) {
    if (loaded.key === key) return loaded.recognizer;
    const previous = loaded.recognizer;
    loaded = { key: null, recognizer: null };
    await previous?.dispose?.().catch(() => {});
    ctx.status('Downloading the model…');
    const recognizer = await pipeline('image-to-text', MODELS[key], {
        device: 'wasm',
        dtype: 'q8',
        progress_callback: ctx.download
    });
    ctx.status('Starting the model…');
    loaded = { key, recognizer };
    return recognizer;
}

serve({
    // lines: [{ width, height, pixels }] where pixels is an RGBA buffer of one cropped, normalised line.
    async recognize({ model, lines }, ctx) {
        if (!MODELS[model]) throw new Error('Unknown model.');
        const recognizer = await ensureModel(model, ctx);
        ctx.event({ ready: true });
        for (let index = 0; index < lines.length; index++) {
            // Yield so a Stop request can be delivered between lines.
            await new Promise(resolve => setTimeout(resolve));
            if (ctx.cancelled()) throw new Error('Stopped.');
            const { width, height, pixels } = lines[index];
            const image = new RawImage(new Uint8ClampedArray(pixels), width, height, 4).rgb();
            stopper = new InterruptableStoppingCriteria();
            let text = '';
            try {
                const [output] = await recognizer(image, { max_new_tokens: 96, num_beams: 1, do_sample: false, stopping_criteria: stopper });
                text = output?.generated_text ?? '';
            } finally {
                stopper = null;
            }
            if (ctx.cancelled()) throw new Error('Stopped.');
            ctx.event({ index, total: lines.length, text: text.trim() });
        }
        return { count: lines.length };
    }
});
