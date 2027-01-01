// Turns decoded QR text into a description the page can render safely.
// Nothing here opens, fetches or navigates anywhere; `link` is set for http(s) only.

const EMAIL_PATTERN = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]{2,}$/;
const WIFI_SECURITY = {
    WPA: 'WPA / WPA2 / WPA3',
    WPA2: 'WPA2',
    SAE: 'WPA3',
    WEP: 'WEP',
    NOPASS: 'None (open network)'
};
const RISKY_SCHEME = /^(javascript|data|vbscript|file|blob|about|intent):/i;
const OTHER_SCHEME = /^(?!https?:)([a-z][a-z0-9+.-]*):\/\//i;

function decode(value) {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

function unescapeText(value) {
    return value.replace(/\\([nN,;\\])/g, (_, char) => (char === 'n' || char === 'N' ? '\n' : char));
}

function rows(label, values) {
    return values.filter(Boolean).map(value => ({ label, value }));
}

// Parses "NAME;PARAM=x:value" lines (vCard and iCalendar), joining folded lines first.
function parseProperties(text) {
    return text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).map((line) => {
        const index = line.indexOf(':');
        if (index < 1) return null;
        const name = line.slice(0, index).split(';')[0].split('.').pop().toUpperCase();
        return { name, value: line.slice(index + 1) };
    }).filter(Boolean);
}

function parseWifi(body) {
    const params = {};
    let segment = '';
    const flush = () => {
        const index = segment.indexOf(':');
        if (index > 0) params[segment.slice(0, index).toUpperCase()] = segment.slice(index + 1).replace(/\\([\s\S])/g, '$1');
        segment = '';
    };
    for (let i = 0; i < body.length; i++) {
        if (body[i] === '\\' && i + 1 < body.length) segment += body[i] + body[++i];
        else if (body[i] === ';') flush();
        else segment += body[i];
    }
    flush();
    return params;
}

function formatCalendarDate(value) {
    const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(?:\d{2})?(Z)?)?$/.exec(value.trim());
    if (!match) return value;
    const date = `${match[1]}-${match[2]}-${match[3]}`;
    return match[4] ? `${date} ${match[4]}:${match[5]}${match[6] ? ' UTC' : ''}` : date;
}

function wifi(text) {
    if (!/^WIFI:/i.test(text)) return null;
    const params = parseWifi(text.slice(5));
    if (!params.S) return null;
    return {
        type: 'Wi-Fi network',
        summary: `Wi-Fi network ${params.S}`,
        fields: [
            { label: 'Network', value: params.S },
            { label: 'Security', value: params.T ? WIFI_SECURITY[params.T.toUpperCase()] || params.T : 'Not specified' },
            params.P && { label: 'Password', value: params.P, secret: true },
            /^true$/i.test(params.H) && { label: 'Hidden network', value: 'Yes' }
        ].filter(Boolean),
        hideRaw: true,
        copyText: params.P || params.S,
        copyLabel: params.P ? 'Copy password' : 'Copy network name'
    };
}

function vcard(text) {
    if (!/^BEGIN:VCARD/i.test(text)) return null;
    const props = parseProperties(text);
    const all = key => props.filter(prop => prop.name === key).map(prop => unescapeText(prop.value));
    const joined = value => value.split(';').map(unescapeText).filter(Boolean).join(', ');
    const parts = key => props.filter(prop => prop.name === key).map(prop => joined(prop.value));
    const [family = '', given = ''] = (props.find(prop => prop.name === 'N')?.value || '').split(';').map(unescapeText);
    const name = all('FN')[0] || `${given} ${family}`.trim();
    return {
        type: 'Contact (vCard)',
        summary: `Contact ${name || '(no name)'}`,
        fields: [
            ...rows('Name', [name]),
            ...rows('Organisation', parts('ORG')),
            ...rows('Job title', all('TITLE')),
            ...rows('Phone', all('TEL')),
            ...rows('Email', all('EMAIL')),
            ...rows('Website', all('URL')),
            ...rows('Address', parts('ADR')),
            ...rows('Note', all('NOTE'))
        ]
    };
}

function calendar(text) {
    if (!/^BEGIN:V(?:EVENT|CALENDAR)/i.test(text)) return null;
    const props = parseProperties(text);
    const value = key => unescapeText(props.find(prop => prop.name === key)?.value || '');
    const title = value('SUMMARY');
    return {
        type: 'Calendar event',
        summary: `Event ${title || '(untitled)'}`,
        fields: [
            ...rows('Event', [title]),
            ...rows('Starts', [formatCalendarDate(value('DTSTART'))]),
            ...rows('Ends', [formatCalendarDate(value('DTEND'))]),
            ...rows('Location', [value('LOCATION')]),
            ...rows('Description', [value('DESCRIPTION')])
        ]
    };
}

function web(text) {
    if (!/^https?:\/\/\S+$/i.test(text)) return null;
    let url;
    try {
        url = new URL(text);
    } catch {
        return null;
    }
    const warnings = ['Check the address before you open it. Links in QR codes can lead to phishing or malicious sites.'];
    if (url.protocol === 'http:') warnings.push('This link is not encrypted (http).');
    if (url.username || url.password) warnings.push(`The address has text before an @ sign; the site it really points to is ${url.hostname}.`);
    if (url.hostname.split('.').some(label => label.startsWith('xn--'))) warnings.push('The domain uses international characters that can imitate another site.');
    return {
        type: 'Website link',
        summary: `Link to ${url.hostname}`,
        fields: [{ label: 'Site', value: url.hostname }],
        warning: warnings.join(' '),
        link: url.href,
        rawOpen: true
    };
}

function email(text) {
    const mailto = /^mailto:/i.test(text);
    if (!mailto && !EMAIL_PATTERN.test(text)) return null;
    const [address, query = ''] = (mailto ? text.slice(7) : text).split('?');
    const params = new URLSearchParams(query);
    const to = decode(address);
    return {
        type: 'Email',
        summary: to ? `Email to ${to}` : 'Email',
        fields: [
            ...rows('To', [to]),
            ...rows('Cc', [params.get('cc')]),
            ...rows('Subject', [params.get('subject')]),
            ...rows('Message', [params.get('body')])
        ]
    };
}

function phone(text) {
    if (!/^tel:/i.test(text)) return null;
    const number = decode(text.slice(4)).trim();
    return { type: 'Phone number', summary: `Phone ${number}`, fields: rows('Number', [number]) };
}

function sms(text) {
    if (!/^(?:sms|smsto):/i.test(text)) return null;
    const rest = text.slice(text.indexOf(':') + 1);
    const smsto = /^smsto:/i.test(text);
    const split = smsto ? rest.indexOf(':') : rest.search(/[?;]/);
    const number = decode(split < 0 ? rest : rest.slice(0, split)).trim();
    const tail = split < 0 ? '' : rest.slice(split + 1);
    const message = smsto ? tail : new URLSearchParams(tail).get('body');
    return {
        type: 'SMS message',
        summary: `SMS to ${number}`,
        fields: [...rows('Number', [number]), ...rows('Message', [message])]
    };
}

function geo(text) {
    const match = /^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,-?\d+(?:\.\d+)?)?(?:[;?](.*))?$/i.exec(text);
    if (!match || Math.abs(match[1]) > 90 || Math.abs(match[2]) > 180) return null;
    return {
        type: 'Location',
        summary: `Location ${match[1]}, ${match[2]}`,
        fields: [
            { label: 'Latitude', value: match[1] },
            { label: 'Longitude', value: match[2] },
            ...rows('Label', [new URLSearchParams(match[3] || '').get('q')])
        ]
    };
}

// Anything with a non-web scheme (javascript:, data:, file: ...) is shown as inert text.
function otherLink(text) {
    const compact = text.replace(/[\s\0-\x1f]/g, '');
    const scheme = (RISKY_SCHEME.exec(compact) || OTHER_SCHEME.exec(compact))?.[1]?.toLowerCase();
    if (!scheme) return null;
    return {
        type: 'Link (text only)',
        summary: `Non-web link (${scheme}:)`,
        warning: `This uses the "${scheme}:" scheme, which can run code or open other apps. It is shown as text only and is never opened from here.`,
        rawOpen: true
    };
}

function plainText(text) {
    const flat = text.replace(/\s+/g, ' ');
    return { type: 'Text', summary: flat.length > 60 ? `${flat.slice(0, 59)}…` : flat || '(blank)', rawOpen: true };
}

const PARSERS = [wifi, vcard, calendar, web, email, phone, sms, geo, otherLink];

export function classify(raw) {
    const text = raw.trim();
    let result = null;
    for (const parse of PARSERS) {
        result = parse(text);
        if (result) break;
    }
    return { raw, copyText: raw, copyLabel: 'Copy text', fields: [], ...(result || plainText(text)) };
}
