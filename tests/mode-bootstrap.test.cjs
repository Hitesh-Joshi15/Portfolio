const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '..', 'portfolio-mode.js'), 'utf8');

function bootstrap(savedTheme, blocked = false) {
    const stored = new Map([['theme', savedTheme]]);
    const events = [];
    const classes = new Set();
    const listeners = new Map();
    const motionPreference = { matches: false, addEventListener: (name, callback) => listeners.set(`motion:${name}`, callback) };
    const document = {
        documentElement: { dataset: {}, style: {} },
        body: null,
        readyState: 'complete',
        hidden: false,
        querySelectorAll: () => [],
        addEventListener: (name, callback) => listeners.set(name, callback)
    };
    const window = { dispatchEvent: event => events.push(event) };
    window.matchMedia = () => motionPreference;
    const localStorage = {
        getItem(key) {
            if (blocked) throw new Error('Storage is unavailable');
            return stored.get(key);
        },
        setItem(key, value) {
            if (blocked) throw new Error('Storage is unavailable');
            stored.set(key, value);
        }
    };

    runInNewContext(source, {
        document,
        window,
        localStorage,
        console,
        CustomEvent: class {
            constructor(type, options) {
                this.type = type;
                this.detail = options.detail;
            }
        }
    });

    function mountBody() {
        document.body = {
            classList: {
                toggle(name, enabled) {
                    if (enabled) classes.add(name);
                    else classes.delete(name);
                }
            }
        };
        window.portfolioMode.attachBody();
    }

    return { mode: window.portfolioMode, document, stored, events, classes, mountBody, listeners, motionPreference };
}

test('first visit resolves light before the body exists', () => {
    const page = bootstrap(null);
    assert.equal(page.document.documentElement.dataset.portfolioMode, 'light');
    assert.equal(page.document.documentElement.style.colorScheme, 'only light');
    page.mountBody();
    assert.ok(page.classes.has('light-theme'));
});

test('saved dark survives initialization and body attachment', () => {
    const page = bootstrap('dark');
    assert.equal(page.mode.mode, 'dark');
    assert.equal(page.document.documentElement.style.colorScheme, 'dark');
    page.mountBody();
    assert.equal(page.classes.has('light-theme'), false);
    assert.equal(page.stored.get('theme'), 'dark');
});

test('invalid and unavailable storage fall back to light without preventing toggles', () => {
    for (const page of [bootstrap('invalid'), bootstrap('dark', true)]) {
        page.mountBody();
        assert.equal(page.mode.mode, 'light');
        page.mode.toggle();
        assert.equal(page.mode.mode, 'dark');
        assert.equal(page.document.documentElement.style.colorScheme, 'dark');
        assert.equal(page.classes.has('light-theme'), false);
        page.mode.toggle();
        assert.ok(page.classes.has('light-theme'));
        assert.equal(page.document.documentElement.style.colorScheme, 'only light');
    }
});

test('mode changes persist once and publish the previous and current mode', () => {
    const page = bootstrap('light');
    page.mountBody();
    page.mode.setMode('dark');
    page.mode.setMode('dark');
    page.mode.setMode('invalid');
    assert.equal(page.stored.get('theme'), 'dark');
    assert.equal(page.events.length, 2);
    assert.equal(page.events[0].type, 'portfolio:beforemodechange');
    assert.equal(page.events[0].detail.previousMode, 'light');
    assert.equal(page.events[0].detail.mode, 'dark');
    assert.equal(page.events[1].type, 'portfolio:modechange');
});

test('effects are lazy, pause in light, and reuse one instance across switches', () => {
    const page = bootstrap('light');
    const calls = { create: 0, resume: 0, pause: 0 };
    const create = () => {
        calls.create++;
        return { resume: () => calls.resume++, pause: () => calls.pause++ };
    };
    page.mode.registerEffect('background', create);
    page.mode.registerEffect('background', create);
    assert.equal(calls.create, 0);
    for (let round = 0; round < 10; round++) {
        page.mode.setMode('dark');
        page.mode.setMode('light');
    }
    assert.deepEqual(calls, { create: 1, resume: 10, pause: 10 });
    assert.equal(page.mode.effects[0].active, false);
});

test('motion preference and page visibility pause optional effects', () => {
    const page = bootstrap('dark');
    let active = false;
    page.mode.registerEffect('background', () => ({ resume: () => { active = true; }, pause: () => { active = false; } }));
    assert.equal(active, true);
    page.motionPreference.matches = true;
    page.listeners.get('motion:change')();
    assert.equal(active, false);
    page.motionPreference.matches = false;
    page.document.hidden = true;
    page.listeners.get('visibilitychange')();
    assert.equal(active, false);
    page.document.hidden = false;
    page.listeners.get('visibilitychange')();
    assert.equal(active, true);
});