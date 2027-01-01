// Module worker: runs the background-removal model off the main thread.
import { pipeline, env, RawImage } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

env.allowLocalModels = false;

const MODELS = {
    portrait: { id: 'Xenova/modnet', dtype: () => 'fp32' },
    general: { id: 'onnx-community/BiRefNet_lite-ONNX', dtype: gpu => (gpu.f16 ? 'fp16' : 'fp32') }
};

let loaded = { key: null, segmenter: null, device: null };

async function gpuInfo() {
    try {
        const adapter = await navigator.gpu?.requestAdapter();
        return adapter ? { available: true, f16: adapter.features.has('shader-f16') } : { available: false, f16: false };
    } catch {
        return { available: false, f16: false };
    }
}

function onProgress(event) {
    if (event.status === 'progress_total') {
        self.postMessage({ type: 'progress', loaded: event.loaded, total: event.total });
    }
}

async function load(key) {
    if (loaded.key === key) return loaded;
    await loaded.segmenter?.dispose?.();
    loaded = { key: null, segmenter: null, device: null };
    const model = MODELS[key];
    const gpu = await gpuInfo();
    const attempts = gpu.available
        ? [{ device: 'webgpu', dtype: model.dtype(gpu) }, { device: 'wasm', dtype: model.dtype({ f16: false }) }]
        : [{ device: 'wasm', dtype: model.dtype({ f16: false }) }];
    let lastError;
    for (const attempt of attempts) {
        try {
            self.postMessage({ type: 'status', message: 'Downloading model…' });
            const segmenter = await pipeline('background-removal', model.id, { ...attempt, progress_callback: onProgress });
            loaded = { key, segmenter, device: attempt.device };
            return loaded;
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError;
}

self.onmessage = async ({ data }) => {
    if (data.type !== 'run') return;
    try {
        const { segmenter, device } = await load(data.model);
        self.postMessage({ type: 'status', message: `Removing background (${device === 'webgpu' ? 'GPU' : 'CPU'})…` });
        const input = new RawImage(new Uint8ClampedArray(data.pixels), data.width, data.height, 4);
        const result = await segmenter(input);
        const image = (Array.isArray(result) ? result[0] : result).rgba();
        const view = image.data;
        const pixels = view.byteOffset === 0 && view.byteLength === view.buffer.byteLength ? view.buffer : view.slice().buffer;
        self.postMessage({ type: 'result', width: image.width, height: image.height, pixels, device }, [pixels]);
    } catch (error) {
        self.postMessage({ type: 'error', message: error?.message || String(error) });
    }
};
