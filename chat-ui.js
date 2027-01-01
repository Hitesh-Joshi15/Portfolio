// The "Talk to my portfolio" chat interface. One implementation is mounted in three places:
// the floating popup (variant "popup"), the full page tools/portfolio-chat.html (variant "page")
// and the news story discussion (variant "inline" with a story context).

import { loadConfig, fillModelSelect, sendChat, renderRich, MAX_INPUT, PREVIEW_PROVIDERS } from './tools/js/chat-core.js';

const base = new URL('.', import.meta.url);
const url = path => new URL(path, base).href;
const AVATAR = url('images/Hitesh-icon-ai.webp');

const NS = 'http://www.w3.org/2000/svg';
const ICONS = {
    close: 'M18 6 6 18M6 6l12 12',
    open: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
    send: 'M12 19V5M5 12l7-7 7 7',
    stop: 'M7 7h10v10H7z',
    fresh: 'M12 5v14M5 12h14'
};

const MODEL_KEY = 'pcwModel';
const MAX_SAVED = 20;
const MAX_SUGGESTIONS = 4;

const store = {
    get(key) {
        try { return sessionStorage.getItem(key); } catch { return null; }
    },
    set(key, value) {
        try { sessionStorage.setItem(key, value); } catch { /* storage may be blocked */ }
    }
};

function icon(name) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', name === 'stop' ? 'pcw-icon fill' : 'pcw-icon');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
}

function el(tag, className, attributes = {}, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    for (const [key, value] of Object.entries(attributes)) {
        if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children);
    return node;
}

const avatar = className => el('span', className, {}, el('img', '', { src: AVATAR, alt: '', decoding: 'async' }));

function restore(key) {
    if (!key) return [];
    try {
        const saved = JSON.parse(store.get(key));
        return Array.isArray(saved) ? saved.filter(m => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string') : [];
    } catch {
        return [];
    }
}

async function portfolioSuggestions() {
    const { entries } = await (await fetch(url('data/chatbot/faq.json'))).json();
    return entries.filter(entry => entry.suggested).map(entry => entry.question);
}

function describe(result) {
    return result.fallback ? `${result.fallback.from} ${result.fallback.reason}, so ${result.label} answered.` : result.label ?? '';
}

// options: variant, title, heading, intro, placeholder, fine, suggestions (array, async function,
// null for none; the portfolio FAQ by default), context (object or function), storageKey (null to
// keep nothing), ownModel (list HiTEX as "coming soon"), fullPageHref, onClose.
export function mountChat(root, options = {}) {
    const o = {
        variant: 'popup',
        title: "Hitesh's AI",
        heading: "Hi, I'm Hitesh's AI assistant",
        intro: 'Ask me about his experience, projects, skills or education.',
        placeholder: 'Ask about Hitesh…',
        fine: "AI can make mistakes. Answers come from Hitesh's public portfolio information.",
        suggestions: portfolioSuggestions,
        context: null,
        storageKey: 'pcwChat',
        ownModel: true,
        fullPageHref: null,
        onClose: null,
        ...options
    };
    const history = restore(o.storageKey);
    let ready = false;
    let busy = false;
    let discard = false;
    let controller = null;
    let failure = null;
    let empty = null;

    const ui = {
        model: el('select', 'pcw-select', { 'aria-label': 'AI model', disabled: true }, new Option('Loading…', '')),
        log: el('div', 'pcw-log', { role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation' }),
        chips: el('div', 'pcw-chips', { 'aria-label': 'Suggested questions', hidden: true }),
        note: el('p', 'pcw-note', { role: 'status' }),
        input: el('textarea', 'pcw-input', { rows: 1, maxlength: MAX_INPUT, placeholder: o.placeholder, 'aria-label': 'Your question', disabled: true }),
        send: el('button', 'pcw-send', { type: 'submit', 'aria-label': 'Send', disabled: true }, icon('send')),
        stop: el('button', 'pcw-send stop', { type: 'button', 'aria-label': 'Stop', hidden: true }, icon('stop'))
    };

    const iconButton = (label, glyph, tag = 'button', attributes = {}) =>
        el(tag, 'pcw-icon-btn', { 'aria-label': label, title: label, ...(tag === 'button' ? { type: 'button' } : {}), ...attributes }, icon(glyph));
    const fresh = iconButton('New chat', 'fresh');
    const actions = el('div', 'pcw-actions', {}, fresh);
    if (o.fullPageHref) actions.append(iconButton('Open in full page', 'open', 'a', { href: o.fullPageHref }));
    const closer = o.onClose ? iconButton('Close chat', 'close') : null;
    if (closer) actions.append(closer);

    const form = el('form', 'pcw-form', {}, ui.input, ui.send, ui.stop);
    root.classList.add('pcw-chat', `pcw-${o.variant}`);
    root.append(
        el('header', 'pcw-head', {},
            avatar('pcw-avatar'),
            el('div', 'pcw-title', {}, el('strong', '', {}, o.title), el('label', 'pcw-modelpick', {}, el('span', 'pcw-dot', { 'aria-hidden': 'true' }), ui.model)),
            actions),
        ui.log, ui.note, form,
        el('p', 'pcw-fine', {}, o.fine));

    function showEmpty() {
        empty = el('div', 'pcw-empty', {}, avatar('pcw-hero'), el('h2', '', {}, o.heading), el('p', '', {}, o.intro), ui.chips);
        ui.log.replaceChildren(empty);
    }

    function addMessage(role, text, kind = '', meta = '') {
        empty?.remove();
        empty = null;
        const bubble = el('div', `pcw-msg ${kind}`.trim());
        if (kind === 'pending') bubble.append(el('span', 'pcw-dots', { 'aria-label': 'Thinking' }, el('i'), el('i'), el('i')));
        else if (role === 'assistant' && !kind) renderRich(bubble, text);
        else bubble.textContent = text;
        const column = el('div', 'pcw-col', {}, bubble);
        if (meta) column.append(el('div', 'pcw-meta', {}, meta));
        const row = el('div', `pcw-row ${role}`, {}, ...(role === 'assistant' ? [avatar('pcw-mini')] : []), column);
        ui.log.append(row);
        ui.log.scrollTop = ui.log.scrollHeight;
        return row;
    }

    const save = () => o.storageKey && store.set(o.storageKey, JSON.stringify(history.slice(-MAX_SAVED)));

    function update() {
        ui.model.disabled = !ready || busy;
        ui.input.disabled = !ready;
        ui.send.hidden = busy;
        ui.send.disabled = !ready;
        ui.stop.hidden = !busy;
        ui.chips.querySelectorAll('button').forEach(button => { button.disabled = !ready || busy; });
        ui.chips.hidden = !ui.chips.childElementCount;
    }

    function setNote(text, isError = false) {
        ui.note.textContent = text;
        ui.note.classList.toggle('error', isError);
    }

    function resize() {
        ui.input.style.height = 'auto';
        const border = ui.input.offsetHeight - ui.input.clientHeight;
        ui.input.style.height = `${Math.min(ui.input.scrollHeight + border, 120)}px`;
    }

    async function send(text) {
        text = text.trim();
        if (!ready || busy || !text) return;
        failure?.remove();
        failure = null;
        busy = true;
        discard = false;
        controller = new AbortController();
        setNote('');
        const asked = addMessage('user', text);
        ui.input.value = '';
        resize();
        const pending = addMessage('assistant', '', 'pending');
        update();
        try {
            const result = await sendChat({
                model: ui.model.value,
                messages: [...history, { role: 'user', content: text }],
                context: typeof o.context === 'function' ? o.context() : o.context,
                signal: controller.signal
            });
            history.push({ role: 'user', content: text }, { role: 'assistant', content: result.reply });
            save();
            pending.remove();
            addMessage('assistant', result.reply, '', describe(result));
        } catch (error) {
            pending.remove();
            asked.remove();
            if (!discard) ui.input.value = text;
            resize();
            if (error.name === 'AbortError') setNote(discard ? '' : 'Stopped.');
            else failure = addMessage('assistant', error instanceof TypeError ? 'Could not reach the chat service. Please try again.' : error.message, 'error');
        } finally {
            busy = false;
            controller = null;
            update();
            ui.input.focus();
        }
    }

    function reset() {
        discard = true;
        controller?.abort();
        history.length = 0;
        save();
        failure = null;
        setNote('');
        showEmpty();
        update();
        ui.input.focus();
    }

    async function loadModels() {
        // The preview list keeps the picker filled when the API is unreachable or has no keys yet.
        const listed = (await loadConfig())?.providers;
        const providers = listed?.length ? listed : PREVIEW_PROVIDERS;
        const own = new Option('HiTEX (coming soon)', 'hitex');
        own.disabled = true;
        fillModelSelect(ui.model, providers, { extra: o.ownModel ? [own] : [] });
        const saved = store.get(MODEL_KEY);
        if (saved && [...ui.model.options].some(option => option.value === saved && !option.disabled)) ui.model.value = saved;
        ready = true;
        update();
    }

    async function loadSuggestions() {
        try {
            const questions = typeof o.suggestions === 'function' ? await o.suggestions() : o.suggestions;
            ui.chips.replaceChildren(...(questions ?? []).slice(0, MAX_SUGGESTIONS).map(question => {
                const chip = el('button', 'pcw-chip', { type: 'button' }, question);
                chip.addEventListener('click', () => send(question));
                return chip;
            }));
            update();
        } catch { /* suggestions are optional */ }
    }

    form.addEventListener('submit', event => {
        event.preventDefault();
        send(ui.input.value);
    });
    ui.input.addEventListener('input', resize);
    ui.input.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            form.requestSubmit();
        }
    });
    ui.stop.addEventListener('click', () => controller?.abort());
    ui.model.addEventListener('change', () => store.set(MODEL_KEY, ui.model.value));
    fresh.addEventListener('click', reset);
    closer?.addEventListener('click', o.onClose);

    showEmpty();
    history.forEach(({ role, content }) => addMessage(role, content));
    update();
    Promise.all([loadModels(), loadSuggestions()]).catch(() => {
        ui.model.replaceChildren(new Option('Not available', ''));
        setNote('The chat could not load. Check your connection and reload the page.', true);
    });

    return {
        focus() {
            if (ui.input.disabled) ui.model.focus();
            else ui.input.focus();
            ui.log.scrollTop = ui.log.scrollHeight;
        }
    };
}
