import {
    initPage, setupDropzone, decodeImage, imageSize, baseName, formatBytes,
    copyText, downloadBlob, setStatus, setProgress, errorMessage
} from './common.js';
import { createWorkerClient } from './ai-client.js';

initPage();

const $ = id => document.getElementById(id);
const status = $('status');
const progress = $('progress');
const view = $('view');
const readButton = $('read');
const stopButton = $('stop');
const modelSelect = $('model');
const modeSelect = $('mode');
const sensitivity = $('sensitivity');
const straighten = $('straighten');
const linesList = $('lines');

const WORK_SIDE = 2000;
const VIEW_SIDE = 1600;
const MODEL_HEIGHT = 96;
const THUMB_HEIGHT = 88;
const MIN_ASPECT = 6;
const MAX_ASPECT = 18;
const FORCE_STOP_MS = 3000;

const MODEL_NOTES = {
    small: 'Small model: about 61 MB (22 MB encoder + 39 MB decoder, 8-bit). It downloads the first time you press "Read handwriting", then your browser keeps it.',
    base: 'Base model: about 322 MB (84 MB encoder + 238 MB decoder, 8-bit), roughly five times the size of Small and noticeably slower on a CPU. It can read untidy writing a little better. Try Small first.'
};

const client = createWorkerClient(new URL('./trocr-worker.js', import.meta.url), { status, progress });

let bitmap = null;
let sourceName = 'handwriting';
let prepared = null;
let analysis = null;
let lines = [];
let busy = false;
let job = null;
let highlight = -1;

/* ---------- Image preparation (illumination, tilt) ---------- */

function smoothGrid(grid, gw, gh, useMax) {
    const out = new Float32Array(grid.length);
    for (let gy = 0; gy < gh; gy++) {
        for (let gx = 0; gx < gw; gx++) {
            let acc = 0;
            let count = 0;
            for (let dy = -1; dy <= 1; dy++) {
                const y = gy + dy;
                if (y < 0 || y >= gh) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    const x = gx + dx;
                    if (x < 0 || x >= gw) continue;
                    const value = grid[y * gw + x];
                    acc = useMax ? Math.max(acc, value) : acc + value;
                    count++;
                }
            }
            out[gy * gw + gx] = useMax ? acc : acc / count;
        }
    }
    return out;
}

function axisSamples(length, block, cells) {
    const index = new Int32Array(length);
    const fraction = new Float32Array(length);
    for (let i = 0; i < length; i++) {
        const f = Math.min(cells - 1, Math.max(0, (i + 0.5) / block - 0.5));
        const base = Math.min(Math.max(0, cells - 2), Math.floor(f));
        index[i] = base;
        fraction[i] = cells > 1 ? f - base : 0;
    }
    return { index, fraction };
}

// Paper brightness is estimated from block maxima, so shadows and uneven light cancel out.
// The result is "darkness" from 0 (paper) to 255 (black ink).
function darkness(gray, width, height) {
    const block = Math.max(8, Math.round(Math.max(width, height) / 90));
    const gw = Math.ceil(width / block);
    const gh = Math.ceil(height / block);
    let grid = new Float32Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) {
        const yEnd = Math.min(height, (gy + 1) * block);
        for (let gx = 0; gx < gw; gx++) {
            const xEnd = Math.min(width, (gx + 1) * block);
            let max = 0;
            for (let y = gy * block; y < yEnd; y++) {
                const row = y * width;
                for (let x = gx * block; x < xEnd; x++) if (gray[row + x] > max) max = gray[row + x];
            }
            grid[gy * gw + gx] = max;
        }
    }
    grid = smoothGrid(smoothGrid(smoothGrid(grid, gw, gh, true), gw, gh, false), gw, gh, false);
    const columns = axisSamples(width, block, gw);
    const rows = axisSamples(height, block, gh);
    const dark = new Uint8Array(width * height);
    const next = Math.min(1, gw - 1);
    for (let y = 0; y < height; y++) {
        const r0 = rows.index[y] * gw;
        const r1 = Math.min(gh - 1, rows.index[y] + 1) * gw;
        const fy = rows.fraction[y];
        const offset = y * width;
        for (let x = 0; x < width; x++) {
            const c0 = columns.index[x];
            const c1 = Math.min(gw - 1, c0 + next);
            const fx = columns.fraction[x];
            const top = grid[r0 + c0] * (1 - fx) + grid[r0 + c1] * fx;
            const bottom = grid[r1 + c0] * (1 - fx) + grid[r1 + c1] * fx;
            const paper = Math.max(40, top * (1 - fy) + bottom * fy);
            const value = 255 * (1 - gray[offset + x] / paper);
            dark[offset + x] = value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value);
        }
    }
    return dark;
}

function prepare(source) {
    const size = imageSize(source);
    const scale = Math.min(1, WORK_SIDE / Math.max(size.width, size.height));
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    const gray = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
    const dark = darkness(gray, width, height);
    const upright = { width, height, dark };
    const tilt = estimateTilt(buildInk(upright, inkThreshold(dark, 50)), width, height);
    return { width, height, dark, tilt, straight: null };
}

function otsuThreshold(dark) {
    const histogram = new Float64Array(256);
    let total = 0;
    for (let i = 0; i < dark.length; i += 3) {
        histogram[dark[i]]++;
        total++;
    }
    let sumAll = 0;
    for (let t = 0; t < 256; t++) sumAll += t * histogram[t];
    let weightBack = 0;
    let sumBack = 0;
    let best = -1;
    let threshold = 0;
    for (let t = 0; t < 256; t++) {
        weightBack += histogram[t];
        if (!weightBack) continue;
        const weightFront = total - weightBack;
        if (!weightFront) break;
        sumBack += t * histogram[t];
        const meanBack = sumBack / weightBack;
        const meanFront = (sumAll - sumBack) / weightFront;
        const between = weightBack * weightFront * (meanBack - meanFront) ** 2;
        if (between > best) {
            best = between;
            threshold = t;
        }
    }
    return threshold;
}

// Sensitivity 50 uses 60% of Otsu's threshold; every 25 steps doubles or halves it.
function inkThreshold(dark, sensitivityValue) {
    const factor = 0.6 * 2 ** ((50 - sensitivityValue) / 25);
    return Math.min(220, Math.max(10, Math.round(otsuThreshold(dark) * factor)));
}

// Returns 1 for ink: thresholded, with an outer margin ignored (page edges), isolated specks
// removed and long horizontal runs (ruled lines) cleared.
function buildInk({ width, height, dark }, threshold) {
    const marginX = Math.max(1, Math.round(width * 0.012));
    const marginY = Math.max(1, Math.round(height * 0.012));
    const raw = new Uint8Array(width * height);
    for (let y = marginY; y < height - marginY; y++) {
        const row = y * width;
        for (let x = marginX; x < width - marginX; x++) if (dark[row + x] >= threshold) raw[row + x] = 1;
    }
    const ink = new Uint8Array(width * height);
    for (let y = 1; y < height - 1; y++) {
        const row = y * width;
        for (let x = 1; x < width - 1; x++) {
            const i = row + x;
            if (!raw[i]) continue;
            const neighbours = raw[i - 1] + raw[i + 1] + raw[i - width - 1] + raw[i - width] + raw[i - width + 1]
                + raw[i + width - 1] + raw[i + width] + raw[i + width + 1];
            if (neighbours >= 2) ink[i] = 1;
        }
    }
    const longest = Math.round(width * 0.3);
    for (let y = 0; y < height; y++) {
        const row = y * width;
        let x = 0;
        while (x < width) {
            if (!ink[row + x]) {
                x++;
                continue;
            }
            const start = x;
            let last = x;
            x++;
            while (x < width && x - last <= 3) {
                if (ink[row + x]) last = x;
                x++;
            }
            if (last - start + 1 >= longest) ink.fill(0, row + start, row + last + 1);
        }
    }
    return ink;
}

// Finds the rotation (degrees, clockwise) that makes the writing lines horizontal by
// maximising how sharply ink piles up into rows.
function estimateTilt(ink, width, height) {
    let total = 0;
    for (let i = 0; i < ink.length; i++) total += ink[i];
    if (total < 300) return 0;
    const stride = Math.max(1, Math.floor(total / 30000));
    const xs = [];
    const ys = [];
    let seen = 0;
    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
            if (ink[row + x] && seen++ % stride === 0) {
                xs.push(x - width / 2);
                ys.push(y - height / 2);
            }
        }
    }
    const offset = (width + height) / 2 + 2;
    const bins = new Float64Array(Math.ceil(width + height) / 2 + 6 | 0);
    const score = (degrees) => {
        const radians = degrees * Math.PI / 180;
        const sin = Math.sin(radians);
        const cos = Math.cos(radians);
        bins.fill(0);
        for (let i = 0; i < xs.length; i++) bins[((xs[i] * sin + ys[i] * cos + offset) / 2) | 0]++;
        let sum = 0;
        for (let i = 0; i < bins.length; i++) sum += bins[i] * bins[i];
        return sum;
    };
    const level = score(0);
    let best = 0;
    let bestScore = level;
    for (let degrees = -7; degrees <= 7; degrees += 0.5) {
        const value = score(degrees);
        if (value > bestScore) {
            bestScore = value;
            best = degrees;
        }
    }
    const coarse = best;
    for (let degrees = coarse - 0.5; degrees <= coarse + 0.5; degrees += 0.1) {
        const value = score(degrees);
        if (value > bestScore) {
            bestScore = value;
            best = degrees;
        }
    }
    return bestScore < level * 1.03 || Math.abs(best) < 0.3 ? 0 : Math.round(best * 10) / 10;
}

function rotateDark({ width, height, dark }, degrees) {
    const radians = degrees * Math.PI / 180;
    const sin = Math.sin(radians);
    const cos = Math.cos(radians);
    const out = new Uint8Array(width * height);
    const cx = (width - 1) / 2;
    const cy = (height - 1) / 2;
    for (let y = 0; y < height; y++) {
        const dy = y - cy;
        for (let x = 0; x < width; x++) {
            const dx = x - cx;
            const sx = dx * cos + dy * sin + cx;
            const sy = -dx * sin + dy * cos + cy;
            if (sx < 0 || sy < 0 || sx > width - 1 || sy > height - 1) continue;
            const x0 = sx | 0;
            const y0 = sy | 0;
            const x1 = Math.min(width - 1, x0 + 1);
            const y1 = Math.min(height - 1, y0 + 1);
            const fx = sx - x0;
            const fy = sy - y0;
            const top = dark[y0 * width + x0] * (1 - fx) + dark[y0 * width + x1] * fx;
            const bottom = dark[y1 * width + x0] * (1 - fx) + dark[y1 * width + x1] * fx;
            out[y * width + x] = Math.round(top * (1 - fy) + bottom * fy);
        }
    }
    return out;
}

function currentMap() {
    const { width, height } = prepared;
    if (straighten.checked && prepared.tilt) {
        prepared.straight ||= rotateDark(prepared, prepared.tilt);
        return { width, height, dark: prepared.straight };
    }
    return { width, height, dark: prepared.dark };
}

/* ---------- Line finding ---------- */

function gaussian(values, sigma) {
    const radius = Math.max(1, Math.ceil(sigma * 3));
    const kernel = new Float32Array(radius * 2 + 1);
    let sum = 0;
    for (let i = -radius; i <= radius; i++) {
        kernel[i + radius] = Math.exp(-(i * i) / (2 * sigma * sigma));
        sum += kernel[i + radius];
    }
    const out = new Float32Array(values.length);
    for (let i = 0; i < values.length; i++) {
        let acc = 0;
        for (let j = -radius; j <= radius; j++) {
            const k = i + j;
            if (k >= 0 && k < values.length) acc += values[k] * kernel[j + radius];
        }
        out[i] = acc / sum;
    }
    return out;
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
}

// Typical distance between lines from the autocorrelation of the row profile (0 if not clear).
function linePitch(profile) {
    const n = profile.length;
    let mean = 0;
    for (const value of profile) mean += value;
    mean /= n;
    const centred = Float32Array.from(profile, value => value - mean);
    let energy = 0;
    for (const value of centred) energy += value * value;
    if (!energy) return 0;
    const minLag = Math.max(10, Math.round(n * 0.012));
    const maxLag = Math.floor(n / 2);
    const corr = new Float32Array(maxLag + 2);
    let top = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
        let acc = 0;
        for (let i = 0; i + lag < n; i++) acc += centred[i] * centred[i + lag];
        corr[lag] = acc / energy;
        if (corr[lag] > top) top = corr[lag];
    }
    if (top < 0.3) return 0;
    for (let lag = minLag + 1; lag < maxLag; lag++) {
        if (corr[lag] >= top * 0.85 && corr[lag] >= corr[lag - 1] && corr[lag] >= corr[lag + 1]) return lag;
    }
    return 0;
}

function splitTall(profile, start, end, reference) {
    if (end - start < reference * 1.7) return [[start, end]];
    const margin = Math.max(3, Math.round(reference * 0.4));
    if (end - start < margin * 2 + 2) return [[start, end]];
    const prefix = new Float32Array(end - start);
    const suffix = new Float32Array(end - start);
    let run = 0;
    for (let i = 0; i < prefix.length; i++) prefix[i] = run = Math.max(run, profile[start + i]);
    run = 0;
    for (let i = prefix.length - 1; i >= 0; i--) suffix[i] = run = Math.max(run, profile[start + i]);
    let best = -1;
    let bestRatio = 1;
    for (let i = margin; i < prefix.length - margin; i++) {
        const ratio = profile[start + i] / Math.max(1e-6, Math.min(prefix[i], suffix[i]));
        if (ratio < bestRatio) {
            bestRatio = ratio;
            best = start + i;
        }
    }
    if (best < 0 || bestRatio >= 0.72) return [[start, end]];
    return [...splitTall(profile, start, best, reference), ...splitTall(profile, best, end, reference)];
}

function valleyBetween(profile, from, to) {
    if (to <= from) return from;
    let low = Infinity;
    for (let y = from; y < to; y++) low = Math.min(low, profile[y]);
    const hits = [];
    for (let y = from; y < to; y++) if (profile[y] <= low + 1e-3) hits.push(y);
    return hits[Math.floor(hits.length / 2)];
}

function horizontalExtent(ink, width, y0, y1) {
    const columns = new Uint32Array(width);
    let total = 0;
    for (let y = y0; y < y1; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
            if (ink[row + x]) {
                columns[x]++;
                total++;
            }
        }
    }
    if (!total) return null;
    const cut = Math.floor(total * 0.002);
    let accumulated = 0;
    let x0 = 0;
    for (let x = 0; x < width; x++) {
        accumulated += columns[x];
        if (accumulated > cut) {
            x0 = x;
            break;
        }
    }
    accumulated = 0;
    let x1 = width - 1;
    for (let x = width - 1; x >= 0; x--) {
        accumulated += columns[x];
        if (accumulated > cut) {
            x1 = x;
            break;
        }
    }
    return { x0, x1: x1 + 1, total };
}

function findLines(ink, width, height) {
    const rows = new Float32Array(height);
    for (let y = 0; y < height; y++) {
        const row = y * width;
        let count = 0;
        for (let x = 0; x < width; x++) count += ink[row + x];
        rows[y] = count;
    }
    const profile = gaussian(rows, Math.max(1.5, height / 500));
    const busyRows = Array.from(profile).filter(value => value > 1).sort((a, b) => a - b);
    if (busyRows.length < 3) return [];
    const p90 = busyRows[Math.floor(busyRows.length * 0.9)];
    const high = Math.max(width * 0.006, 0.07 * p90);

    let cores = [];
    let start = -1;
    for (let y = 0; y <= height; y++) {
        const above = y < height && profile[y] > high;
        if (above && start < 0) start = y;
        if (!above && start >= 0) {
            cores.push([start, y]);
            start = -1;
        }
    }
    if (!cores.length) return [];

    let typical = median(cores.map(([a, b]) => b - a));
    const merged = [cores[0]];
    for (const core of cores.slice(1)) {
        const last = merged[merged.length - 1];
        if (core[0] - last[1] <= Math.max(2, typical * 0.08)) last[1] = core[1];
        else merged.push(core);
    }
    cores = merged;
    typical = median(cores.map(([a, b]) => b - a));
    const pitch = linePitch(profile);
    const reference = cores.length >= 3 || !pitch ? typical : Math.min(typical, pitch * 0.95);
    cores = cores.flatMap(([a, b]) => splitTall(profile, a, b, reference));
    const smallest = Math.max(5, typical * 0.25);
    cores = cores.filter(([a, b]) => b - a >= smallest || cores.length === 1);

    const low = high * 0.3;
    const bands = cores.map(([a, b], i) => {
        const limitTop = i > 0 ? valleyBetween(profile, cores[i - 1][1], a) : 0;
        const limitBottom = i < cores.length - 1 ? valleyBetween(profile, b, cores[i + 1][0]) : height;
        let top = a;
        let bottom = b;
        while (top > limitTop && profile[top - 1] > low) top--;
        while (bottom < limitBottom && profile[bottom] > low) bottom++;
        return [top, bottom];
    });

    const found = [];
    for (const [top, bottom] of bands) {
        const extent = horizontalExtent(ink, width, top, bottom);
        if (!extent || extent.x1 - extent.x0 < Math.max(12, width * 0.015) || extent.total < 40) continue;
        found.push({ x0: extent.x0, x1: extent.x1, y0: top, y1: bottom });
    }
    return found;
}

function wholeImageLine(ink, width, height) {
    const extent = horizontalExtent(ink, width, 0, height);
    if (!extent) return [{ x0: 0, x1: width, y0: 0, y1: height }];
    let y0 = 0;
    let y1 = height;
    const cut = Math.floor(extent.total * 0.002);
    let accumulated = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) accumulated += ink[y * width + x];
        if (accumulated > cut) {
            y0 = y;
            break;
        }
    }
    accumulated = 0;
    for (let y = height - 1; y >= 0; y--) {
        for (let x = 0; x < width; x++) accumulated += ink[y * width + x];
        if (accumulated > cut) {
            y1 = y + 1;
            break;
        }
    }
    return [{ x0: extent.x0, x1: extent.x1, y0, y1 }];
}

/* ---------- Cropping lines for the model ---------- */

function percentile(histogram, fraction) {
    let total = 0;
    for (const count of histogram) total += count;
    let acc = 0;
    for (let v = 0; v < 256; v++) {
        acc += histogram[v];
        if (acc >= total * fraction) return v;
    }
    return 255;
}

// Draws one rectangle of the corrected page as white-background grey at a fixed height. Short
// crops are padded on the right toward a line-like shape, which is what the model was trained on.
function renderCrop(map, rect, targetHeight, minAspect) {
    const cw = rect.x1 - rect.x0;
    const ch = rect.y1 - rect.y0;
    const pixels = new Uint8ClampedArray(cw * ch * 4);
    const histogram = new Uint32Array(256);
    for (let y = 0; y < ch; y++) {
        const row = (rect.y0 + y) * map.width + rect.x0;
        for (let x = 0; x < cw; x++) histogram[255 - map.dark[row + x]]++;
    }
    const low = percentile(histogram, 0.01);
    const high = percentile(histogram, 0.9);
    const span = high - low;
    for (let y = 0; y < ch; y++) {
        const row = (rect.y0 + y) * map.width + rect.x0;
        for (let x = 0; x < cw; x++) {
            let value = 255 - map.dark[row + x];
            if (span >= 24) value = Math.min(255, Math.max(0, ((value - low) * 255) / span));
            const p = (y * cw + x) * 4;
            pixels[p] = pixels[p + 1] = pixels[p + 2] = value;
            pixels[p + 3] = 255;
        }
    }
    const source = document.createElement('canvas');
    source.width = cw;
    source.height = ch;
    source.getContext('2d').putImageData(new ImageData(pixels, cw, ch), 0, 0);
    const drawnWidth = Math.max(1, Math.round(cw * targetHeight / ch));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(drawnWidth, Math.round(minAspect * targetHeight));
    canvas.height = targetHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, cw, ch, 0, 0, drawnWidth, targetHeight);
    return canvas;
}

function splitRange(columns, x0, x1, maxWidth) {
    if (x1 - x0 <= maxWidth) return [[x0, x1]];
    const from = x0 + Math.round((x1 - x0) * 0.3);
    const to = x0 + Math.round((x1 - x0) * 0.7);
    let gapStart = -1;
    let gapLength = 0;
    let runStart = -1;
    for (let x = from; x < to; x++) {
        if (columns[x] === 0) {
            if (runStart < 0) runStart = x;
            if (x - runStart + 1 > gapLength) {
                gapLength = x - runStart + 1;
                gapStart = runStart;
            }
        } else {
            runStart = -1;
        }
    }
    let cut = gapStart + Math.floor(gapLength / 2);
    if (gapLength < 3) {
        let least = Infinity;
        for (let x = from; x < to; x++) {
            if (columns[x] < least) {
                least = columns[x];
                cut = x;
            }
        }
    }
    return [...splitRange(columns, x0, cut, maxWidth), ...splitRange(columns, cut, x1, maxWidth)];
}

// One or more crop rectangles for a line; very long lines are cut at the widest gap between words.
function cropRects(index) {
    const line = lines[index];
    const { map, ink } = analysis;
    const height = line.y1 - line.y0;
    const pad = Math.round(Math.min(40, Math.max(4, height * 0.2)));
    const sidePad = Math.round(Math.min(80, Math.max(8, height * 0.6)));
    const gapAbove = index > 0 ? line.y0 - lines[index - 1].y1 : Infinity;
    const gapBelow = index < lines.length - 1 ? lines[index + 1].y0 - line.y1 : Infinity;
    const y0 = Math.max(0, line.y0 - Math.min(pad, Math.max(0, Math.floor(gapAbove / 2))));
    const y1 = Math.min(map.height, line.y1 + Math.min(pad, Math.max(0, Math.floor(gapBelow / 2))));
    const x0 = Math.max(0, line.x0 - sidePad);
    const x1 = Math.min(map.width, line.x1 + sidePad);
    const columns = new Uint32Array(map.width);
    for (let y = line.y0; y < line.y1; y++) {
        const row = y * map.width;
        for (let x = 0; x < map.width; x++) columns[x] += ink[row + x];
    }
    return splitRange(columns, x0, x1, MAX_ASPECT * (y1 - y0)).map(([a, b]) => ({ x0: a, x1: b, y0, y1 }));
}

/* ---------- Page state and drawing ---------- */

const activeLines = () => lines.map((line, index) => ({ line, index })).filter(({ line }) => !line.skipped);

function combinedText() {
    return activeLines().map(({ line }) => line.text.trim()).filter(Boolean).join('\n');
}

function updateCombined() {
    const text = combinedText();
    $('combined').textContent = text || 'Nothing has been read yet.';
}

function refresh() {
    readButton.disabled = busy || !activeLines().length;
    stopButton.hidden = !busy;
    stopButton.disabled = false;
    for (const control of [modelSelect, modeSelect, sensitivity, straighten]) control.disabled = busy;
    sensitivity.disabled = busy || modeSelect.value === 'one';
    for (const field of linesList.querySelectorAll('textarea, input')) field.disabled = busy;
}

function setBusy(value) {
    busy = value;
    refresh();
}

function drawView() {
    if (!bitmap) return;
    const size = imageSize(bitmap);
    const k = Math.min(1, VIEW_SIDE / Math.max(size.width, size.height));
    view.width = Math.max(1, Math.round(size.width * k));
    view.height = Math.max(1, Math.round(size.height * k));
    const context = view.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, view.width, view.height);
    context.save();
    if (straighten.checked && prepared.tilt) {
        context.translate(view.width / 2, view.height / 2);
        context.rotate(prepared.tilt * Math.PI / 180);
        context.translate(-view.width / 2, -view.height / 2);
    }
    context.drawImage(bitmap, 0, 0, view.width, view.height);
    context.restore();

    const scale = view.width / prepared.width;
    const shown = view.getBoundingClientRect().width;
    const unit = shown > 0 ? Math.max(1, view.width / shown) : 1;
    const fontSize = Math.round(13 * unit);
    context.font = `700 ${fontSize}px "Source Sans 3", "Segoe UI", system-ui, sans-serif`;
    context.textBaseline = 'middle';
    context.lineJoin = 'round';
    lines.forEach((line, index) => {
        const x = line.x0 * scale;
        const y = line.y0 * scale;
        const width = (line.x1 - line.x0) * scale;
        const height = (line.y1 - line.y0) * scale;
        const active = index === highlight;
        const colour = line.skipped ? '#6b7280' : active ? '#e11d48' : '#2563eb';
        context.lineWidth = Math.max(2, (active ? 3 : 2) * unit);
        context.strokeStyle = colour;
        context.setLineDash(line.skipped ? [6 * unit, 4 * unit] : []);
        if (active) {
            context.fillStyle = 'rgba(225, 29, 72, 0.14)';
            context.fillRect(x, y, width, height);
        }
        context.strokeRect(x, y, width, height);
        context.setLineDash([]);
        const label = String(index + 1);
        const tagWidth = context.measureText(label).width + fontSize * 0.7;
        const tagHeight = fontSize * 1.45;
        const tagX = Math.max(0, x - context.lineWidth / 2);
        const tagY = Math.min(Math.max(0, y - tagHeight), view.height - tagHeight);
        context.fillStyle = colour;
        context.fillRect(tagX, tagY, tagWidth, tagHeight);
        context.fillStyle = '#ffffff';
        context.fillText(label, tagX + fontSize * 0.35, tagY + tagHeight / 2 + 1);
    });
    view.setAttribute('aria-label', lines.length
        ? `Your image with ${lines.length} detected line${lines.length === 1 ? '' : 's'} outlined and numbered`
        : 'Your image');
}

function setHighlight(index) {
    if (highlight === index) return;
    highlight = index;
    for (const [i, item] of Array.from(linesList.children).entries()) item.classList.toggle('is-active', i === index);
    drawView();
}

let resizeTimer = 0;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawView, 150);
});

function fitField(field) {
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight + 2}px`;
}

function buildRow(line, index) {
    const item = document.createElement('li');
    item.className = 'h-line';
    const thumb = renderCrop(analysis.map, cropRects(index).reduce((whole, rect) => ({
        x0: Math.min(whole.x0, rect.x0), x1: Math.max(whole.x1, rect.x1), y0: rect.y0, y1: rect.y1
    })), THUMB_HEIGHT, 0);
    thumb.className = 'h-thumb';
    thumb.setAttribute('aria-hidden', 'true');

    const main = document.createElement('div');
    main.className = 'h-line-main';
    const label = document.createElement('label');
    label.htmlFor = `line-${index}`;
    label.textContent = `Line ${index + 1}`;
    const field = document.createElement('textarea');
    field.id = `line-${index}`;
    field.rows = 1;
    field.spellcheck = false;
    field.placeholder = 'Not read yet';
    field.value = line.text;
    field.addEventListener('input', () => {
        line.text = field.value.replace(/\s*\n\s*/g, ' ');
        fitField(field);
        updateCombined();
    });
    field.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        linesList.children[index + 1]?.querySelector('textarea')?.focus();
    });
    field.addEventListener('focus', () => setHighlight(index));
    field.addEventListener('blur', () => {
        if (!busy) setHighlight(-1);
    });
    main.append(label, field);

    const skip = document.createElement('label');
    skip.className = 't-check h-skip';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = line.skipped;
    box.setAttribute('aria-label', `Skip line ${index + 1}`);
    box.addEventListener('change', () => {
        line.skipped = box.checked;
        item.classList.toggle('is-skipped', line.skipped);
        updateCombined();
        refresh();
        drawView();
    });
    skip.append(box, ' Skip');
    item.classList.toggle('is-skipped', line.skipped);
    item.append(thumb, main, skip);
    return item;
}

function renderLines() {
    const hasLines = lines.length > 0;
    linesList.hidden = !hasLines;
    $('combinedBlock').hidden = !hasLines;
    $('resultsEmpty').hidden = hasLines;
    linesList.replaceChildren(...lines.map(buildRow));
    for (const field of linesList.querySelectorAll('textarea')) fitField(field);
    updateCombined();
    refresh();
}

function segment({ keepText = false } = {}) {
    if (!prepared) return;
    const map = currentMap();
    const threshold = inkThreshold(map.dark, Number(sensitivity.value));
    const ink = buildInk(map, threshold);
    const boxes = modeSelect.value === 'one' ? wholeImageLine(ink, map.width, map.height) : findLines(ink, map.width, map.height);
    const previous = lines;
    analysis = { map, ink };
    lines = boxes.map(box => ({ ...box, text: '', skipped: false }));
    highlight = -1;
    renderLines();
    drawView();
    const hadText = previous.some(line => line.text.trim());
    const count = lines.length;
    $('lineSummary').textContent = count
        ? `${modeSelect.value === 'one' ? 'Using the whole image as one line.' : `Found ${count} line${count === 1 ? '' : 's'} of writing.`}${prepared.tilt && straighten.checked ? ` The page was straightened by ${Math.abs(prepared.tilt)}°.` : ''} Tick "Skip" on any box that is not writing.`
        : 'No lines were found. Raise the sensitivity, or choose "Treat the whole image as one line".';
    if (hadText && !keepText) setStatus(status, 'The lines changed, so the earlier reading was cleared. Press "Read handwriting" again.');
}

let segmentTimer = 0;
function scheduleSegment() {
    clearTimeout(segmentTimer);
    segmentTimer = setTimeout(() => segment(), 120);
}

sensitivity.addEventListener('input', () => {
    $('sensitivityValue').textContent = sensitivity.value;
    scheduleSegment();
});
modeSelect.addEventListener('change', () => {
    $('sensField').hidden = modeSelect.value === 'one';
    refresh();
    segment();
});
straighten.addEventListener('change', segment);
modelSelect.addEventListener('change', () => {
    $('modelNote').textContent = MODEL_NOTES[modelSelect.value];
});
$('modelNote').textContent = MODEL_NOTES[modelSelect.value];

/* ---------- Image input ---------- */

setupDropzone($('drop'), {
    paste: true,
    async onFiles([file]) {
        if (busy) {
            setStatus(status, 'Please wait for the current reading to finish, or press Stop.', 'error');
            return;
        }
        try {
            setStatus(status, 'Looking for lines of writing…');
            const decoded = await decodeImage(file);
            const nextPrepared = prepare(decoded);
            bitmap?.close?.();
            bitmap = decoded;
            prepared = nextPrepared;
            sourceName = file.name || 'pasted-image.png';
            const { width, height } = imageSize(bitmap);
            $('fileInfo').textContent = `${sourceName} · ${width} × ${height} px · ${formatBytes(file.size)}`;
            $('workspace').hidden = false;
            lines = [];
            segment({ keepText: true });
            setStatus(status, lines.length ? 'Check the boxes, then press "Read handwriting".' : 'No writing found yet. Adjust the settings below.');
        } catch (error) {
            setStatus(status, errorMessage(error), 'error');
        }
    },
    onReject: () => setStatus(status, 'Please choose an image file (PNG, JPG, WebP, BMP or GIF).', 'error')
});

/* ---------- Reading ---------- */

function friendlyError(error) {
    const message = errorMessage(error);
    if (/failed to fetch|networkerror|load failed|fetch/i.test(message)) {
        return 'The model could not be downloaded. Check your connection and try again.';
    }
    return message;
}

readButton.addEventListener('click', async () => {
    if (busy || !prepared) return;
    const targets = activeLines();
    if (!targets.length) return;
    setBusy(true);
    setStatus(status, 'Preparing the lines…');
    setProgress(progress, null);
    const crops = [];
    const owners = [];
    try {
        for (const { index } of targets) {
            for (const rect of cropRects(index)) {
                const canvas = renderCrop(analysis.map, rect, MODEL_HEIGHT, MIN_ASPECT);
                const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
                crops.push({ width: canvas.width, height: canvas.height, pixels: data.buffer });
                owners.push(index);
            }
        }
    } catch (error) {
        setStatus(status, `Could not prepare the image: ${errorMessage(error)}`, 'error');
        setBusy(false);
        return;
    }
    for (const [i, line] of lines.entries()) {
        line.text = '';
        const field = linesList.children[i]?.querySelector('textarea');
        if (field) field.value = '';
    }
    updateCombined();

    const pieces = new Map();
    let finished = 0;
    const started = performance.now();
    const announce = (position) => {
        if (position >= owners.length) return;
        const ordinal = targets.findIndex(({ index }) => index === owners[position]) + 1;
        setHighlight(owners[position]);
        setProgress(progress, position / owners.length);
        setStatus(status, `Reading line ${ordinal} of ${targets.length}…`);
    };
    const onEvent = (value) => {
        if (value.ready) {
            announce(0);
            return;
        }
        const owner = owners[value.index];
        pieces.set(owner, [...(pieces.get(owner) ?? []), value.text]);
        const line = lines[owner];
        line.text = pieces.get(owner).join(' ').replace(/\s+/g, ' ').trim();
        const field = linesList.children[owner]?.querySelector('textarea');
        if (field) {
            field.value = line.text;
            fitField(field);
        }
        finished = value.index + 1;
        updateCombined();
        announce(finished);
    };

    try {
        job = client.call('recognize', { model: modelSelect.value, lines: crops }, { transfer: crops.map(crop => crop.pixels), onEvent });
        await job;
        const seconds = ((performance.now() - started) / 1000).toFixed(0);
        setStatus(status, `Done: read ${targets.length} line${targets.length === 1 ? '' : 's'} in ${seconds} s. Check the text for mistakes and correct it below.`, 'ok');
    } catch (error) {
        const kept = finished ? ` The ${finished} part${finished === 1 ? '' : 's'} read so far ${finished === 1 ? 'is' : 'are'} kept.` : '';
        if (error.cancelled || error.message === 'Stopped.') setStatus(status, `Stopped.${kept}`);
        else setStatus(status, `Something went wrong: ${friendlyError(error)}${kept}`, 'error');
    } finally {
        job = null;
        setProgress(progress, null);
        setBusy(false);
        setHighlight(-1);
    }
});

stopButton.addEventListener('click', () => {
    const current = job;
    if (!current) return;
    stopButton.disabled = true;
    setStatus(status, 'Stopping…');
    current.cancel();
    // A download or a long model step cannot always be interrupted, so release the worker if it does not stop.
    setTimeout(() => {
        if (job === current) client.terminate();
    }, FORCE_STOP_MS);
});

/* ---------- Output ---------- */

$('copy').addEventListener('click', (event) => {
    const text = combinedText();
    if (!text) {
        setStatus(status, 'There is no text to copy yet. Press "Read handwriting" first.', 'error');
        return;
    }
    copyText(text, event.currentTarget);
});

$('download').addEventListener('click', () => {
    const text = combinedText();
    if (!text) {
        setStatus(status, 'There is no text to download yet. Press "Read handwriting" first.', 'error');
        return;
    }
    downloadBlob(new Blob([`${text}\n`], { type: 'text/plain;charset=utf-8' }), `${baseName(sourceName)}-handwriting.txt`);
});
