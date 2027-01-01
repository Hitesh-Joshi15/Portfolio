// Reads metadata from JPEG, PNG and WebP files and removes it by rewriting the container.
// Pixel data is never decoded or re-encoded, so the picture stays byte-for-byte identical.

const ORIENTATIONS = {
    1: 'Normal',
    2: 'Mirrored horizontally',
    3: 'Rotated 180°',
    4: 'Mirrored vertically',
    5: 'Mirrored, rotated 90° counter-clockwise',
    6: 'Rotated 90° clockwise',
    7: 'Mirrored, rotated 90° clockwise',
    8: 'Rotated 90° counter-clockwise'
};

export const orientationLabel = value => ORIENTATIONS[value] || 'Unknown';

const TYPE_SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
const MAX_VALUE_BYTES = 65536;
const XMP_ID = 'http://ns.adobe.com/xap/1.0/\0';
const PNG_DROP = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);
const WEBP_ICC = 0x20;
const WEBP_EXIF = 0x08;
const WEBP_XMP = 0x04;

/* ---------- Byte helpers ---------- */

const text = (bytes, start, end) => Array.from(bytes.subarray(start, end), byte => String.fromCharCode(byte)).join('');
const utf8 = (bytes, start, end) => new TextDecoder().decode(bytes.subarray(start, end));
const matches = (bytes, offset, signature) => text(bytes, offset, offset + signature.length) === signature;
const u16 = (bytes, offset) => (bytes[offset] << 8) | bytes[offset + 1];
const u32 = (bytes, offset) => ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
const u32le = (bytes, offset) => ((bytes[offset + 3] << 24) | (bytes[offset + 2] << 16) | (bytes[offset + 1] << 8) | bytes[offset]) >>> 0;
const zeroAt = (bytes, from, to) => {
    const index = bytes.indexOf(0, from);
    return index < 0 || index >= to ? to : index;
};

function concat(parts) {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}

/* ---------- EXIF / TIFF reader ---------- */

const UNREADABLE = { orientation: 0, fields: [], gps: null, thumbnail: false, makerNote: false, unreadable: true };

function readValue(view, little, entry) {
    const type = view.getUint16(entry + 2, little);
    const count = view.getUint32(entry + 4, little);
    const step = TYPE_SIZES[type];
    const size = step * count;
    if (!size || size > MAX_VALUE_BYTES) return null;
    const at = size <= 4 ? entry + 8 : view.getUint32(entry + 8, little);
    if (at + size > view.byteLength) return null;
    if (type === 2) {
        const bytes = new Uint8Array(view.buffer, view.byteOffset + at, size);
        return text(bytes, 0, size).replace(/\0[\s\S]*$/, '').trim();
    }
    if (type === 1 || type === 7) return new Uint8Array(view.buffer, view.byteOffset + at, size).slice();
    return Array.from({ length: count }, (_, i) => {
        const o = at + i * step;
        switch (type) {
            case 3: return view.getUint16(o, little);
            case 4: return view.getUint32(o, little);
            case 5: return view.getUint32(o, little) / view.getUint32(o + 4, little);
            case 6: return view.getInt8(o);
            case 8: return view.getInt16(o, little);
            case 9: return view.getInt32(o, little);
            case 10: return view.getInt32(o, little) / view.getInt32(o + 4, little);
            case 11: return view.getFloat32(o, little);
            default: return view.getFloat64(o, little);
        }
    });
}

function readIfd(view, little, offset) {
    const tags = new Map();
    if (!(offset >= 8) || offset + 2 > view.byteLength) return { tags, next: 0 };
    const count = Math.min(view.getUint16(offset, little), 512);
    for (let i = 0; i < count; i++) {
        const entry = offset + 2 + i * 12;
        if (entry + 12 > view.byteLength) break;
        tags.set(view.getUint16(entry, little), readValue(view, little, entry));
    }
    const nextAt = offset + 2 + count * 12;
    return { tags, next: nextAt + 4 <= view.byteLength ? view.getUint32(nextAt, little) : 0 };
}

const number = format => value => (Array.isArray(value) && Number.isFinite(value[0]) ? format(value[0]) : null);
const date = value => (typeof value === 'string' ? value.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3') : null);
const utf16 = value => (value instanceof Uint8Array ? new TextDecoder('utf-16le').decode(value).replace(/\0+$/, '') : null);
const userComment = value => {
    if (!(value instanceof Uint8Array)) return null;
    return matches(value, 0, 'ASCII\0\0\0') ? text(value, 8, value.length).trim() || null : 'Present';
};
const plain = value => (typeof value === 'string' ? value : null);

const FIELDS = [
    [0x010F, 'Camera make', plain], [0x0110, 'Camera model', plain],
    [0xA433, 'Lens make', plain], [0xA434, 'Lens', plain],
    [0x9003, 'Date taken', date], [0x9004, 'Date digitised', date], [0x0132, 'Date modified', date],
    [0x0131, 'Software', plain], [0x013B, 'Author', plain], [0x8298, 'Copyright', plain],
    [0x010E, 'Description', plain], [0x9286, 'User comment', userComment],
    [0xA430, 'Camera owner', plain], [0xA431, 'Camera serial number', plain], [0xA435, 'Lens serial number', plain],
    [0x829D, 'Aperture', number(value => `f/${+value.toFixed(1)}`)],
    [0x829A, 'Exposure time', number(value => (value >= 1 ? `${+value.toFixed(1)} s` : `1/${Math.round(1 / value)} s`))],
    [0x8827, 'ISO', number(value => `ISO ${value}`)],
    [0x920A, 'Focal length', number(value => `${+value.toFixed(1)} mm`)],
    [0x9C9B, 'Windows title', utf16], [0x9C9C, 'Windows comment', utf16], [0x9C9D, 'Windows author', utf16],
    [0x9C9E, 'Windows keywords', utf16], [0x9C9F, 'Windows subject', utf16]
];

function gpsAxis(tags, valueTag, refTag) {
    const dms = tags.get(valueTag);
    if (!Array.isArray(dms) || dms.length < 3 || !dms.every(Number.isFinite)) return null;
    const degrees = dms[0] + dms[1] / 60 + dms[2] / 3600;
    return /^[SW]/i.test(tags.get(refTag)) ? -degrees : degrees;
}

function readGps(tags) {
    const latitude = gpsAxis(tags, 2, 1);
    const longitude = gpsAxis(tags, 4, 3);
    if (latitude === null || longitude === null) return null;
    const altitude = tags.get(6)?.[0];
    return {
        latitude,
        longitude,
        altitude: Number.isFinite(altitude) ? (tags.get(5)?.[0] === 1 ? -altitude : altitude) : null
    };
}

function readExif(bytes, start, length) {
    if (length < 8) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset + start, length);
    const order = view.getUint16(0);
    if (order !== 0x4949 && order !== 0x4D4D) return null;
    const little = order === 0x4949;
    if (view.getUint16(2, little) !== 42) return null;
    const ifd0 = readIfd(view, little, view.getUint32(4, little));
    const exifIfd = readIfd(view, little, ifd0.tags.get(0x8769)?.[0]);
    const gpsIfd = readIfd(view, little, ifd0.tags.get(0x8825)?.[0]);
    const thumbnailIfd = readIfd(view, little, ifd0.next);
    const tags = new Map([...ifd0.tags, ...exifIfd.tags]);
    const fields = [];
    for (const [tag, label, format] of FIELDS) {
        const value = format(tags.get(tag));
        if (value) fields.push([label, value]);
    }
    const gps = readGps(gpsIfd.tags);
    if (!gps && gpsIfd.tags.size) fields.push(['GPS data', 'Present, without coordinates']);
    return {
        orientation: tags.get(0x0112)?.[0] || 0,
        fields,
        gps,
        thumbnail: thumbnailIfd.tags.has(0x0201) || thumbnailIfd.tags.has(0x0111),
        makerNote: tags.has(0x927C)
    };
}

const readExifSafely = (bytes, start, length) => {
    try {
        return readExif(bytes, start, length) ?? UNREADABLE;
    } catch {
        return UNREADABLE;
    }
};

/* ---------- Minimal orientation-only EXIF ---------- */

function orientationTiff(orientation) {
    return Uint8Array.of(
        0x4D, 0x4D, 0x00, 0x2A, 0x00, 0x00, 0x00, 0x08, // big-endian header, first IFD at byte 8
        0x00, 0x01, // one entry
        0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00, // Orientation, SHORT, 1 value
        0x00, 0x00, 0x00, 0x00 // no next IFD
    );
}

const typeBytes = type => Uint8Array.from(type, char => char.charCodeAt(0));

const jpegExifSegment = orientation => concat([
    Uint8Array.of(0xFF, 0xE1, 0x00, 0x22),
    typeBytes('Exif\0\0'),
    orientationTiff(orientation)
]);

function pngChunk(type, data) {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(typeBytes(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
}

function webpChunk(type, data) {
    const out = new Uint8Array(8 + data.length + (data.length & 1));
    out.set(typeBytes(type), 0);
    new DataView(out.buffer).setUint32(4, data.length, true);
    out.set(data, 8);
    return out;
}

/* ---------- JPEG ---------- */

function parseJpeg(bytes) {
    const segments = [];
    let i = 2;
    while (i < bytes.length) {
        i = bytes.indexOf(0xFF, i);
        if (i < 0 || i + 1 >= bytes.length) break;
        const marker = bytes[i + 1];
        if (marker === 0xFF) {
            i++;
        } else if (marker === 0 || marker === 1 || (marker >= 0xD0 && marker <= 0xD8)) {
            i += 2; // stuffed byte, restart marker or standalone marker inside the scan data
        } else if (marker === 0xD9) {
            return { segments, end: i + 2, complete: true };
        } else {
            const end = i + 2 + u16(bytes, i + 2);
            if (!(end >= i + 4) || end > bytes.length) break;
            segments.push({ marker, start: i, end });
            i = end;
        }
    }
    return { segments, end: bytes.length, complete: false };
}

// Classifies a marker segment. 'image' segments are needed to decode the picture correctly.
function classifyJpeg(bytes, { marker, start }) {
    const at = start + 4;
    if (marker === 0xFE) return 'comment';
    if (marker < 0xE0 || marker > 0xEF) return 'image';
    if (marker === 0xE0 && matches(bytes, at, 'JFIF\0')) return 'image';
    if (marker === 0xEE && matches(bytes, at, 'Adobe')) return 'image';
    if (marker === 0xE1 && matches(bytes, at, 'Exif\0\0')) return 'exif';
    if (marker === 0xE1 && matches(bytes, at, XMP_ID)) return 'xmp';
    if (marker === 0xE2 && matches(bytes, at, 'ICC_PROFILE\0')) return 'icc';
    if (marker === 0xED && matches(bytes, at, 'Photoshop 3.0\0')) return 'photoshop';
    return 'other';
}

function hasIptc(bytes, start, end) {
    let i = start + 14;
    while (i + 12 <= end && matches(bytes, i, '8BIM')) {
        if (u16(bytes, i + 4) === 0x0404) return true;
        const sizeAt = i + 6 + ((bytes[i + 6] + 2) & ~1);
        if (sizeAt + 4 > end) return false;
        const size = u32(bytes, sizeAt);
        i = sizeAt + 4 + size + (size & 1);
    }
    return false;
}

function inspectJpeg(bytes, report) {
    const addOther = (label) => {
        if (!report.other.includes(label)) report.other.push(label);
    };
    const { segments, end, complete } = parseJpeg(bytes);
    if (!segments.length) throw new Error('This JPEG file is damaged.');
    for (const segment of segments) {
        const body = segment.start + 4;
        switch (classifyJpeg(bytes, segment)) {
            case 'exif': report.exif = readExifSafely(bytes, body + 6, segment.end - body - 6); break;
            case 'xmp': report.xmp = true; break;
            case 'icc': report.icc = true; break;
            case 'comment': report.comments.push(utf8(bytes, body, Math.min(segment.end, body + 300)).trim()); break;
            case 'photoshop':
                if (hasIptc(bytes, body, segment.end)) report.iptc = true;
                else addOther('Photoshop data');
                break;
            case 'other': addOther(`APP${segment.marker - 0xE0} data`); break;
        }
    }
    if (complete) report.trailing = bytes.length - end;
}

function stripJpeg(bytes, { keepIcc, orientation }) {
    const { segments, end } = parseJpeg(bytes);
    const parts = [bytes.subarray(0, 2)];
    let pending = orientation > 1 ? jpegExifSegment(orientation) : null;
    let cursor = 2;
    for (const segment of segments) {
        parts.push(bytes.subarray(cursor, segment.start));
        if (pending && segment.marker !== 0xE0) {
            parts.push(pending);
            pending = null;
        }
        const kind = classifyJpeg(bytes, segment);
        if (kind === 'image' || (kind === 'icc' && keepIcc)) parts.push(bytes.subarray(segment.start, segment.end));
        cursor = segment.end;
    }
    parts.push(bytes.subarray(cursor, end));
    return concat(parts);
}

/* ---------- PNG ---------- */

function parsePng(bytes) {
    const chunks = [];
    for (let i = 8; i + 12 <= bytes.length;) {
        const end = i + 12 + u32(bytes, i);
        if (end > bytes.length) break;
        const type = text(bytes, i + 4, i + 8);
        chunks.push({ type, start: i, end });
        if (type === 'IEND') break;
        i = end;
    }
    return chunks;
}

function inspectPng(bytes, report) {
    const chunks = parsePng(bytes);
    if (chunks[0]?.type !== 'IHDR') throw new Error('This PNG file is damaged.');
    const last = chunks[chunks.length - 1];
    if (last.type === 'IEND') report.trailing = bytes.length - last.end;
    for (const { type, start, end } of chunks) {
        const body = start + 8;
        const stop = end - 4;
        if (type === 'eXIf') {
            report.exif = readExifSafely(bytes, body, stop - body);
        } else if (type === 'iCCP') {
            report.icc = true;
        } else if (type === 'tIME') {
            const [year, month, day, hour, minute, second] = [u16(bytes, body), ...bytes.subarray(body + 2, body + 7)];
            const pad = value => String(value).padStart(2, '0');
            report.modified = `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`;
        } else if (type === 'tEXt' || type === 'zTXt') {
            const split = zeroAt(bytes, body, stop);
            report.texts.push({ key: text(bytes, body, split), value: type === 'tEXt' ? text(bytes, split + 1, stop) : '(compressed text)' });
        } else if (type === 'iTXt') {
            const keyEnd = zeroAt(bytes, body, stop);
            const key = text(bytes, body, keyEnd);
            if (key === 'XML:com.adobe.xmp') {
                report.xmp = true;
            } else {
                const languageEnd = zeroAt(bytes, keyEnd + 3, stop);
                const translatedEnd = zeroAt(bytes, languageEnd + 1, stop);
                report.texts.push({ key, value: bytes[keyEnd + 1] ? '(compressed text)' : utf8(bytes, translatedEnd + 1, stop) });
            }
        }
    }
}

function stripPng(bytes, { keepIcc, orientation }) {
    const parts = [bytes.subarray(0, 8)];
    let pending = orientation > 1 ? pngChunk('eXIf', orientationTiff(orientation)) : null;
    for (const { type, start, end } of parsePng(bytes)) {
        if (pending && type === 'IDAT') {
            parts.push(pending);
            pending = null;
        }
        if (!PNG_DROP.has(type) && (keepIcc || type !== 'iCCP')) parts.push(bytes.subarray(start, end));
    }
    return concat(parts);
}

/* ---------- WebP ---------- */

function parseWebp(bytes) {
    const chunks = [];
    const limit = Math.min(bytes.length, 8 + u32le(bytes, 4));
    for (let i = 12; i + 8 <= limit;) {
        const size = u32le(bytes, i + 4);
        if (i + 8 + size > limit) break;
        const end = Math.min(i + 8 + size + (size & 1), limit);
        chunks.push({ type: text(bytes, i, i + 4), start: i, end, size });
        i = end;
    }
    return { chunks, limit };
}

function inspectWebp(bytes, report) {
    const { chunks, limit } = parseWebp(bytes);
    if (!chunks.length) throw new Error('This WebP file is damaged.');
    for (const { type, start, size } of chunks) {
        if (type === 'EXIF') {
            const skip = matches(bytes, start + 8, 'Exif\0\0') ? 6 : 0;
            report.exif = readExifSafely(bytes, start + 8 + skip, size - skip);
        } else if (type === 'XMP ') {
            report.xmp = true;
        } else if (type === 'ICCP') {
            report.icc = true;
        }
    }
    report.trailing = bytes.length - limit;
}

function stripWebp(bytes, { keepIcc, orientation }) {
    const parts = [bytes.slice(0, 12)];
    const dropped = new Set(['EXIF', 'XMP ']);
    if (!keepIcc) dropped.add('ICCP');
    for (const { type, start, end } of parseWebp(bytes).chunks) {
        if (dropped.has(type)) continue;
        const part = bytes.slice(start, end);
        if (type === 'VP8X') {
            part[8] &= ~(WEBP_EXIF | WEBP_XMP | (keepIcc ? 0 : WEBP_ICC));
            if (orientation > 1) part[8] |= WEBP_EXIF;
        }
        parts.push(part);
    }
    if (orientation > 1) parts.push(webpChunk('EXIF', orientationTiff(orientation)));
    const out = concat(parts);
    new DataView(out.buffer).setUint32(4, out.length - 8, true);
    return out;
}

/* ---------- Public API ---------- */

export function detectFormat(bytes) {
    if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'jpeg';
    if (bytes[0] === 0x89 && matches(bytes, 1, 'PNG\r\n\x1a\n')) return 'png';
    if (matches(bytes, 0, 'RIFF') && matches(bytes, 8, 'WEBP')) return 'webp';
    return null;
}

const INSPECTORS = { jpeg: inspectJpeg, png: inspectPng, webp: inspectWebp };
const STRIPPERS = { jpeg: stripJpeg, png: stripPng, webp: stripWebp };

// Returns everything found in the file. Throws for unsupported or damaged files.
export function inspect(bytes) {
    const format = detectFormat(bytes);
    if (!format) throw new Error('Only JPEG, PNG and WebP files are supported.');
    const report = { format, exif: null, xmp: false, iptc: false, icc: false, comments: [], texts: [], modified: '', other: [], trailing: 0 };
    INSPECTORS[format](bytes, report);
    return report;
}

// options: keepIcc (boolean), orientation (EXIF value 2-8 to keep as a minimal EXIF block, else 0).
export function strip(bytes, options) {
    return STRIPPERS[detectFormat(bytes)](bytes, options);
}

// Lists the kinds of metadata still present in a report, ignoring the colour profile and orientation flag.
export function leftovers(report) {
    const found = [];
    const { exif } = report;
    if (exif && (exif.fields.length || exif.gps || exif.thumbnail || exif.makerNote || exif.unreadable)) found.push('EXIF');
    if (report.xmp) found.push('XMP');
    if (report.iptc) found.push('IPTC');
    if (report.comments.length || report.texts.length || report.modified) found.push('comments');
    if (report.other.length) found.push('other data');
    if (report.trailing) found.push('extra data');
    return found;
}
