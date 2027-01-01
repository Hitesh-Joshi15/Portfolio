// Module worker: tiled Swin2SR super-resolution off the main thread.
import { pipeline, RawImage, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
import { serve, withTransfer, gpuInfo } from './worker-kit.js';

env.allowLocalModels = false;

const MODELS = {
    classical: { id: 'Xenova/swin2SR-classical-sr-x2-64', scale: 2 },
    compressed: { id: 'Xenova/swin2SR-compressed-sr-x4-48', scale: 4 },
    real: { id: 'Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr', scale: 4 }
};
const TILE = 128;
const OVERLAP = 16;
// Buffer re-use planning fails on these Swin2SR graphs ("Shape mismatch attempting to re-use buffer").
const SESSION_OPTIONS = { graphOptimizationLevel: 'disabled', enableMemPattern: false, enableCpuMemArena: false };

let loaded = null;

async function dispose() {
    const current = loaded;
    loaded = null;
    await current?.recognizer.dispose?.().catch(() => {});
}

// A tiny gradient proves the device and precision really work (no empty or wrong-sized output).
async function validate(recognizer, scale) {
    const size = 64;
    const data = new Uint8ClampedArray(size * size * 3);
    let sum = 0;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const value = 70 + x + y + (((x >> 3) + (y >> 3)) % 2 ? 30 : 0);
            data.fill(value, (y * size + x) * 3, (y * size + x) * 3 + 3);
            sum += value;
        }
    }
    const output = await recognizer(new RawImage(data, size, size, 3));
    if (output.width !== size * scale || output.height !== size * scale || output.channels !== 3) throw new Error('The model returned an unexpected size.');
    let outSum = 0;
    for (let i = 0; i < output.data.length; i++) outSum += output.data[i];
    if (Math.abs(outSum / output.data.length - sum / (size * size)) > 25) throw new Error('The model returned invalid pixels on this device.');
}

async function ensureModel(model, requested, ctx) {
    if (loaded?.model === model && loaded.requested === requested) return loaded;
    await dispose();
    const gpu = requested === 'wasm' ? { available: false, f16: false } : await gpuInfo();
    const attempts = [];
    if (gpu.available && gpu.f16) attempts.push({ device: 'webgpu', dtype: 'fp16' });
    if (gpu.available) attempts.push({ device: 'webgpu', dtype: 'fp32' });
    attempts.push({ device: 'wasm', dtype: 'q8' });
    // The quantised real-world model is the one that fails in ONNX Runtime; the full-precision file (50 MB) is a last resort.
    if (model === 'real') attempts.push({ device: 'wasm', dtype: 'fp32' });
    const { id, scale } = MODELS[model];
    let lastError;
    for (const attempt of attempts) {
        let recognizer = null;
        try {
            ctx.status('Downloading the model…');
            recognizer = await pipeline('image-to-image', id, { ...attempt, session_options: SESSION_OPTIONS, progress_callback: ctx.download });
            ctx.status('Starting the model…');
            await validate(recognizer, scale);
            loaded = { model, requested, recognizer, scale, ...attempt };
            return loaded;
        } catch (error) {
            lastError = error;
            await recognizer?.dispose?.().catch(() => {});
        }
    }
    throw lastError;
}

function axisStarts(length) {
    if (length <= TILE) return [0];
    const stride = TILE - OVERLAP;
    const count = Math.ceil((length - TILE) / stride) + 1;
    return Array.from({ length: count }, (_, i) => Math.min(i * stride, length - TILE));
}

// Copies a tile as RGB, repeating the last row/column so its size is a multiple of 8.
function extract(pixels, width, height, x0, y0, paddedWidth, paddedHeight) {
    const rgb = new Uint8ClampedArray(paddedWidth * paddedHeight * 3);
    for (let y = 0; y < paddedHeight; y++) {
        const sy = Math.min(height - 1, y0 + y);
        for (let x = 0; x < paddedWidth; x++) {
            const s = (sy * width + Math.min(width - 1, x0 + x)) * 4;
            const d = (y * paddedWidth + x) * 3;
            rgb[d] = pixels[s];
            rgb[d + 1] = pixels[s + 1];
            rgb[d + 2] = pixels[s + 2];
        }
    }
    return rgb;
}

// New tile pixels fade in across the overlap with the tiles already placed, so no seam is visible.
function place(out, outWidth, tile, paddedTileWidth, x0, y0, tileWidth, tileHeight, rampX, rampY, scale) {
    const width = tileWidth * scale;
    const height = tileHeight * scale;
    const destX = x0 * scale;
    const destY = y0 * scale;
    for (let y = 0; y < height; y++) {
        const wy = rampY ? Math.min(1, (y + 0.5) / rampY) : 1;
        for (let x = 0; x < width; x++) {
            const wx = rampX ? Math.min(1, (x + 0.5) / rampX) : 1;
            const weight = wx * wy;
            const s = (y * paddedTileWidth * scale + x) * 3;
            const d = ((destY + y) * outWidth + destX + x) * 4;
            if (weight >= 1) {
                out[d] = tile[s];
                out[d + 1] = tile[s + 1];
                out[d + 2] = tile[s + 2];
            } else {
                out[d] += (tile[s] - out[d]) * weight;
                out[d + 1] += (tile[s + 1] - out[d + 1]) * weight;
                out[d + 2] += (tile[s + 2] - out[d + 2]) * weight;
            }
            out[d + 3] = 255;
        }
    }
}

serve({
    async upscale({ model, device, width, height, pixels }, ctx) {
        if (!MODELS[model]) throw new Error('Unknown model.');
        const state = await ensureModel(model, device, ctx);
        const { recognizer, scale } = state;
        const input = new Uint8ClampedArray(pixels);
        const xs = axisStarts(width);
        const ys = axisStarts(height);
        const total = xs.length * ys.length;
        const out = new Uint8ClampedArray(width * scale * height * scale * 4);
        ctx.event({ ready: true, total, device: state.device, dtype: state.dtype });
        let done = 0;
        for (let row = 0; row < ys.length; row++) {
            for (let column = 0; column < xs.length; column++) {
                // Yield so a Stop request can be delivered between tiles.
                await new Promise(resolve => setTimeout(resolve));
                if (ctx.cancelled()) throw new Error('Stopped.');
                const x0 = xs[column];
                const y0 = ys[row];
                const tileWidth = Math.min(TILE, width);
                const tileHeight = Math.min(TILE, height);
                const paddedWidth = Math.ceil(tileWidth / 8) * 8;
                const paddedHeight = Math.ceil(tileHeight / 8) * 8;
                const result = await recognizer(new RawImage(extract(input, width, height, x0, y0, paddedWidth, paddedHeight), paddedWidth, paddedHeight, 3));
                if (result.width !== paddedWidth * scale || result.height !== paddedHeight * scale) throw new Error('The model returned an unexpected tile size.');
                const overlapX = column > 0 ? xs[column - 1] + tileWidth - x0 : 0;
                const overlapY = row > 0 ? ys[row - 1] + tileHeight - y0 : 0;
                place(out, width * scale, result.data, paddedWidth, x0, y0, tileWidth, tileHeight, overlapX * scale, overlapY * scale, scale);
                done++;
                ctx.event({ tile: done, total });
            }
        }
        return withTransfer({ width: width * scale, height: height * scale, pixels: out.buffer, device: state.device, dtype: state.dtype }, [out.buffer]);
    }
});
