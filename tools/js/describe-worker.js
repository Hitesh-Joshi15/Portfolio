// Module worker: runs Florence-2 (captions, object detection, OCR) off the main thread.
import {
    AutoProcessor, AutoTokenizer, Florence2ForConditionalGeneration, InterruptableStoppingCriteria, RawImage, env
} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
import { serve, gpuInfo } from './worker-kit.js';

env.allowLocalModels = false;

const MODEL = 'onnx-community/Florence-2-base-ft';
// 8-bit weights for the CPU (about 263 MB); fp16 vision/embeddings with 4-bit encoder/decoder for WebGPU (about 340 MB).
const DTYPES = {
    wasm: { embed_tokens: 'q8', vision_encoder: 'q8', encoder_model: 'q8', decoder_model_merged: 'q8' },
    webgpu: { embed_tokens: 'fp16', vision_encoder: 'fp16', encoder_model: 'q4', decoder_model_merged: 'q4' }
};
const MAX_TOKENS = {
    '<CAPTION>': 64,
    '<DETAILED_CAPTION>': 160,
    '<MORE_DETAILED_CAPTION>': 256,
    '<OD>': 320,
    '<OCR>': 512
};

let loaded = null;
let stopper = null;

self.addEventListener('message', ({ data }) => {
    if (data.type === 'cancel') stopper?.interrupt();
});

async function dispose() {
    const current = loaded;
    loaded = null;
    await current?.model.dispose?.().catch(() => {});
}

async function generate(state, task, image, maxTokens) {
    const { model, processor, tokenizer } = state;
    const textInputs = tokenizer(processor.construct_prompts(task));
    const visionInputs = await processor(image);
    stopper = new InterruptableStoppingCriteria();
    try {
        const ids = await model.generate({
            ...textInputs,
            ...visionInputs,
            max_new_tokens: maxTokens,
            num_beams: 1,
            do_sample: false,
            stopping_criteria: stopper
        });
        return tokenizer.batch_decode(ids, { skip_special_tokens: false })[0];
    } finally {
        stopper = null;
    }
}

// A tiny first run compiles the GPU shaders and proves the device really works.
async function warmUp(state) {
    const blank = new RawImage(new Uint8ClampedArray(64 * 64 * 3).fill(200), 64, 64, 3);
    await generate(state, '<CAPTION>', blank, 2);
}

serve({
    async load({ device }, ctx) {
        if (loaded?.requested === device) return { device: loaded.device };
        await dispose();
        const gpu = device === 'wasm' ? { available: false } : await gpuInfo();
        const attempts = gpu.available && gpu.f16 ? ['webgpu', 'wasm'] : ['wasm'];
        ctx.status('Downloading the model…');
        const [processor, tokenizer] = await Promise.all([
            AutoProcessor.from_pretrained(MODEL),
            AutoTokenizer.from_pretrained(MODEL)
        ]);
        let lastError;
        for (const target of attempts) {
            let model = null;
            try {
                model = await Florence2ForConditionalGeneration.from_pretrained(MODEL, {
                    dtype: DTYPES[target],
                    device: target,
                    progress_callback: ctx.download
                });
                const state = { requested: device, device: target, model, processor, tokenizer };
                ctx.status('Starting the model…');
                await warmUp(state);
                loaded = state;
                return { device: target };
            } catch (error) {
                lastError = error;
                await model?.dispose?.().catch(() => {});
            }
        }
        throw lastError;
    },

    // Boxes are returned as fractions of the image (0 to 1) so the page can draw them at any size.
    async run({ task, width, height, pixels }, ctx) {
        if (!loaded) throw new Error('The model is not loaded yet.');
        const image = new RawImage(new Uint8ClampedArray(pixels), width, height, 4).rgb();
        const text = await generate(loaded, task, image, MAX_TOKENS[task] ?? 128);
        if (ctx.cancelled()) throw new Error('Stopped.');
        const parsed = loaded.processor.post_process_generation(text, task, image.size)[task];
        if (task !== '<OD>') return { task, text: String(parsed ?? '').replaceAll('<pad>', '').trim() };
        const clamp = value => Math.min(1, Math.max(0, value));
        const objects = (parsed?.bboxes ?? []).map((box, index) => ({
            label: String(parsed.labels?.[index] ?? 'object').trim() || 'object',
            box: [clamp(box[0] / width), clamp(box[1] / height), clamp(box[2] / width), clamp(box[3] / height)]
        }));
        return { task, objects };
    }
});
