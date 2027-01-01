// Shared client for the /api/chat Netlify function. Used by the floating chat widget,
// the full-page chat and the news story chat. It never touches the DOM except renderRich.

// The GitHub Pages copy (hitesh-joshi15.github.io) has no server functions, so it calls the Netlify site (allowed by CORS in netlify/functions/lib/origin.mjs).
export const API = `${location.hostname === 'hitesh-joshi15.github.io' ? 'https://hitesh-joshi.netlify.app' : ''}/api/chat`;
export const MAX_HISTORY = 8;
export const MAX_INPUT = 2000;

const TOKEN = /\*\*(.+?)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>)\]]*[^\s<>)\].,;:!?])|([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g;

// Resolves to { providers, notice } or null when the function is not reachable (for example on a plain static server).
export async function loadConfig() {
    try {
        const response = await fetch(API, { headers: { accept: 'application/json' }, cache: 'no-store' });
        const config = await response.json().catch(() => null);
        return response.ok && Array.isArray(config?.providers) ? config : null;
    } catch {
        return null;
    }
}

// Listed when the function cannot be reached or has no keys yet, so the model picker is never empty. Keep in step with PROVIDERS in netlify/functions/lib/llm.mjs.
export const PREVIEW_PROVIDERS = [
    { id: 'gemini', label: 'Google Gemini', models: [{ id: 'gemini-helium', label: 'Gemini Helium' }, { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' }] },
    { id: 'groq', label: 'Groq', models: [{ id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B' }, { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B' }] },
    { id: 'openrouter', label: 'OpenRouter', models: [{ id: 'openrouter/free', label: 'Free models (auto)' }, { id: 'google/gemma-4-31b-it:free', label: 'Gemma 4 31B' }] }
];

// Fills a <select> with one <optgroup> per provider. Option values are "provider|model".
export function fillModelSelect(select, providers, { extra = [] } = {}) {
    const groups = providers.map(provider => {
        const group = document.createElement('optgroup');
        group.label = provider.label;
        group.append(...provider.models.map(model => new Option(model.label, `${provider.id}|${model.id}`)));
        return group;
    });
    select.replaceChildren(...groups, ...extra);
}

// context is optional, for example { type: 'news', id }; the server looks the story up by id.
// Resolves to { reply, providerLabel, label, fallback? }; fallback is { from, reason } when another model answered.
export async function sendChat({ model, messages, context, signal }) {
    const [provider, id] = String(model).split('|');
    const response = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider, model: id, messages: messages.slice(-MAX_HISTORY), ...(context ? { context } : {}) }),
        signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.reply) throw new Error(data.error || 'The chatbot could not answer. Please try again.');
    const { reply, providerLabel, label, fallback } = data;
    return { reply, providerLabel, label, fallback };
}

function link(href, label) {
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.textContent = label;
    if (href.startsWith('http')) {
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
    }
    return anchor;
}

// Renders the few formats models use (bold, links, emails) without ever inserting HTML.
export function renderRich(container, text) {
    container.textContent = '';
    let last = 0;
    for (const match of text.matchAll(TOKEN)) {
        if (match.index > last) container.append(text.slice(last, match.index));
        if (match[1]) {
            const bold = document.createElement('strong');
            bold.textContent = match[1];
            container.append(bold);
        } else {
            container.append(link(match[3] ?? match[4] ?? `mailto:${match[5]}`, match[2] ?? match[4] ?? match[5]));
        }
        last = match.index + match[0].length;
    }
    if (last < text.length) container.append(text.slice(last));
}
