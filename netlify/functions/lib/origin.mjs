// Origin policy shared by /api/chat and /api/news. Pages on the function's own site may call it;
// so may the GitHub Pages copy of the site (over CORS, since it has no server functions) and any
// origin listed in CHAT_ALLOWED_ORIGINS (comma separated). Browsers always send Origin on POST, so a
// POST without one comes from a script. localhost pages are accepted only by a local `netlify dev`.
// Scripts can still fake headers; the rate limits and daily budget are what cap their use.

const BUILT_IN = ['https://hitesh-joshi.netlify.app', 'https://hitesh-joshi15.github.io'];
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const VARY = { vary: 'Origin', 'netlify-vary': 'header=Origin' };

// null = refuse; otherwise the CORS headers to add (none for same-site requests).
export function corsHeaders(request, env = {}) {
    const origin = request.headers.get('origin');
    if (!origin) return request.method === 'GET' || request.method === 'HEAD' ? {} : null;
    let from;
    try {
        from = new URL(origin);
    } catch {
        return null;
    }
    const self = new URL(request.url);
    if (from.host === self.host) return {};
    const allowed = [...BUILT_IN, ...String(env.CHAT_ALLOWED_ORIGINS ?? '').split(',').map(item => item.trim()).filter(Boolean)];
    if (allowed.includes(from.origin) || (LOCAL.has(from.hostname) && LOCAL.has(self.hostname))) {
        return { 'access-control-allow-origin': from.origin };
    }
    return null;
}

// Refuses other sites, answers CORS preflights, and adds CORS headers to whatever `run` returns.
export async function withOrigin(request, env, refusal, run) {
    const cors = corsHeaders(request, env);
    if (!cors) {
        return new Response(JSON.stringify({ error: refusal }), { status: 403, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...VARY } });
    }
    if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: { ...cors, ...VARY, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '7200' } });
    }
    const response = await run();
    for (const [name, value] of Object.entries({ ...cors, ...VARY })) response.headers.set(name, value);
    return response;
}
