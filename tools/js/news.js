// News page: Latest and Big stories lists, and a details dialog that shows how each outlet reports a
// story, an on-demand AI comparison of perspectives and a story chat. Stories come from /api/news.
// Nothing is labelled confirmed; the only note is an attributed fact-check flag. Outlets are only
// ever named, never linked.

import { initPage, setupTabs } from './common.js';

initPage();

// The GitHub Pages copy (hitesh-joshi15.github.io) has no server functions, so it reads the news from the Netlify site over CORS.
const API = `${location.hostname === 'hitesh-joshi15.github.io' ? 'https://hitesh-joshi.netlify.app' : ''}/api/news`;
const PAGE_SIZE = 12;
const DAY = 86400000;
const DEMO = new URLSearchParams(location.search).get('demo') === '1';
const NS = 'http://www.w3.org/2000/svg';

const ICONS = {
    false: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9 9l6 6M15 9l-6 6',
    unproven: 'M12 3.2 22 20.5H2zM12 10v4.2M12 17.4h.01',
    alert: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5v5.5M12 16.5h.01',
    compare: 'M4 6h7v12H4zM13 6h7v12h-7zM6.5 10h2M6.5 13h2M15.5 10h2M15.5 13h2',
    news: 'M4 5h13a2 2 0 0 1 2 2v12H6a2 2 0 0 1-2-2zM19 9h1.5a.5.5 0 0 1 .5.5V17a2 2 0 0 1-2 2M8 9h7M8 12.5h7M8 16h4'
};

// The only note a story can carry. The text shown comes from the server and names the fact-checkers.
// Flagging is deliberately cautious: some rumours go unflagged so that real news is never marked false.
const FLAGS = {
    false: {
        text: 'Rated false',
        meaning: 'At least two independent fact-checking organisations rated this same claim false, fake or misleading. The note names them; it is not this site’s own verdict.'
    },
    unproven: {
        text: 'Unverified claim',
        meaning: 'At least two independent fact-checking organisations checked this same claim and rated it unproven or missing context (or only one rated it false). The note names them.'
    }
};

// General sections shown first among the filter chips; everything else is a topic.
const SECTIONS = ['India', 'International'];

const SUGGESTIONS = ['How do outlets differ on this?', 'What is still unknown?', 'What background helps here?'];

const $ = selector => document.querySelector(selector);
const ui = {
    tabs: $('#tabs'),
    lists: { latest: $('#listLatest'), big: $('#listBig') },
    counts: { latest: $('#countLatest'), big: $('#countBig') },
    filters: $('#filters'),
    categories: $('#categories'),
    status: $('#status'),
    updated: $('#updated'),
    refresh: $('#refresh'),
    more: $('#more'),
    moreWrap: $('#moreWrap'),
    legend: $('#legend'),
    dialog: $('#story'),
    body: $('#storyBody'),
    close: $('#storyClose'),
    demo: $('#demoBanner')
};

const state = {
    data: null,
    tab: 'latest',
    category: 'All',
    shown: { latest: PAGE_SIZE, big: PAGE_SIZE },
    loading: false,
    openId: null,
    opener: null,
    session: 0,
    abort: null,
    observer: null,
    analyses: new Map()
};

/* ---------- Small helpers ---------- */

function el(tag, className, attributes = {}, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    for (const [key, value] of Object.entries(attributes)) {
        if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children);
    return node;
}

function icon(name) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
}

const plain = value => String(value ?? '').replace(/(?:https?:\/\/|www\.)\S+/gi, '').replace(/\s+/g, ' ').trim();
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function ago(iso, now = Date.now()) {
    const time = Date.parse(iso);
    if (!Number.isFinite(time)) return '';
    const minutes = Math.round((now - time) / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.round(hours / 24);
    if (days < 8) return `${days} d ago`;
    return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function clock(iso) {
    const time = new Date(iso);
    if (Number.isNaN(time.getTime())) return '';
    const sameDay = time.toDateString() === new Date().toDateString();
    return time.toLocaleString(undefined, sameDay ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function flagChip(kind) {
    return el('span', 'n-badge', { 'data-tone': kind }, icon(kind), FLAGS[kind].text);
}

function safeImage(url) {
    const value = String(url ?? '').trim();
    return /^https:\/\//i.test(value) || (DEMO && /^(?:data:image\/|demo-)/i.test(value)) ? value : '';
}

// A flag is shown only when it has a known kind, names at least two organisations that rated the
// claim and has note text. Older single-checker flags (e.g. from a cached response) are dropped.
function cleanFlag(flag) {
    if (!flag || typeof flag !== 'object' || !FLAGS[flag.kind]) return null;
    const by = [...new Set((Array.isArray(flag.by) ? flag.by : []).map(name => plain(name).slice(0, 60)).filter(Boolean))].slice(0, 6);
    const text = plain(flag.text).slice(0, 300);
    return by.length >= 2 && text ? { kind: flag.kind, by, text } : null;
}

// Older data called non-Indian general news "World"; the page calls it "International".
function sectionName(category) {
    return !category || category === 'World' ? 'International' : category;
}

// Defensive copy: no URL text survives in what we display, and older verdict fields are ignored.
function cleanStory(story) {
    if (!story || typeof story !== 'object' || !story.id || !story.headline) return null;
    const sources = (Array.isArray(story.sources) ? story.sources : [])
        .map(source => {
            const clean = { name: plain(source?.name).slice(0, 60), title: plain(source?.title).slice(0, 220), published: String(source?.published ?? '').slice(0, 40) };
            const translatedFrom = plain(source?.translatedFrom).slice(0, 30);
            return translatedFrom ? { ...clean, translatedFrom } : clean;
        })
        .filter(source => source.name);
    return {
        id: String(story.id),
        headline: plain(story.headline).slice(0, 220),
        snippet: plain(story.snippet).slice(0, 260),
        image: safeImage(story.image),
        imageCredit: plain(story.imageCredit).slice(0, 60),
        sources,
        publishedAt: String(story.publishedAt ?? ''),
        firstSeen: String(story.firstSeen ?? story.publishedAt ?? ''),
        lastSeen: String(story.lastSeen ?? story.publishedAt ?? ''),
        category: sectionName(plain(story.category).slice(0, 30)),
        related: Math.max(0, Math.min(99, Number(story.related) || 0)),
        flag: cleanFlag(story.flag),
        demo: Boolean(story.demo)
    };
}

/* ---------- Loading ---------- */

class NewsError extends Error {
    constructor(kind, message) {
        super(message);
        this.kind = kind;
    }
}

async function fetchNews() {
    if (DEMO) return demoData();
    let response;
    try {
        response = await fetch(API, { headers: { accept: 'application/json' } });
    } catch {
        throw new NewsError('network', 'Could not reach the news service. Check your connection and try again.');
    }
    const data = (response.headers.get('content-type') || '').includes('json') ? await response.json().catch(() => null) : null;
    if (!data) throw new NewsError('local', 'News is unavailable in this local preview. It runs on the live site.');
    if (!response.ok) throw new NewsError('server', data.error || 'The news service could not load the stories right now. Please try again.');
    if (!Array.isArray(data.latest) || !Array.isArray(data.big)) throw new NewsError('server', 'The news service returned an unexpected answer. Please try again.');
    return data;
}

async function load() {
    if (state.loading) return;
    state.loading = true;
    ui.refresh.disabled = true;
    if (!state.data) renderSkeleton();
    else setStatus('Refreshing…', 'quiet');
    try {
        const data = await fetchNews();
        state.data = {
            generatedAt: String(data.generatedAt ?? ''),
            notice: typeof data.notice === 'string' ? data.notice : '',
            latest: data.latest.map(cleanStory).filter(Boolean),
            big: data.big.map(cleanStory).filter(Boolean)
        };
        state.shown = { latest: PAGE_SIZE, big: PAGE_SIZE };
        clearStatus();
        render();
        openFromHash();
    } catch (error) {
        if (state.data) {
            setStatus(`${error.message} Showing the stories loaded earlier.`, 'error', true);
            render();
        } else {
            showFailure(error);
        }
    } finally {
        state.loading = false;
        ui.refresh.disabled = false;
    }
}

/* ---------- Status area ---------- */

function setStatus(message, kind = '', withRetry = false) {
    const note = el('div', `t-note ${kind}`.trim(), {}, el('p', kind === 'quiet' ? 'n-quiet' : '', {}, message));
    if (withRetry) note.append(retryButton());
    ui.status.replaceChildren(note);
}

function clearStatus() {
    ui.status.replaceChildren();
}

function retryButton() {
    const button = el('button', 't-btn small', { type: 'button' }, 'Try again');
    button.addEventListener('click', load);
    return button;
}

function showFailure(error) {
    ui.filters.hidden = true;
    ui.moreWrap.hidden = true;
    ui.lists.latest.replaceChildren();
    ui.lists.big.replaceChildren();
    ui.counts.latest.textContent = ui.counts.big.textContent = '';
    ui.updated.textContent = '';
    const note = el('div', `t-note ${error.kind === 'local' ? '' : 'error'}`.trim(), {}, el('p', '', {}, error.message));
    if (error.kind === 'local') {
        const demo = el('a', 't-btn small', { href: `${location.pathname}?demo=1` }, 'View demo stories');
        note.append(demo);
    } else {
        note.append(retryButton());
    }
    ui.status.replaceChildren(note);
}

function renderSkeleton() {
    ui.status.replaceChildren(el('p', 'n-quiet', {}, 'Loading the latest news…'));
    for (const list of Object.values(ui.lists)) {
        list.replaceChildren(...Array.from({ length: 5 }, () => el('li', '', { 'aria-hidden': 'true' },
            el('div', 'n-card n-skel', {},
                el('div', 'n-thumb'),
                el('div', 'n-body', {}, el('span', 'n-line title'), el('span', 'n-line'), el('span', 'n-line short'))))));
    }
}

/* ---------- Filtering and list rendering ---------- */

const NOTICE_INTRO = /^(?:Stories are shown as reported[\s\S]*?AI can make mistakes\.|Headlines are summarised[^.]*\.\s*Labels are automatic[^.]*\.)\s*/;

function render() {
    const data = state.data;
    if (!data) return;
    ui.filters.hidden = false;
    ui.demo.hidden = !DEMO;

    const tabs = {};
    for (const key of ['latest', 'big']) {
        tabs[key] = { all: data[key], filtered: data[key].filter(story => state.category === 'All' || story.category === state.category) };
        ui.counts[key].textContent = String(data[key].length);
    }

    const current = tabs[state.tab];
    renderCategories(current.all);
    if (state.category !== 'All' && !current.all.some(story => story.category === state.category)) {
        state.category = 'All';
        return render();
    }

    for (const key of ['latest', 'big']) {
        const items = tabs[key].filtered.slice(0, state.shown[key]);
        ui.lists[key].replaceChildren(...items.map((story, index) => storyCard(story, key, key === 'big' ? index + 1 : 0)));
    }

    ui.moreWrap.hidden = current.filtered.length <= state.shown[state.tab];
    ui.updated.textContent = data.generatedAt ? `Updated ${clock(data.generatedAt)}` : '';
    if (data.generatedAt) ui.updated.title = new Date(data.generatedAt).toLocaleString();

    // The standard notice repeats the page intro, so only extra notes (such as unreachable feeds) are shown.
    const extra = data.notice.replace(NOTICE_INTRO, '').trim();
    if (!ui.status.querySelector('.error')) {
        if (!current.filtered.length) {
            ui.status.replaceChildren(emptyNote(current.all.length));
        } else if (extra) {
            ui.status.replaceChildren(el('div', 't-note', {}, el('p', 'n-quiet', {}, extra)));
        } else {
            clearStatus();
        }
    }
}

function emptyNote(total) {
    if (!total) return el('div', 't-note', {}, el('p', '', {}, 'No stories to show yet. The lists fill up as outlets publish, so please check back in a few minutes.'));
    const note = el('div', 't-note', {}, el('p', '', {}, 'No stories match this topic.'));
    const reset = el('button', 't-btn small', { type: 'button' }, 'Show all topics');
    reset.addEventListener('click', () => {
        state.category = 'All';
        render();
    });
    note.append(reset);
    return note;
}

function renderCategories(stories) {
    const counts = new Map();
    for (const story of stories) counts.set(story.category, (counts.get(story.category) ?? 0) + 1);
    const rank = name => (SECTIONS.includes(name) ? SECTIONS.indexOf(name) : SECTIONS.length);
    const names = [...counts.keys()].sort((a, b) => rank(a) - rank(b) || counts.get(b) - counts.get(a) || a.localeCompare(b));
    const chip = (name, label) => {
        const button = el('button', 't-chip', { type: 'button', 'aria-pressed': String(state.category === name) }, label);
        button.addEventListener('click', () => {
            state.category = name;
            render();
        });
        return button;
    };
    ui.categories.replaceChildren(chip('All', `All (${stories.length})`), ...names.map(name => chip(name, `${name} (${counts.get(name)})`)));
}

function storyCard(story, tab, rank) {
    const thumb = el('div', 'n-thumb', {}, icon('news'));
    if (rank) thumb.append(el('span', 'n-rank', { 'aria-hidden': 'true' }, String(rank)));
    if (story.image) {
        const credit = el('span', 'n-credit', {}, story.imageCredit || story.sources[0]?.name || '');
        const image = el('img', '', { src: story.image, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
        image.addEventListener('error', () => {
            image.remove();
            credit.remove();
        });
        thumb.append(image);
        if (credit.textContent) thumb.append(credit);
    }

    const open = el('button', 'n-open', { type: 'button', 'aria-haspopup': 'dialog' }, story.headline);
    open.addEventListener('click', () => openStory(story.id, open));

    const facts = el('div', 'n-facts', {}, el('span', '', {}, plural(story.sources.length || 1, 'outlet')));
    if (tab === 'big') {
        const days = spanDays(story);
        if (days >= 2) facts.append(el('span', '', {}, `In the news for ${days} days`));
        facts.append(el('span', '', {}, `Updated ${ago(story.lastSeen)}`));
    } else {
        facts.append(el('span', '', {}, ago(story.publishedAt)));
    }
    facts.append(el('span', '', {}, story.category));
    if (story.related) facts.append(el('span', '', {}, `+${story.related} related`));
    if (story.demo) facts.append(el('span', 'n-demo-tag', {}, 'Demo'));

    const body = el('div', 'n-body', {}, el('h3', 'n-title', {}, open));
    if (story.flag) body.append(flagLine(story.flag));
    body.append(el('p', 'n-snippet', {}, story.snippet), facts);
    const attributes = { 'data-id': story.id };
    if (story.flag) attributes['data-tone'] = story.flag.kind;
    return el('li', '', {}, el('article', `n-card${story.flag ? ' has-flag' : ''}`, attributes, thumb, body));
}

// Chip plus the attributed note, e.g. "Rated false · Fact-checkers BOOM and Snopes rated this claim false or misleading."
function flagLine(flag) {
    return el('p', 'n-flag', { 'data-tone': flag.kind }, flagChip(flag.kind), el('span', '', {}, flag.text));
}

function spanDays(story) {
    const span = Date.parse(story.lastSeen) - Date.parse(story.firstSeen);
    return Number.isFinite(span) && span > 0 ? Math.ceil(span / DAY) : 0;
}

/* ---------- Story details ---------- */

const findStory = id => [...(state.data?.latest ?? []), ...(state.data?.big ?? [])].find(story => story.id === id);

function openStory(id, opener) {
    const story = findStory(id);
    if (!story) return false;
    state.abort?.abort();
    state.observer?.disconnect();
    state.session++;
    state.openId = id;
    state.opener = opener ?? state.opener;
    state.abort = new AbortController();
    renderDetail(story, state.session);
    if (!ui.dialog.open) ui.dialog.showModal();
    document.documentElement.classList.add('n-lock');
    ui.body.scrollTop = 0;
    history.replaceState(null, '', `${location.pathname}${location.search}#story=${encodeURIComponent(id)}`);
    ui.body.querySelector('.n-d-title')?.focus();
    return true;
}

function closeStory() {
    if (ui.dialog.open) ui.dialog.close();
}

function onClosed() {
    state.abort?.abort();
    state.observer?.disconnect();
    state.session++;
    const id = state.openId;
    state.openId = null;
    ui.body.replaceChildren();
    document.documentElement.classList.remove('n-lock');
    if (location.hash.startsWith('#story=')) history.replaceState(null, '', `${location.pathname}${location.search}`);
    const target = state.opener?.isConnected ? state.opener : document.querySelector(`.n-card[data-id="${CSS.escape(id ?? '')}"] .n-open`);
    state.opener = null;
    (target ?? ui.tabs.querySelector('[aria-selected="true"]'))?.focus();
}

function openFromHash() {
    const match = /^#story=(.+)$/.exec(location.hash);
    if (!match) {
        if (ui.dialog.open) closeStory();
        return;
    }
    let id = match[1];
    try { id = decodeURIComponent(id); } catch { /* keep the raw id */ }
    if (id === state.openId) return;
    if (!openStory(id)) {
        history.replaceState(null, '', `${location.pathname}${location.search}`);
        setStatus('That story is no longer in the lists. Here are the current ones.', 'quiet');
    }
}

function renderDetail(story, session) {
    const sources = story.sources.length ? story.sources : [];
    const header = el('div', 'n-d-head', {}, el('span', '', {}, plural(sources.length || 1, 'outlet')), el('span', '', {}, story.category), el('span', '', {}, `First reported ${ago(story.firstSeen || story.publishedAt)}`));
    if (story.demo) header.append(el('span', 'n-demo-tag', {}, 'Demo'));

    const parts = [header, el('h2', 'n-d-title', { id: 'storyTitle', tabindex: '-1' }, story.headline)];

    if (story.flag) {
        parts.push(el('div', 'n-flagnote', { 'data-tone': story.flag.kind, role: 'note' },
            icon(story.flag.kind),
            el('div', '', {},
                el('p', 'n-flagnote-title', {}, FLAGS[story.flag.kind].text),
                el('p', '', {}, story.flag.text),
                el('p', 'n-flagnote-hint', {}, 'This note reports what the named fact-checkers concluded. It is not this site’s own verdict.'))));
    }

    if (story.image) {
        const image = el('img', '', { src: story.image, alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
        const figure = el('figure', 'n-hero', {}, image, el('figcaption', '', {}, `Image: ${story.imageCredit || sources[0]?.name || 'the publisher'}`));
        image.addEventListener('error', () => figure.remove());
        parts.push(figure);
    }
    if (story.snippet) parts.push(el('p', 'n-d-snippet', {}, story.snippet));

    parts.push(perspectivesSection(sources));

    const ai = el('div', 'n-ai', { 'aria-live': 'polite', tabindex: '-1' });
    parts.push(el('section', 'n-sec', { 'aria-labelledby': 'aiTitle' },
        el('h3', '', { id: 'aiTitle' }, 'AI: compare perspectives ', el('span', 'n-ai-tag', {}, 'AI-generated')),
        el('p', 't-hint', {}, 'The AI sets out what the outlets share, where their accounts or framing differ and what is not yet known. It does not judge who is right and can make mistakes.'),
        ai));

    const chat = el('div', 'n-chat');
    parts.push(el('section', 'n-sec', { 'aria-labelledby': 'chatTitle' },
        el('h3', '', { id: 'chatTitle' }, 'Ask AI about this story'),
        el('p', 't-hint', {}, 'Explore the different perspectives or the background. The AI only sees the details on this page.'),
        chat));

    ui.body.replaceChildren(...parts);
    showCompare(story, ai, session);
    mountStoryChat(story, chat, session);
}

// How each outlet reports the story, side by side, in its own words. Names only: no links.
// Reports from outlets that publish in another language are shown in machine translation, marked as such.
function perspectivesSection(sources) {
    const section = el('section', 'n-sec', { 'aria-labelledby': 'srcTitle' }, el('h3', '', { id: 'srcTitle' }, 'How each outlet reports it'));
    const translated = sources.some(source => source.translatedFrom)
        ? ' Headlines marked as machine-translated were written in another language and translated into English automatically, so their exact wording may differ.'
        : '';
    section.append(el('p', 't-hint', {}, (sources.length > 1
        ? 'Each outlet’s own headline, in the order they published. Outlets differ in viewpoint; compare their wording. This page does not link to them.'
        : 'Only one outlet in our feeds has reported this so far. This page does not link to it.') + translated));
    if (sources.length) {
        section.append(el('ul', 'n-persp', {}, ...sources.map(source => {
            const when = source.published ? el('time', '', { datetime: source.published, title: clock(source.published) }, ago(source.published)) : '';
            const language = source.translatedFrom ? el('p', 'n-persp-lang', {}, `Machine-translated from ${source.translatedFrom}`) : '';
            return el('li', '', {}, el('div', 'n-persp-head', {}, el('strong', '', {}, source.name), when), el('p', 'n-persp-title', {}, source.title ? `“${source.title}”` : 'Headline not available'), language);
        })));
    } else {
        section.append(el('p', '', {}, 'No outlet names were provided for this story.'));
    }
    return section;
}

/* ---------- AI: compare perspectives ---------- */

async function requestAnalysis(story, signal) {
    if (DEMO) {
        await new Promise(resolve => setTimeout(resolve, 500));
        return demoAnalysis(story);
    }
    let response;
    try {
        response = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'compare', id: story.id }), signal });
    } catch (error) {
        if (error.name === 'AbortError') throw error;
        throw new Error('Could not reach the AI comparison service. Please try again.');
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.analysis) throw new Error(data?.error || 'The AI comparison could not be completed. Please try again.');
    return data;
}

// The comparison runs only when asked, so opening a story never spends an AI request.
function showCompare(story, container, session) {
    const cached = state.analyses.get(story.id);
    if (cached) return showAnalysis(container, cached, story);
    const start = el('button', 't-btn small', { type: 'button' }, icon('compare'), story.sources.length > 1 ? 'Compare the outlets’ accounts' : 'Summarise what this outlet reports');
    start.addEventListener('click', () => runAnalysis(story, container, session));
    container.replaceChildren(el('div', 'n-ai-start', {}, start));
}

async function runAnalysis(story, container, session) {
    // The start and retry buttons are replaced below, so keep keyboard focus inside the result area.
    const hadFocus = container.contains(document.activeElement);
    container.replaceChildren(el('div', 'n-ai-skel', { role: 'img', 'aria-label': 'Comparing the outlets' }, el('i'), el('i'), el('i'), el('i'), el('i')), el('span', 'n-quiet t-hint', {}, 'Comparing the outlets…'));
    if (hadFocus) container.focus({ preventScroll: true });
    try {
        const result = await requestAnalysis(story, state.abort.signal);
        if (session !== state.session) return;
        state.analyses.set(story.id, result);
        showAnalysis(container, result, story);
    } catch (error) {
        if (error.name === 'AbortError' || session !== state.session) return;
        const retry = el('button', 't-btn small', { type: 'button' }, 'Try again');
        retry.addEventListener('click', () => runAnalysis(story, container, session));
        container.replaceChildren(el('div', 'n-error', { role: 'alert' }, icon('alert'), el('span', '', {}, error.message), retry));
    }
}

const textList = items => (Array.isArray(items) ? items : []).map(plain).filter(Boolean);

function differenceList(items) {
    return (Array.isArray(items) ? items : []).map(item => typeof item === 'string'
        ? { point: plain(item), outlets: [] }
        : { point: plain(item?.point), outlets: textList(item?.outlets) }).filter(item => item.point);
}

function showAnalysis(container, result, story) {
    const { analysis, ai } = result;
    const single = story.sources.length < 2;
    const nodes = [];
    const group = (title, items) => {
        if (items.length) nodes.push(el('div', 'n-ai-group', {}, el('h4', '', {}, title), el('ul', '', {}, ...items)));
    };
    group(single ? 'What this outlet reports' : 'What the outlets broadly share', textList(analysis.common).map(item => el('li', '', {}, item)));
    group('Where accounts or framing differ', differenceList(analysis.differences).map(item =>
        el('li', '', {}, item.point, item.outlets.length ? el('span', 'n-ai-outlets', {}, ` (${item.outlets.join(', ')})`) : '')));
    group('Not yet established', textList(analysis.unknown).map(item => el('li', '', {}, item)));
    if (nodes.length === 0) nodes.push(el('p', 'n-ai-note', {}, 'The AI did not find specific points to compare for this story.'));
    if (plain(analysis.note)) nodes.push(el('p', 'n-ai-note', {}, plain(analysis.note)));
    const who = ai?.providerLabel ? ` Generated by ${plain(ai.providerLabel)}.` : '';
    nodes.push(el('p', 'n-ai-limits', {}, `${plain(analysis.limits) || 'This AI compared the outlets’ headlines and summaries only. It does not judge which account is right and can make mistakes.'}${who}`));
    container.replaceChildren(...nodes);
}

/* ---------- Story chat ---------- */

// Only the story id is sent; the server looks the story and any AI comparison up itself.
const chatContext = story => ({ type: 'news', id: story.id });

// The shared chat turns any URL a model writes into a link. News answers must not link out, so show those as plain text.
function removeLinks(root) {
    for (const anchor of root.querySelectorAll('.pcw-msg a')) anchor.replaceWith(document.createTextNode(anchor.textContent));
}

async function mountStoryChat(story, container, session) {
    try {
        const { mountChat } = await import('../../chat-ui.js');
        if (session !== state.session) return;
        mountChat(container, {
            variant: 'inline',
            title: 'Ask AI about this story',
            heading: 'Discuss this story',
            intro: 'Ask how the outlets’ accounts differ, what is still unknown, or for background.',
            placeholder: 'Ask about this story…',
            fine: 'AI can make mistakes. It only sees the headlines, summary and outlet names on this page, and it does not decide which account is right.',
            suggestions: SUGGESTIONS,
            context: () => chatContext(story),
            storageKey: null,
            ownModel: false
        });
        state.observer = new MutationObserver(() => removeLinks(container));
        state.observer.observe(container, { childList: true, subtree: true });
    } catch {
        if (session === state.session) container.replaceChildren(el('p', 'n-chat-fallback', {}, 'The chat could not load. Check your connection and reopen this story.'));
    }
}

/* ---------- Page wiring ---------- */

function renderLegend() {
    ui.legend.replaceChildren(...Object.keys(FLAGS).map(kind => el('li', '', {}, flagChip(kind), el('span', '', {}, FLAGS[kind].meaning))));
}

setupTabs(ui.tabs, tab => {
    state.tab = tab.id === 'tabBig' ? 'big' : 'latest';
    render();
});

ui.refresh.addEventListener('click', load);

ui.more.addEventListener('click', () => {
    const list = ui.lists[state.tab];
    const before = list.children.length;
    state.shown[state.tab] += PAGE_SIZE;
    render();
    list.children[before]?.querySelector('.n-open')?.focus();
});

ui.close.addEventListener('click', closeStory);
ui.dialog.addEventListener('close', onClosed);
ui.dialog.addEventListener('click', event => {
    if (event.target === ui.dialog) closeStory();
});
ui.dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        event.preventDefault();
        closeStory();
    }
});
window.addEventListener('hashchange', openFromHash);

renderLegend();
load();

/* ---------- Demo data (only with ?demo=1) ---------- */

function art(from, to, glyph) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="300" height="200" fill="url(#g)"/><text x="150" y="122" font-size="64" text-anchor="middle" fill="rgba(255,255,255,.85)" font-family="sans-serif">${glyph}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function demoData() {
    const now = Date.now();
    const at = hours => new Date(now - hours * 3600000).toISOString();
    const source = (name, hours, title) => ({ name, published: at(hours), title });
    const story = (id, headline, snippet, category, hours, sources, extra = {}) => ({
        id, headline: `Demo: ${headline}`, snippet, category, sources, image: '', imageCredit: '',
        publishedAt: at(hours), firstSeen: at(hours), lastSeen: at(Math.max(0.5, hours - 2)), related: 0, flag: null, demo: true, ...extra
    });
    const climate = [
        source('Demo Wire', 3, 'Twelve nations sign emissions pact after two days of talks'),
        source('Demo Daily', 2.6, 'Leaders hail “historic” climate pact as a turning point'),
        source('Demo Herald', 2.2, 'Climate deal signed, but industry groups warn of job losses'),
        source('Demo Post', 1.8, 'Emissions pact leaves funding questions unanswered'),
        source('Demo Times', 1.4, 'Critics say new climate targets go too far, others not far enough')
    ];
    const latest = [
        story('democlimate1', 'Regional leaders sign climate agreement', 'Leaders from twelve countries signed a joint pact on emissions targets after two days of talks. Outlets differ on what it means for jobs and funding.', 'International', 3,
            climate, { image: art('#0e7490', '#2563eb', '🌍'), imageCredit: 'Demo Wire', related: 2 }),
        story('demostorm1', 'Storm nears coast as ports close', 'Several ports have suspended operations as the storm approaches. Officials say the track could still change.', 'International', 1.2,
            [source('Demo Daily', 1.2, 'Ports close as storm nears'), source('Demo Post', 0.8, 'Storm: shipping halted at several ports')],
            { image: art('#475569', '#1e293b', '🌀'), imageCredit: 'Demo Daily' }),
        story('demobattery1', 'Startup says its battery charges in two minutes', 'A start-up announced the prototype at a press event. Only one outlet in the feeds has reported it so far.', 'Technology', 5,
            [source('Demo Tech', 5, 'Start-up unveils two-minute charging battery')], { image: 'demo-missing-image.jpg', imageCredit: 'Demo Tech' }),
        story('demowater1', 'Viral post claims city water has been contaminated', 'A widely shared post says the water supply is unsafe. The outlets below report on the post and the reaction to it.', 'Health', 11,
            [source('Demo Local', 11, 'Viral post claims city water is contaminated'), source('Demo Daily', 9, 'Residents share viral claim about contaminated water')],
            { flag: { kind: 'false', by: ['Demo Fact Check', 'Demo Verify'], text: 'Fact-checkers Demo Fact Check and Demo Verify rated this claim false or misleading.' }, image: art('#b91c1c', '#7f1d1d', '💧'), imageCredit: 'Demo Local' }),
        story('demovideo1', 'Video claims minister promised free phones for students', 'A clip shared on social media is said to show the announcement. The outlets below report on the clip.', 'India', 7,
            [source('Demo Local', 7, 'Viral video claims free phones for all students'), source('Demo Post', 6, 'Claim of free phones for students circulates online')],
            { flag: { kind: 'unproven', by: ['Demo Verify', 'Demo Check'], text: 'Fact-checkers Demo Verify and Demo Check rated this claim unproven or missing context.' }, image: art('#7c3aed', '#db2777', '📱'), imageCredit: 'Demo Local' }),
        story('demorail1', 'New rail link to cut Delhi–Mumbai travel time', 'Officials say the first section opens next year. Outlets differ on the cost and the timeline.', 'India', 4,
            [source('Demo India Daily', 4, 'Rail link to cut Delhi–Mumbai trip by hours'), source('Demo National', 3.5, 'Cost of new rail corridor rises again'), { ...source('Demo Samachar', 3.2, 'Delhi–Mumbai rail link: first section to open next year, ministry says'), translatedFrom: 'Hindi' }, source('Demo Wire', 3, 'First section of rail link due next year')],
            { image: art('#ea580c', '#16a34a', '🚆'), imageCredit: 'Demo India Daily' }),
        story('demobank1', 'Central bank holds interest rates steady', 'The bank kept its main rate unchanged and signalled a cautious approach for the coming months.', 'Business', 20,
            [source('Demo Wire', 20, 'Central bank holds rates'), source('Demo Business', 19.5, 'Rates unchanged as bank stays cautious on inflation'), source('Demo Herald', 19, 'Borrowers left waiting as bank refuses to cut rates')])
    ];
    const big = [
        story('demobig1', 'Global chip shortage eases but prices stay high', 'Manufacturers report better supply while buyers still face higher prices than last year.', 'Business', 30,
            [['Demo Wire', 'Chip supply improves, prices stay high'], ['Demo Daily', 'Chip makers ramp up output'], ['Demo Post', 'Shoppers still paying more for gadgets'], ['Demo Times', 'Chip glut fears as factories expand'], ['Demo Tech', 'Graphics cards back in stock'], ['Demo Business', 'Chip prices slow to fall']].map(([name, title], index) => source(name, 30 + index * 24, title)),
            { image: art('#0f766e', '#134e4a', '💾'), imageCredit: 'Demo Wire', firstSeen: at(9 * 24), related: 3 }),
        story('demobig2', 'Regional leaders sign climate agreement', 'Leaders from twelve countries signed a joint pact on emissions targets.', 'International', 3,
            climate.map((item, index) => ({ ...item, published: at(3 + index * 20) })),
            { image: art('#0e7490', '#2563eb', '🌍'), imageCredit: 'Demo Wire', firstSeen: at(5 * 24), lastSeen: at(2) }),
        story('demobig3', 'Election commission publishes final turnout', 'The commission published the final turnout figures after a recount in two districts.', 'India', 40,
            [source('Demo Daily', 40, 'Final turnout figures published'), source('Demo Post', 60, 'Recount ends in two districts'), source('Demo Herald', 100, 'Opposition questions recount process')],
            { firstSeen: at(7 * 24), lastSeen: at(10) })
    ];
    return { generatedAt: new Date(now).toISOString(), notice: '', latest, big };
}

function demoAnalysis(story) {
    const [first, second, third] = story.sources.map(source => source.name);
    const many = story.sources.length >= 2;
    return {
        analysis: {
            common: many
                ? ['The outlets report the same core event and the same basic timeline.']
                : [`According to ${first || 'the outlet'}, the announcement was made at a press event.`],
            differences: many
                ? [{ point: `${first} leads with the event itself, while ${second} focuses on reactions to it.`, outlets: [first, second] },
                    ...(third ? [{ point: `${third} stresses possible costs, which the others mention only briefly or not at all.`, outlets: [third] }] : [])]
                : [],
            unknown: ['Figures and longer-term effects are not established in these reports.'],
            note: many ? '' : 'Only one outlet has reported this so far, so there is nothing to compare yet.',
            limits: 'Demo text: this sample comparison was written by hand for testing and is not AI output.'
        },
        ai: { providerLabel: 'the demo' }
    };
}
