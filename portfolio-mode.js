(function () {
    'use strict';

    if (window.portfolioMode) return;

    let mode = 'light';
    try {
        if (localStorage.getItem('theme') === 'dark') mode = 'dark';
    } catch {}

    const effects = new Map();
    const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const pointerPreference = window.matchMedia?.('(hover: hover) and (pointer: fine)');
    const contrastPreference = window.matchMedia?.('(forced-colors: active)');
    const scriptLoads = new Map();
    const groupLoads = new Map();
    const loadedGroups = new Set();
    const groupDependencies = { dark: ['three'], character: ['three'] };

    function loadScript(descriptor) {
        const source = descriptor.dataset.src;
        if (scriptLoads.has(source)) return scriptLoads.get(source);
        const pending = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = source;
            script.async = false;
            if (descriptor.dataset.scriptType) script.type = descriptor.dataset.scriptType;
            if (descriptor.dataset.integrity) {
                script.integrity = descriptor.dataset.integrity;
                script.crossOrigin = 'anonymous';
            }
            script.onload = resolve;
            script.onerror = () => {
                script.remove();
                scriptLoads.delete(source);
                reject(new Error(`Could not load ${source}`));
            };
            document.head.append(script);
        });
        scriptLoads.set(source, pending);
        return pending;
    }

    function loadGroup(name) {
        if (groupLoads.has(name)) return groupLoads.get(name);
        const descriptors = Array.from(document.querySelectorAll('script[data-portfolio-group]'))
            .filter(script => script.dataset.portfolioGroup === name);
        const dependencies = Promise.all((groupDependencies[name] || []).map(dependency => loadGroup(dependency)));
        const pending = descriptors.reduce((previous, descriptor) => previous.then(() => loadScript(descriptor)), dependencies)
            .then(() => { loadedGroups.add(name); refreshEffects(); })
            .catch(error => { groupLoads.delete(name); throw error; });
        groupLoads.set(name, pending);
        return pending;
    }

    function reportOptionalError(error) {
        console.warn('Optional portfolio feature unavailable:', error);
    }

    function loadDarkFeatures() {
        if (mode !== 'dark') return;
        loadGroup('dark').catch(reportOptionalError);
    }

    function effectsEnabled() {
        return mode === 'dark' && !document.hidden && !motionPreference?.matches;
    }

    function cursorEnabled() {
        return !document.hidden && !motionPreference?.matches && !contrastPreference?.matches && !!pointerPreference?.matches;
    }

    function refreshEffects() {
        if (document.readyState === 'loading') return;
        for (const effect of effects.values()) {
            const enabled = effect.modes.includes(mode) && !document.hidden && (!effect.motion || !motionPreference?.matches) && (!effect.pointer || cursorEnabled());
            if (enabled && effect.requires && !loadedGroups.has(effect.requires)) {
                loadGroup(effect.requires).catch(reportOptionalError);
                continue;
            }
            try {
                if (enabled && !effect.instance && !effect.failed) effect.instance = effect.create() || {};
                if (!effect.instance || effect.active === enabled) continue;
                if (enabled) effect.instance.resume?.();
                else effect.instance.pause?.();
                effect.active = enabled;
            } catch (error) {
                effect.failed = true;
                effect.active = false;
                reportOptionalError(error);
            }
        }
    }

    function registerEffect(name, create, options = {}) {
        if (effects.has(name)) return;
        effects.set(name, { create, motion: options.motion !== false, modes: options.modes || ['dark'], pointer: !!options.pointer, requires: options.requires, instance: null, active: false, failed: false });
        refreshEffects();
    }

    function attachBody() {
        document.documentElement.dataset.portfolioMode = mode;
        document.documentElement.style.colorScheme = mode === 'light' ? 'only light' : 'dark';
        if (document.body) {
            document.body.classList.toggle('light-theme', mode === 'light');
        }
    }

    function setMode(nextMode) {
        if (nextMode !== 'light' && nextMode !== 'dark') return;
        if (nextMode === mode) return;

        const previousMode = mode;
        window.dispatchEvent(new CustomEvent('portfolio:beforemodechange', {
            detail: { mode: nextMode, previousMode }
        }));
        mode = nextMode;
        try {
            localStorage.setItem('theme', mode);
        } catch {}
        attachBody();
        window.dispatchEvent(new CustomEvent('portfolio:modechange', {
            detail: { mode, previousMode }
        }));
        window.soundSystem?.play?.('mode');
        refreshEffects();
        if (document.readyState !== 'loading') loadDarkFeatures();
    }

    window.portfolioMode = Object.freeze({
        get mode() { return mode; },
        get effectsEnabled() { return effectsEnabled(); },
        get cursorEnabled() { return cursorEnabled(); },
        get effects() {
            return Array.from(effects, ([name, effect]) => ({ name, initialized: !!effect.instance, active: effect.active, failed: effect.failed }));
        },
        attachBody,
        setMode,
        registerEffect,
        loadGroup,
        toggle() { setMode(mode === 'light' ? 'dark' : 'light'); }
    });

    attachBody();
    document.addEventListener('DOMContentLoaded', refreshEffects, { once: true });
    document.addEventListener('DOMContentLoaded', loadDarkFeatures, { once: true });
    document.addEventListener('visibilitychange', refreshEffects);
    motionPreference?.addEventListener('change', refreshEffects);
    pointerPreference?.addEventListener('change', refreshEffects);
    contrastPreference?.addEventListener('change', refreshEffects);
})();