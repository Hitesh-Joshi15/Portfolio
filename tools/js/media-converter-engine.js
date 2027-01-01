// Loads the single-thread ffmpeg.wasm core on demand (no COOP/COEP or SharedArrayBuffer needed).
// Every file comes from jsDelivr at a pinned version and must match a pinned SHA-384 digest before
// it runs. The verified files are then served from blob: URLs, because browsers refuse to start a
// Worker from another origin.

const FFMPEG = 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist';
const CORE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';
const JS = 'text/javascript';

const ASSETS = {
    api: { url: `${FFMPEG}/umd/ffmpeg.js`, type: JS, bytes: 4420, integrity: 'sha384-6gtICseWoSfROfflbGSkg1kwPTH+2SxMvyn0e3THJbNoyPxx5tzNk4EXfLIHD2iD' },
    worker: { url: `${FFMPEG}/esm/worker.js`, type: JS, bytes: 5085, integrity: 'sha384-JZ7yh1b5HmCuJXkNZGL9h666je28uEv66wzn87yaS9bMi8n0lsyVZz0UimGEHGef' },
    constants: { url: `${FFMPEG}/esm/const.js`, type: JS, bytes: 1016, integrity: 'sha384-6vDSlGIJfqCnQcg4hjFKj9R+LCxAEPU3tJeHV7nmrAhusI63XIuxsDhcw1/QIv21' },
    errors: { url: `${FFMPEG}/esm/errors.js`, type: JS, bytes: 332, integrity: 'sha384-WRM2DF0pbEs4S/rvSjG/3pjuy9TQBIQqH/yusLQrZzAinEIQucUuhgxXEdcxddCi' },
    core: { url: `${CORE}/ffmpeg-core.js`, type: JS, bytes: 111804, integrity: 'sha384-9KlAmgHu5wDqdgQvFhQGZOtKdCwGcMppDhM/kBkUpZ5LS7KGuAHbE+NgtJQEf84i' },
    wasm: { url: `${CORE}/ffmpeg-core.wasm`, type: 'application/wasm', bytes: 32232419, integrity: 'sha384-U1VDhkPYrM3wTCT4/vjSpSsKqG/UjljYrYCI4hBSJ02svbCkxuCi6U6u/peg5vpW' }
};

export const ENGINE_BYTES = Object.values(ASSETS).reduce((sum, asset) => sum + asset.bytes, 0);

const START_TIMEOUT_MS = 90000;
const MAX_LOG_LINES = 300;
const IN_DIR = '/in';
export const OUT_DIR = '/out';

const NETWORK_ERROR = 'The converter could not be downloaded. Check your connection and any content blocker, then try again.';
const START_ERROR = 'The converter could not start in this browser. Try a recent version of Chrome, Edge, Firefox or Safari.';

let assets = null;
let assetsReady = false;
let downloads = null;
let current = null;
let instance = null;
let ready = false;
let encoders = null;
let hooks = {};

export const isReady = () => ready;

async function download(asset, signal, onBytes) {
    const chunks = [];
    try {
        const response = await fetch(asset.url, { signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const reader = response.body.getReader();
        for (let part = await reader.read(); !part.done; part = await reader.read()) {
            chunks.push(part.value);
            onBytes(part.value.length);
        }
    } catch (error) {
        if (signal.aborted) throw error;
        throw new Error(NETWORK_ERROR);
    }
    const blob = new Blob(chunks, { type: asset.type });
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-384', await blob.arrayBuffer()));
    if (`sha384-${btoa(String.fromCharCode(...digest))}` !== asset.integrity) {
        throw new Error('A downloaded converter file failed its security check, so it was not used. Please try again later.');
    }
    return blob;
}

async function fetchAssets(onDownload) {
    if (!crypto.subtle) throw new Error('The converter download can only be verified on a secure (HTTPS) page.');
    downloads = new AbortController();
    let loaded = 0;
    const onBytes = (size) => {
        loaded += size;
        onDownload?.(loaded, ENGINE_BYTES);
    };
    const entries = await Promise.all(Object.entries(ASSETS).map(
        async ([name, asset]) => [name, await download(asset, downloads.signal, onBytes)]
    ));
    const files = Object.fromEntries(entries);
    const urlFor = blob => URL.createObjectURL(blob);
    // The worker is an ES module whose two imports are relative; point them at the verified blobs.
    const workerSource = (await files.worker.text())
        .replace('"./const.js"', JSON.stringify(urlFor(files.constants)))
        .replace('"./errors.js"', JSON.stringify(urlFor(files.errors)));
    assetsReady = true;
    return {
        api: urlFor(files.api),
        worker: urlFor(new Blob([workerSource], { type: JS })),
        core: urlFor(files.core),
        wasm: urlFor(files.wasm)
    };
}

function loadScript(src) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = resolve;
        script.onerror = () => reject(new Error(START_ERROR));
        document.head.append(script);
    });
}

function exec(ffmpeg, args, onProgress) {
    const lines = [];
    hooks = {
        onLog: (line) => {
            lines.push(line);
            if (lines.length > MAX_LOG_LINES) lines.shift();
        },
        onProgress
    };
    return ffmpeg.exec(args).then(code => ({ code, lines })).finally(() => { hooks = {}; });
}

async function listEncoders(ffmpeg) {
    const { lines } = await exec(ffmpeg, ['-hide_banner', '-encoders']);
    return new Set(lines.map(line => /^\s*[VAS][A-Z.]{5}\s+(\S+)/.exec(line)?.[1]).filter(Boolean));
}

async function start(onDownload) {
    assets ??= fetchAssets(onDownload).catch((error) => {
        assets = null;
        throw error;
    });
    const urls = await assets;
    if (!self.FFmpegWASM) await loadScript(urls.api);
    const ffmpeg = new self.FFmpegWASM.FFmpeg();
    current = ffmpeg;
    ffmpeg.on('log', ({ message }) => hooks.onLog?.(message));
    // `time` is the output position in microseconds.
    ffmpeg.on('progress', ({ time }) => hooks.onProgress?.(time / 1e6));
    try {
        await ffmpeg.load(
            { classWorkerURL: urls.worker, coreURL: urls.core, wasmURL: urls.wasm },
            { signal: AbortSignal.timeout(START_TIMEOUT_MS) }
        );
        encoders ??= await listEncoders(ffmpeg);
    } catch {
        ffmpeg.terminate();
        if (current === ffmpeg) current = null;
        throw new Error(START_ERROR);
    }
    ready = true;
    return ffmpeg;
}

function ensure(onDownload) {
    if (!instance) {
        const attempt = start(onDownload);
        instance = attempt;
        attempt.catch(() => {
            if (instance === attempt) instance = null;
        });
    }
    return instance;
}

// Resolves with the Set of encoder names this ffmpeg build contains.
export async function load(onDownload) {
    await ensure(onDownload);
    return encoders;
}

// Terminates the worker, which also frees its whole virtual file system.
export function reset() {
    current?.terminate();
    current = null;
    instance = null;
    ready = false;
}

// Stops a download or a running job, then recreates the worker so the next job starts quickly.
export function cancel() {
    downloads?.abort();
    reset();
    if (assetsReady) ensure().catch(() => {});
}

export async function run(args, onProgress) {
    return exec(await ensure(), args, onProgress);
}

export async function readFile(path) {
    return (await ensure()).readFile(path);
}

async function removeFiles(ffmpeg, dir) {
    for (const entry of await ffmpeg.listDir(dir)) {
        if (!entry.isDir) await ffmpeg.deleteFile(`${dir}/${entry.name}`);
    }
}

async function cleanUp(ffmpeg, mounted) {
    if (mounted) await ffmpeg.unmount(IN_DIR);
    else await removeFiles(ffmpeg, IN_DIR);
    await ffmpeg.deleteDir(IN_DIR);
    await removeFiles(ffmpeg, OUT_DIR);
    await ffmpeg.deleteDir(OUT_DIR);
}

// Makes the file readable by ffmpeg and calls work(inputPath). The file is mounted rather than
// copied when the build supports it, and every virtual file is removed afterwards.
export async function withInput(file, work) {
    const ffmpeg = await ensure();
    const extension = /\.([a-z0-9]{1,5})$/i.exec(file.name)?.[1].toLowerCase() ?? 'bin';
    const input = new File([file], `input.${extension}`);
    const path = `${IN_DIR}/${input.name}`;
    let mounted = false;
    await ffmpeg.createDir(IN_DIR);
    await ffmpeg.createDir(OUT_DIR);
    try {
        mounted = await ffmpeg.mount('WORKERFS', { files: [input] }, IN_DIR);
        if (!mounted) await ffmpeg.writeFile(path, new Uint8Array(await input.arrayBuffer()));
        return await work(path);
    } finally {
        // A terminated worker has already freed everything; a failed cleanup gets a fresh worker.
        await cleanUp(ffmpeg, mounted).catch(() => {
            if (current === ffmpeg) reset();
        });
    }
}
