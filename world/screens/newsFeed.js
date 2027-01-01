// ===================================
// WORLD — NEWS FEED
// Headlines for the landscape monitor's News tab, read from the same /api/news
// the News page uses (the GitHub Pages copy reads it from the Netlify site over
// CORS). Only headlines are kept: article links never leave the server, so a
// story opens on the News page instead. Results are reused for a few minutes.
// ===================================

const API = `${location.hostname === 'hitesh-joshi15.github.io' ? 'https://hitesh-joshi.netlify.app' : ''}/api/news`;
const FRESH_MS = 5 * 60000;

let cache = null;   // { at, data }
let pending = null;

const plain = (value) => String(value ?? '').replace(/(?:https?:\/\/|www\.)\S+/gi, '').replace(/\s+/g, ' ').trim();

// kind: 'local' (no API here), 'network' or 'server'
class NewsError extends Error {
    constructor(kind, message) {
        super(message);
        this.kind = kind;
    }
}

function clean(story) {
    if (!story || typeof story !== 'object' || !story.id || !story.headline) return null;
    const outlets = new Set((Array.isArray(story.sources) ? story.sources : []).map((s) => plain(s && s.name)).filter(Boolean));
    const flag = story.flag && typeof story.flag === 'object' && Array.isArray(story.flag.by) && story.flag.by.length >= 2 ? story.flag.kind : '';
    const category = plain(story.category).slice(0, 30);
    return {
        id: String(story.id),
        headline: plain(story.headline).slice(0, 220),
        category: !category || category === 'World' ? 'International' : category,
        outlets: outlets.size,
        publishedAt: String(story.publishedAt ?? story.firstSeen ?? ''),
        flag: flag === 'false' || flag === 'unproven' ? flag : '',
    };
}

async function fetchNews() {
    let response;
    try {
        response = await fetch(API, { headers: { accept: 'application/json' } });
    } catch (e) {
        throw new NewsError('network', 'Could not reach the news service.');
    }
    const data = (response.headers.get('content-type') || '').includes('json') ? await response.json().catch(() => null) : null;
    if (!data) throw new NewsError('local', 'News is not available in this preview. It runs on the live site.');
    if (!response.ok || !Array.isArray(data.latest) || !Array.isArray(data.big)) {
        throw new NewsError('server', 'The news service could not load the stories right now.');
    }
    return {
        generatedAt: String(data.generatedAt ?? ''),
        latest: data.latest.map(clean).filter(Boolean),
        big: data.big.map(clean).filter(Boolean),
    };
}

/** { generatedAt, latest, big }. Rejects with an Error whose `kind` says why. */
export function loadNews({ force = false } = {}) {
    if (!force && cache && Date.now() - cache.at < FRESH_MS) return Promise.resolve(cache.data);
    if (!pending) {
        pending = fetchNews()
            .then((data) => {
                cache = { at: Date.now(), data };
                return data;
            })
            .finally(() => { pending = null; });
    }
    return pending;
}

/** "5 min ago", "3 h ago", "2 d ago" */
export function ago(iso, now = Date.now()) {
    const time = Date.parse(iso);
    if (!Number.isFinite(time)) return '';
    const minutes = Math.round((now - time) / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    return `${Math.round(hours / 24)} d ago`;
}
