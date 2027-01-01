// Pure helpers for the media converter: output formats, ffmpeg arguments, log parsing and time input.

const LOSSY = new Set(['aac', 'libmp3lame', 'libopus', 'libvorbis']);
// libopus only accepts these sample rates; anything else is rounded up to the next one.
const OPUS_RATES = [8000, 12000, 16000, 24000, 48000];

export const QUALITY_NAMES = ['Best quality', 'High quality', 'Balanced', 'Small file', 'Smallest file'];

// Each list holds five levels, from best quality to smallest file.
const VIDEO_ENCODERS = {
    libx264: {
        name: 'H.264', unit: 'CRF', levels: [18, 23, 28, 32, 36],
        args: level => ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', level, '-pix_fmt', 'yuv420p']
    },
    mpeg4: {
        name: 'MPEG-4', unit: 'quality', levels: [2, 4, 7, 10, 14],
        args: level => ['-c:v', 'mpeg4', '-q:v', level, '-pix_fmt', 'yuv420p']
    },
    'libvpx-vp9': {
        name: 'VP9', unit: 'CRF', levels: [24, 31, 37, 42, 48],
        args: level => ['-c:v', 'libvpx-vp9', '-crf', level, '-b:v', '0', '-deadline', 'good', '-cpu-used', '5', '-pix_fmt', 'yuv420p']
    },
    libvpx: {
        name: 'VP8', unit: 'CRF', levels: [6, 10, 16, 22, 28],
        args: level => ['-c:v', 'libvpx', '-crf', level, '-b:v', '4M', '-deadline', 'good', '-cpu-used', '5', '-pix_fmt', 'yuv420p']
    }
};

const AUDIO_NAMES = { aac: 'AAC', libmp3lame: 'MP3', libopus: 'Opus', libvorbis: 'Vorbis' };

// `video` and `audio` list encoder candidates, best first; the first one the build contains is used.
export const FORMATS = {
    mp4: {
        group: 'Video', label: 'MP4 ({video} + {audio})', kind: 'video', ext: 'mp4', mime: 'video/mp4',
        video: ['libx264', 'mpeg4'], audio: ['aac', 'libmp3lame'], mux: ['-movflags', '+faststart'],
        hint: 'Plays almost everywhere. To compress a video, keep MP4 and choose Balanced or Small file; a lower resolution shrinks it further.'
    },
    webm: {
        group: 'Video', label: 'WebM ({video} + {audio})', kind: 'video', ext: 'webm', mime: 'video/webm',
        video: ['libvpx-vp9', 'libvpx'], audio: ['libopus', 'libvorbis'],
        hint: 'An open format made for the web. Often smaller than MP4, but slower to create.'
    },
    gif: {
        group: 'Animated image', label: 'Animated GIF', kind: 'gif', ext: 'gif', mime: 'image/gif', video: ['gif'],
        hint: 'A silent looping picture. GIFs get large quickly, so use a short clip and a small width.'
    },
    mp3: {
        group: 'Audio', label: 'MP3', kind: 'audio', ext: 'mp3', mime: 'audio/mpeg', audio: ['libmp3lame'],
        hint: 'Plays on every device. Takes the sound track from a video, or converts another audio file.'
    },
    wav: {
        group: 'Audio', label: 'WAV (uncompressed)', kind: 'audio', ext: 'wav', mime: 'audio/wav', audio: ['pcm_s16le'],
        hint: 'Uncompressed, so files are large. Best for editing software.'
    },
    ogg: {
        group: 'Audio', label: 'OGG ({audio})', kind: 'audio', ext: 'ogg', mime: 'audio/ogg', audio: ['libopus', 'libvorbis'],
        hint: 'Excellent quality at small sizes. Opus is supported by modern browsers and players.'
    },
    m4a: {
        group: 'Audio', label: 'M4A (AAC)', kind: 'audio', ext: 'm4a', mime: 'audio/mp4', audio: ['aac'],
        hint: 'AAC audio, the usual choice for Apple devices.'
    },
    flac: {
        group: 'Audio', label: 'FLAC (lossless)', kind: 'audio', ext: 'flac', mime: 'audio/flac', audio: ['flac'],
        hint: 'Lossless compression: identical sound to the source, at roughly half the size of WAV.'
    }
};

export const UNREADABLE = 'This file could not be read. It may be corrupt, incomplete or in a format this converter does not support.';

// With no encoder list yet (the engine has not loaded), the first candidates are assumed.
export function pickEncoders(key, encoders) {
    const has = name => !encoders || encoders.has(name);
    const { video, audio } = FORMATS[key];
    const picked = { video: video?.find(has), audio: audio?.find(has) };
    return (!video || picked.video) && (!audio || picked.audio) ? picked : null;
}

export function formatLabel(key, encoders) {
    const picked = pickEncoders(key, encoders);
    if (!picked) return null;
    return FORMATS[key].label
        .replace('{video}', VIDEO_ENCODERS[picked.video]?.name)
        .replace('{audio}', AUDIO_NAMES[picked.audio]);
}

// Option texts for the quality select, e.g. "Balanced (CRF 28)".
export function qualityLabels(key, encoders) {
    const encoder = VIDEO_ENCODERS[pickEncoders(key, encoders)?.video];
    if (!encoder) return QUALITY_NAMES;
    return QUALITY_NAMES.map((name, level) => `${name} (${encoder.unit} ${encoder.levels[level]})`);
}

/* ---------- Time input ---------- */

// Accepts seconds, m:ss or h:mm:ss (with optional decimals). Empty gives null; invalid gives NaN.
export function parseTime(text) {
    const value = text.trim();
    if (!value) return null;
    if (!/^(\d+:){0,2}\d+(\.\d+)?$/.test(value)) return NaN;
    return value.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

export function formatClock(seconds, decimals = 0) {
    const scale = 10 ** decimals;
    const total = Math.round(Math.max(0, seconds) * scale) / scale;
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor(total % 3600 / 60);
    const rest = total % 60;
    const secs = decimals ? rest.toFixed(decimals).padStart(decimals + 3, '0') : String(rest).padStart(2, '0');
    return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}

/* ---------- ffmpeg log parsing ---------- */

const CODEC_NAMES = {
    h264: 'H.264', hevc: 'H.265', vp8: 'VP8', vp9: 'VP9', av1: 'AV1', mpeg4: 'MPEG-4',
    aac: 'AAC', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis', flac: 'FLAC', ac3: 'AC-3'
};

const codecName = codec => CODEC_NAMES[codec] ?? codec.toUpperCase();

// Reads the output of `ffmpeg -i file`: { duration, video, audio } with null for what is missing.
export function parseInfo(lines) {
    const info = { duration: null, video: null, audio: null };
    for (const line of lines) {
        const time = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line);
        if (time) info.duration = Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]);
        const stream = /Stream #\d+:\d+.*?:\s*(Video|Audio):\s*([\w-]+)(.*)/.exec(line);
        if (!stream) continue;
        const [, type, codec, rest] = stream;
        if (type === 'Video' && !info.video && !rest.includes('attached pic')) {
            const size = /\b(\d{2,5})x(\d{2,5})\b/.exec(rest);
            const fps = /([\d.]+) fps/.exec(rest);
            info.video = { codec, width: size && Number(size[1]), height: size && Number(size[2]), fps: fps && Number(fps[1]) };
        } else if (type === 'Audio' && !info.audio) {
            const rate = /(\d+) Hz/.exec(rest);
            info.audio = { codec, rate: rate && Number(rate[1]), channels: /Hz, ([^,]+)/.exec(rest)?.[1] };
        }
    }
    return info;
}

export function describeVideo({ codec, width, height, fps }) {
    return [codecName(codec), width && `${width}×${height}`, fps && `${fps} fps`].filter(Boolean).join(' · ');
}

export function describeAudio({ codec, rate, channels }) {
    return [codecName(codec), rate && `${rate / 1000} kHz`, channels].filter(Boolean).join(' · ');
}

const FAILURES = [
    [/Invalid data found|moov atom not found|Could not find codec parameters|Error opening input/i, UNREADABLE],
    [/does not contain any stream|matches no streams/i, 'There is nothing to convert with these settings. Check that the file has a video or audio track.'],
    [/Unknown encoder|Encoder .* not found/i, 'This converter does not include the encoder this setting needs. Choose another format.'],
    [/out of memory|OOM|Cannot allocate|memory access out of bounds/i, 'The browser ran out of memory. Try a shorter clip (use Trim), a lower resolution or a smaller file.']
];

export function explainFailure(text) {
    return FAILURES.find(([pattern]) => pattern.test(text))?.[1] ?? 'The conversion failed. Try other settings or another file.';
}

/* ---------- Jobs ---------- */

function audioArgs(encoder, { bitrate, sampleRate, mono }) {
    const rate = encoder === 'libopus' && sampleRate ? OPUS_RATES.find(value => value >= sampleRate) ?? 48000 : sampleRate;
    return [
        '-c:a', encoder,
        ...(LOSSY.has(encoder) ? ['-b:a', `${bitrate}k`] : []),
        ...(rate ? ['-ar', rate] : []),
        ...(mono ? ['-ac', '1'] : [])
    ];
}

// Turns the settings and the probed file info into ffmpeg steps. `weight` is each step's share of
// the progress bar. Throws an Error with a user-facing message when the request cannot work.
export function buildJob({ settings, info, encoders, input, outDir }) {
    const format = FORMATS[settings.format];
    const picked = pickEncoders(settings.format, encoders);
    if (!info.video && !info.audio) throw new Error(UNREADABLE);
    if (!picked) throw new Error(`This converter does not include the encoders needed for ${format.label.replace(/ \(.*/, '')}. Choose another format.`);
    if (format.kind !== 'audio' && !info.video) throw new Error('This file has no video. Choose an audio format to use its sound.');
    if (format.kind === 'audio' && !info.audio) throw new Error('This file has no audio track to extract.');

    const { start, end } = settings;
    if (info.duration != null && start >= info.duration) throw new Error('The start time is after the end of the file.');
    if (end != null && end <= start) throw new Error('The end time must be after the start time.');
    const stop = end == null ? info.duration : Math.min(end, info.duration ?? end);
    const trim = [...(start > 0 ? ['-ss', start] : []), ...(end != null ? ['-t', end - start] : [])];
    const output = `${outDir}/output.${format.ext}`;
    let steps;

    if (format.kind === 'video') {
        const encoder = VIDEO_ENCODERS[picked.video];
        const scale = settings.height ? `scale=-2:min(ih\\,${settings.height})` : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
        steps = [{
            args: [
                ...trim, '-i', input, '-vf', scale, ...encoder.args(encoder.levels[settings.quality]),
                ...(settings.mute || !info.audio ? ['-an'] : audioArgs(picked.audio, settings)),
                '-sn', '-dn', ...(format.mux ?? []), output
            ],
            weight: 1
        }];
    } else if (format.kind === 'gif') {
        const palette = `${outDir}/palette.png`;
        const filter = `fps=${settings.gifFps},scale=min(${settings.gifWidth}\\,iw):-1:flags=lanczos`;
        steps = [
            { args: [...trim, '-i', input, '-an', '-vf', `${filter},palettegen=stats_mode=diff`, palette], weight: 0.35, label: 'Choosing colors' },
            {
                args: [
                    ...trim, '-i', input, '-i', palette, '-an',
                    '-lavfi', `${filter}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
                    '-loop', '0', output
                ],
                weight: 0.65,
                label: 'Creating the GIF'
            }
        ];
    } else {
        steps = [{ args: [...trim, '-i', input, '-vn', ...audioArgs(picked.audio, settings), output], weight: 1 }];
    }
    return {
        steps: steps.map(step => ({ ...step, args: ['-hide_banner', ...step.args.map(String)] })),
        output,
        seconds: stop == null ? null : stop - start,
        label: formatLabel(settings.format, encoders),
        fallback: Object.entries(picked).some(([kind, name]) => name && name !== format[kind][0])
    };
}
