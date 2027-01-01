// Shared LLM client for the Netlify functions (chat and news). API keys come only from environment
// variables. generate() tries the requested model first and automatically falls back to the other
// configured models when one is rate limited, out of quota, unavailable or too slow.

export const LIMITS = {
    userChars: 2000,
    assistantChars: 2500,
    history: 8,
    perMinute: 8,
    perHour: 40,
    perDay: 200,
    attemptMs: 12000,
    totalMs: 24000,
    maxAttempts: 4,
    cooldownMs: 60000
};

// Order in which other providers are tried after the one the visitor picked.
const FALLBACK_ORDER = ['gemini', 'groq', 'openrouter', 'openai', 'anthropic'];

export const PROVIDERS = {
    gemini: {
        label: 'Google Gemini',
        env: 'GEMINI_API_KEY',
        models: [['gemini-helium', 'Gemini Helium'], ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite']],
        request: (key, model, system, messages, maxTokens = 3000) => ({
            url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            headers: { 'x-goog-api-key': key },
            body: {
                systemInstruction: { parts: [{ text: system }] },
                contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
                generationConfig: { maxOutputTokens: maxTokens }
            }
        }),
        reply: data => data.candidates?.[0]?.content?.parts?.filter(part => !part.thought).map(part => part.text ?? '').join('')
    },
    groq: {
        label: 'Groq',
        env: 'GROQ_API_KEY',
        models: [['openai/gpt-oss-120b', 'GPT-OSS 120B'], ['openai/gpt-oss-20b', 'GPT-OSS 20B']],
        request: (key, model, system, messages, maxTokens = 2500) => ({
            url: 'https://api.groq.com/openai/v1/chat/completions',
            headers: { authorization: `Bearer ${key}` },
            body: {
                model,
                messages: [{ role: 'system', content: system }, ...messages],
                max_completion_tokens: maxTokens,
                ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {})
            }
        }),
        reply: data => data.choices?.[0]?.message?.content
    },
    openrouter: {
        label: 'OpenRouter',
        env: 'OPENROUTER_API_KEY',
        models: [['openrouter/free', 'Free models (auto)'], ['google/gemma-4-31b-it:free', 'Gemma 4 31B']],
        request: (key, model, system, messages, maxTokens = 2000) => ({
            url: 'https://openrouter.ai/api/v1/chat/completions',
            headers: { authorization: `Bearer ${key}`, 'x-title': "Hitesh Joshi's portfolio" },
            body: { model, messages: [{ role: 'system', content: system }, ...messages], max_tokens: maxTokens }
        }),
        reply: data => data.choices?.[0]?.message?.content
    },
    openai: {
        label: 'OpenAI',
        env: 'OPENAI_API_KEY',
        models: [['gpt-6-luna', 'GPT-6 Luna'], ['gpt-6.1-terra', 'GPT-6.1 Terra']],
        request: (key, model, system, messages, maxTokens = 2000) => ({
            url: 'https://api.openai.com/v1/responses',
            headers: { authorization: `Bearer ${key}` },
            body: { model, instructions: system, input: messages, max_output_tokens: maxTokens, store: false }
        }),
        reply: data => data.output_text ?? data.output?.flatMap(item => item.content ?? []).filter(part => part.type === 'output_text').map(part => part.text).join('')
    },
    anthropic: {
        label: 'Anthropic Claude',
        env: 'ANTHROPIC_API_KEY',
        models: [['claude-haiku-5-5', 'Claude Haiku 5.5'], ['claude-sonnet-5-6', 'Claude Sonnet 5.6']],
        request: (key, model, system, messages, maxTokens = 2000) => ({
            url: 'https://api.anthropic.com/v1/messages',
            headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
            body: { model, max_tokens: maxTokens, system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }], messages }
        }),
        reply: data => data.content?.filter(block => block.type === 'text').map(block => block.text).join('')
    }
};

const cooldowns = new Map();

// "Gemini Helium" already names its provider; "GPT-OSS 120B" becomes "Groq GPT-OSS 120B".
const displayName = (provider, label) => label.toLowerCase().includes(provider.label.split(' ').pop().toLowerCase()) ? label : `${provider.label} ${label}`;

// GEMINI_MODELS="model-id=Label,other-id" replaces a provider's built-in list without a code change.
function modelList(defaults, override) {
    const custom = String(override ?? '').split(',').map(entry => entry.trim()).filter(Boolean).map(entry => {
        const [id, ...label] = entry.split('=');
        return [id.trim(), label.join('=').trim() || id.trim()];
    });
    return custom.length ? custom : defaults;
}

export function configuredProviders(env) {
    return Object.entries(PROVIDERS).filter(([, provider]) => env[provider.env]).map(([id, provider]) => ({
        id, label: provider.label, env: provider.env, models: modelList(provider.models, env[`${id.toUpperCase()}_MODELS`])
    }));
}

function redact(text, env) {
    let clean = String(text);
    for (const provider of Object.values(PROVIDERS)) if (env[provider.env]) clean = clean.replaceAll(env[provider.env], '[REDACTED]');
    return clean.slice(0, 400);
}

function reasonFor(status) {
    if (status === 429) return 'hit its rate limit';
    if (status === 401 || status === 403) return 'is not available';
    if (status === 404 || status === 400) return 'is unavailable';
    if (status === 0) return 'was too slow';
    return 'had a problem';
}

// Requested model, its sibling models, then the first model of every other configured provider.
// Models that were rate limited a moment ago go to the back of the queue.
function buildQueue(providers, provider, modelId, now) {
    const entries = provider.models.map(([id, label]) => ({ provider, id, label }))
        .sort((a, b) => (b.id === modelId) - (a.id === modelId));
    for (const id of FALLBACK_ORDER) {
        const other = providers.find(item => item.id === id && item.id !== provider.id);
        if (other) entries.push({ provider: other, id: other.models[0][0], label: other.models[0][1] });
    }
    const cooling = entry => (cooldowns.get(`${entry.provider.id}|${entry.id}`) ?? 0) > now;
    return [...entries.filter(entry => !cooling(entry)), ...entries.filter(cooling)];
}

// Resolves to { ok: true, reply, provider, providerLabel, model, label, fallback? } or { ok: false, status, error }.
// maxTokens optionally raises the reply length (for example for batch translation); each provider
// otherwise keeps its own default.
export async function generate({ env, fetchImpl = fetch, providers = configuredProviders(env), provider: providerId, model: modelId, system, messages, now = Date.now(), maxTokens }) {
    const provider = providers.find(item => item.id === providerId);
    if (!provider) return { ok: false, status: 400, error: 'Choose one of the listed models.' };
    const requested = provider.models.find(([id]) => id === modelId) ?? provider.models[0];
    const queue = buildQueue(providers, provider, requested[0], now);
    const started = Date.now();
    const failures = [];
    const skipped = new Set();

    for (const entry of queue) {
        if (failures.length >= LIMITS.maxAttempts) break;
        if (skipped.has(entry.provider.id)) continue;
        const remaining = LIMITS.totalMs - (Date.now() - started);
        if (remaining < 2000) break;

        const spec = PROVIDERS[entry.provider.id].request(env[entry.provider.env], entry.id, system, messages);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), Math.min(LIMITS.attemptMs, remaining));
        let status = 0;
        try {
            const response = await fetchImpl(spec.url, {
                method: 'POST',
                headers: { 'content-type': 'application/json', ...spec.headers },
                body: JSON.stringify(spec.body),
                signal: controller.signal
            });
            status = response.status;
            const data = await response.json().catch(() => ({}));
            if (response.ok) {
                const reply = String(PROVIDERS[entry.provider.id].reply(data) ?? '').trim();
                if (reply) {
                    const first = failures[0];
                    return {
                        ok: true,
                        reply,
                        provider: entry.provider.id,
                        providerLabel: entry.provider.label,
                        model: entry.id,
                        label: displayName(entry.provider, entry.label),
                        ...(first ? { fallback: { from: first.label, reason: first.reason } } : {})
                    };
                }
                status = 204;
            } else {
                console.error(`${entry.provider.id}/${entry.id} returned ${status}:`, redact(JSON.stringify(data?.error ?? data), env));
            }
        } catch (error) {
            status = 0;
            console.error(`${entry.provider.id}/${entry.id} request failed:`, error.name);
        } finally {
            clearTimeout(timer);
        }
        if (status === 429) cooldowns.set(`${entry.provider.id}|${entry.id}`, now + LIMITS.cooldownMs);
        // A bad key fails every model of that provider, so do not waste attempts on its siblings.
        if (status === 401 || status === 403) skipped.add(entry.provider.id);
        failures.push({ label: displayName(entry.provider, entry.label), reason: reasonFor(status), status });
    }

    const status = failures.length === 1 ? failures[0].status : 0;
    return {
        ok: false,
        status: 502,
        error: failures.length > 1
            ? 'All the AI models are busy or unavailable right now. Please try again in a minute.'
            : status === 429
                ? 'This model has hit its rate or quota limit. Try again shortly or pick another model.'
                : 'The model provider had a problem. Try again or pick another model.'
    };
}
