import { initPage, setStatus, copyText } from './common.js';

initPage();

const TIMEOUT_MS = 1500;
const MATCH_LIMIT = 5000;
const PAGE_SIZE = 100;
const FLAG_ORDER = 'dgimsuy';

const LIBRARY = {
    email: {
        pattern: String.raw`\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b`,
        flags: 'g',
        replacement: '',
        text: 'Write to hello@example.com or sales.team+uk@mail.example.co.uk.\nNot addresses: user@, @home, plain text.',
    },
    url: {
        pattern: String.raw`https?:\/\/(?:[\w-]+\.)+[a-z]{2,}(?::\d{2,5})?(?:[/?#](?:[^\s<>"']*[^\s<>"'.,;:!?)])?)?`,
        flags: 'gi',
        replacement: '',
        text: 'Visit https://example.com/docs?id=7, then https://sub.example.co.uk:8443/a/b#top.\nNo scheme here: example.com',
    },
    date: {
        pattern: String.raw`(?<year>\d{4})-(?<month>0[1-9]|1[0-2])-(?<day>0[1-9]|[12]\d|3[01])`,
        flags: 'g',
        replacement: '$<day>/$<month>/$<year>',
        text: 'Released 2024-03-15 and patched on 2024-04-02.\nNot valid dates: 2024-13-40, 24-3-5.',
    },
    ipv4: {
        pattern: String.raw`\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b`,
        flags: 'g',
        replacement: '',
        text: 'Servers: 192.168.1.10, 10.0.0.255 and 8.8.8.8.\nNot addresses: 256.1.1.1, 1.2.3.',
    },
    hex: {
        pattern: String.raw`#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b`,
        flags: 'gi',
        replacement: '',
        text: 'Brand colours: #2563eb, #0ea, #FF00FF80 and #ABCDEF.\nNot colours: #12, #ggg.',
    },
    phone: {
        pattern: String.raw`(?<!\w)(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)|\d{2,4})[ .-]?\d{3,4}[ .-]?\d{3,4}\b`,
        flags: 'g',
        replacement: '',
        text: 'Call +1 (555) 123-4567 or 555-987-6543.\nUK office: +44 20 7946 0958.\nNot phones: 12345, 2024-03-15.',
    },
};

const el = Object.fromEntries(
    ['pattern', 'flagsShown', 'flagBar', 'libBar', 'text', 'backdrop', 'status', 'copyRegex', 'clear', 'matches', 'more', 'replacement', 'replaced', 'copyResult']
        .map((id) => [id, document.getElementById(id)]),
);

let flags = new Set(['g']);
let worker = null;
let busy = false;
let jobId = 0;
let timer = 0;
let debounce = 0;
let current = null;
let pendingText = '';
let marks = [];
let shown = 0;
let sampleText = '';

const flagString = () => [...FLAG_ORDER].filter((f) => flags.has(f)).join('');
const clip = (s) => (s.length > 200 ? `${s.slice(0, 200)}…` : s);
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 'es'}`;

function syncFlags() {
    el.flagBar.querySelectorAll('[data-flag]').forEach((chip) => {
        chip.setAttribute('aria-pressed', String(flags.has(chip.dataset.flag)));
    });
    el.flagsShown.textContent = flagString();
}

function syncBackdrop() {
    el.backdrop.style.width = `${el.text.clientWidth}px`;
    el.backdrop.style.transform = `translateY(${-el.text.scrollTop}px)`;
}

function terminateWorker() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    busy = false;
}

function spawnWorker() {
    const created = new Worker(new URL('./regex-worker.js', import.meta.url), { type: 'module' });
    created.onmessage = ({ data }) => {
        if (data.id === jobId) finish(data);
    };
    created.onerror = () => {
        terminateWorker();
        clearResults();
        setStatus(el.status, 'The matching worker could not start in this browser.', 'error');
    };
    return created;
}

function clearResults() {
    current = null;
    marks = [];
    shown = 0;
    el.backdrop.replaceChildren(el.text.value, '\u200b');
    el.matches.replaceChildren();
    el.more.hidden = true;
    el.replaced.textContent = '';
    el.copyResult.disabled = true;
}

function emptyList(message) {
    const li = document.createElement('li');
    li.className = 'rx-empty';
    li.textContent = message;
    el.matches.replaceChildren(li);
}

function showIdle(message) {
    clearResults();
    emptyList('Matches will appear here.');
    setStatus(el.status, message);
}

function showError(message) {
    clearResults();
    emptyList('Fix the pattern to see matches.');
    el.pattern.setAttribute('aria-invalid', 'true');
    setStatus(el.status, message, 'error');
}

function run() {
    clearTimeout(debounce);
    const pattern = el.pattern.value;
    const text = el.text.value;
    const flagText = flagString();
    el.pattern.removeAttribute('aria-invalid');
    el.copyRegex.disabled = true;
    if (busy) terminateWorker();
    if (!pattern) {
        showIdle('Type a pattern to start matching.');
        return;
    }
    try {
        el.copyRegex.dataset.literal = new RegExp(pattern, flagText).toString();
    } catch (error) {
        showError(error.message);
        return;
    }
    el.copyRegex.disabled = false;
    if (typeof Worker === 'undefined') {
        showError('This browser does not support web workers, which the tester needs to stop runaway patterns.');
        return;
    }
    worker ??= spawnWorker();
    busy = true;
    jobId += 1;
    pendingText = text;
    worker.postMessage({ id: jobId, pattern, flags: flagText, text, replacement: el.replacement.value, limit: MATCH_LIMIT });
    timer = setTimeout(onTimeout, TIMEOUT_MS);
}

function schedule() {
    clearTimeout(debounce);
    debounce = setTimeout(run, 80);
}

function onTimeout() {
    terminateWorker();
    clearResults();
    emptyList('No results: the pattern was stopped.');
    setStatus(
        el.status,
        'Stopped after 1.5 seconds. This pattern is probably backtracking catastrophically, for example nested quantifiers such as (a+)+. Make the quantifiers more specific or anchor the pattern, then try again.',
        'error',
    );
}

function finish(data) {
    clearTimeout(timer);
    busy = false;
    if (data.error) {
        showError(data.error);
        return;
    }
    current = { text: pendingText, ...data };
    highlight();
    el.matches.replaceChildren();
    shown = 0;
    appendMatches();
    el.replaced.textContent = data.replaced;
    el.copyResult.disabled = false;
    syncBackdrop();
    const { matches, truncated } = data;
    if (!matches.length) {
        emptyList('No matches.');
        setStatus(el.status, 'No matches.');
    } else if (truncated) {
        setStatus(el.status, `Showing the first ${plural(matches.length, 'match')}; narrow the pattern to see the rest.`, 'ok');
    } else {
        setStatus(el.status, `${plural(matches.length, 'match')} found.`, 'ok');
    }
}

function highlight() {
    const { text, matches } = current;
    const fragment = document.createDocumentFragment();
    marks = [];
    let position = 0;
    matches.forEach((match, i) => {
        fragment.append(text.slice(position, match.index));
        const node = document.createElement(match.length ? 'mark' : 'span');
        if (match.length) {
            node.className = `rx-m${i % 2}`;
            node.textContent = text.slice(match.index, match.index + match.length);
        } else {
            node.className = 'rx-zero';
        }
        fragment.append(node);
        marks.push(node);
        position = match.index + match.length;
    });
    fragment.append(text.slice(position), '\u200b');
    el.backdrop.replaceChildren(fragment);
}

function matchItem(match, i) {
    const { text, names } = current;
    const item = document.createElement('li');
    item.className = 'rx-match';

    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 't-btn small';
    jump.textContent = `Match ${i + 1} · index ${match.index}–${match.index + match.length}`;
    jump.title = 'Select this match in the test text';
    jump.addEventListener('click', () => selectMatch(i));

    const value = document.createElement('code');
    value.className = 'rx-val';
    if (match.length) {
        value.textContent = clip(text.slice(match.index, match.index + match.length));
    } else {
        value.textContent = '(empty match)';
        value.classList.add('rx-dim');
    }
    item.append(jump, value);

    if (match.groups.length) {
        const list = document.createElement('dl');
        list.className = 'rx-groups';
        match.groups.forEach((group, g) => {
            const term = document.createElement('dt');
            term.textContent = names[g] ? `${names[g]} (${g + 1})` : String(g + 1);
            const detail = document.createElement('dd');
            if (group === undefined) {
                detail.textContent = 'undefined';
                detail.className = 'rx-dim';
            } else {
                detail.textContent = group === '' ? '(empty)' : clip(group);
                if (group === '') detail.className = 'rx-dim';
                const span = match.spans?.[g];
                if (span) detail.append(` [${span[0]}–${span[1]}]`);
            }
            list.append(term, detail);
        });
        item.append(list);
    }
    return item;
}

function appendMatches() {
    const { matches } = current;
    const end = Math.min(matches.length, shown + PAGE_SIZE);
    const items = [];
    for (let i = shown; i < end; i++) items.push(matchItem(matches[i], i));
    el.matches.append(...items);
    shown = end;
    el.more.hidden = shown >= matches.length;
    el.more.textContent = `Show more matches (${(matches.length - shown).toLocaleString()} left)`;
}

function selectMatch(i) {
    const { index, length } = current.matches[i];
    el.text.focus();
    el.text.setSelectionRange(index, index + length);
    el.text.scrollTop = Math.max(0, marks[i].offsetTop - el.text.clientHeight / 2);
    syncBackdrop();
}

function useExample(key) {
    const example = LIBRARY[key];
    el.pattern.value = example.pattern;
    el.replacement.value = example.replacement;
    flags = new Set(example.flags);
    if (!el.text.value.trim() || el.text.value === sampleText) {
        el.text.value = example.text;
        sampleText = example.text;
    }
    syncFlags();
    run();
}

el.flagBar.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-flag]');
    if (!chip) return;
    const flag = chip.dataset.flag;
    if (!flags.delete(flag)) flags.add(flag);
    syncFlags();
    run();
});

el.libBar.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-lib]');
    if (chip) useExample(chip.dataset.lib);
});

el.text.addEventListener('input', () => {
    syncBackdrop();
    schedule();
});
el.text.addEventListener('scroll', syncBackdrop);
new ResizeObserver(syncBackdrop).observe(el.text);
el.pattern.addEventListener('input', schedule);
el.replacement.addEventListener('input', schedule);
el.more.addEventListener('click', appendMatches);
el.copyRegex.addEventListener('click', () => copyText(el.copyRegex.dataset.literal, el.copyRegex));
el.copyResult.addEventListener('click', () => copyText(el.replaced.textContent, el.copyResult));
el.clear.addEventListener('click', () => {
    el.pattern.value = '';
    el.text.value = '';
    el.replacement.value = '';
    sampleText = '';
    flags = new Set(['g']);
    syncFlags();
    run();
    el.pattern.focus();
});

syncFlags();
syncBackdrop();
run();
