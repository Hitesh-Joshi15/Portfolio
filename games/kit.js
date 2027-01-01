/*
 * GameKit — shared runtime for the lazily loaded hub games in /games.
 * Classic script: sets window.GameKit and window.GameRegistry. A "game" is a hub
 * game instance ({ hub, scoreManager, start(), cleanup() }); every cleanup()
 * must call GameKit.dispose(this).
 *
 * GameKit.register(id, GameClass)              GameRegistry[id] = GameClass (hub does `new GameClass(hub)`)
 * GameKit.style(id, cssText)                   inject <style data-game-style="id"> once
 * GameKit.loadScript(url, integrity?) -> Promise   deduped by absolute URL
 * GameKit.loadMatter() -> Promise<Matter>      matter-js 0.20.0, cdnjs then jsDelivr
 * GameKit.startScreen(game, { title, icon, description, howTo, optionsHTML }) -> Promise<HTMLElement|null>
 *     Standard start screen (header, best/world scores, options, #gkStart). null if the player left.
 *     icon: 'bug' or 'fas fa-bug'. howTo: HTML string or array of HTML strings.
 * GameKit.stage(game, { title, icon, hudHTML, width, height, hint }) -> { root, canvas, ctx, hud, body, hintEl }
 *     Play layout; canvas is width x height logical units, DPR <= 2, fitted to the viewport.
 *     Omit width/height for a DOM-only stage (canvas/ctx null, render into `body`).
 *     Set `stageHandle.onResize = fn` to repaint after a re-fit (the canvas is cleared).
 * GameKit.loop(game, update(dt, t), render(t)) -> { stop() }   rAF, dt (s) clamped to 1/30, paused while hidden
 * GameKit.input(game, el, { onKey(e, isDown), onPointer(type, x, y, e), onSwipe(dir) })
 *     type: 'down' | 'move' | 'up'; x/y in canvas logical units when el is a stage canvas.
 *     dir: 'up' | 'down' | 'left' | 'right' (>= 24 px; may fire repeatedly during one drag).
 * GameKit.track(game, disposerFn) -> disposerFn;  GameKit.dispose(game) runs them all (LIFO)
 * GameKit.after(game, ms, fn) -> id             tracked setTimeout
 * GameKit.finish(game, { score, won, submit = true, variant = null, title, stats: [{ icon, label, value }],
 *                        rating, scoreLabel = 'Score' })
 *     Disposes the run, saves/submits the score (finite integer >= 0, clamped to game.maxScore if set),
 *     renders the standard game-over screen and plays soundSystem 'gameWin' / 'gameOver'.
 * GameKit.sfx(name, { pitch = 1, pan = 0 })   classic in-game effect (see SFX below); never the end-of-run sound,
 *     which stays with finish() / hub.endSound(). Unknown names, sound off or audio not yet allowed are silent.
 * Helpers: GameKit.escape(str), GameKit.reducedMotion(), GameKit.isLight(), GameKit.palette(),
 *          GameKit.store.get(key, fallback) / .set(key, value),
 *          GameKit.choice(name, label, [{ value, label }], selected) -> segmented-button HTML,
 *          GameKit.choiceValue(root, name) -> selected value (chips toggle automatically on start screens).
 */
(function () {
    'use strict';

    const registry = window.GameRegistry = window.GameRegistry || {};
    if (window.GameKit) return;

    const MATTER_URLS = [
        'https://cdnjs.cloudflare.com/ajax/libs/matter-js/0.20.0/matter.min.js',
        'https://cdn.jsdelivr.net/npm/matter-js@0.20.0/build/matter.min.js'
    ];
    const MATTER_INTEGRITY = 'sha384-ZRKYEXtLBVeqs9z1WxyeKutCqnkqolS/r1EUWuoUpG4ZKbnRAIXnHhHdnNuiB6CL';
    const SWIPE_MIN = 24;
    const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Spacebar']);
    const POINTER_TYPES = { pointerdown: 'down', pointermove: 'move', pointerup: 'up', pointercancel: 'up' };
    const scripts = new Map();
    const disposers = new WeakMap();
    const stages = new WeakMap();
    const canvasSizes = new WeakMap();
    const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    let matterPromise = null;

    const DARK = Object.freeze({
        bg: '#0b0f1c', panel: '#121a2e', grid: 'rgba(255,255,255,0.06)', line: 'rgba(0,240,255,0.25)',
        text: '#eaf6ff', muted: '#8d96bd', primary: '#00f0ff', secondary: '#8a4dff', accent: '#ff3df2',
        good: '#3dff9a', warn: '#ffc53d', danger: '#ff4d6d'
    });
    const LIGHT = Object.freeze({
        bg: '#f3f6fb', panel: '#ffffff', grid: 'rgba(10,20,60,0.07)', line: 'rgba(0,120,220,0.3)',
        text: '#1a1a2e', muted: '#5a607d', primary: '#0088e6', secondary: '#6600cc', accent: '#c000c0',
        good: '#0a9d58', warn: '#b97c00', danger: '#d42f4c'
    });

    function escape(value) {
        return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    }

    function iconClass(icon) {
        if (!icon) return 'fas fa-gamepad';
        return /\bfa-/.test(icon) ? icon : `fas fa-${icon}`;
    }

    function reducedMotion() {
        return !!(motionQuery && motionQuery.matches);
    }

    function isLight() {
        return document.body.classList.contains('light-theme');
    }

    function palette() {
        return isLight() ? LIGHT : DARK;
    }

    const store = {
        get(key, fallback = null) {
            try {
                const raw = localStorage.getItem(key);
                return raw === null ? fallback : JSON.parse(raw);
            } catch (e) {
                return fallback;
            }
        },
        set(key, value) {
            try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full or blocked */ }
        }
    };

    function register(id, GameClass) {
        registry[id] = GameClass;
        return GameClass;
    }

    function idOf(game) {
        for (const id in registry) {
            if (game instanceof registry[id]) return id;
        }
        return 'game';
    }

    function style(id, cssText) {
        if (document.querySelector(`style[data-game-style="${id}"]`)) return;
        const el = document.createElement('style');
        el.dataset.gameStyle = id;
        el.textContent = cssText;
        document.head.appendChild(el);
    }

    function loadScript(url, integrity) {
        const src = new URL(url, document.baseURI).href;
        if (scripts.has(src)) return scripts.get(src);
        const pending = new Promise((resolve, reject) => {
            const el = document.createElement('script');
            el.src = src;
            el.async = true;
            if (integrity) {
                el.integrity = integrity;
                el.crossOrigin = 'anonymous';
            }
            el.onload = () => resolve();
            el.onerror = () => {
                el.remove();
                scripts.delete(src);
                reject(new Error(`Could not load ${src}`));
            };
            document.head.appendChild(el);
        });
        scripts.set(src, pending);
        return pending;
    }

    function loadMatter() {
        if (window.Matter) return Promise.resolve(window.Matter);
        if (!matterPromise) {
            matterPromise = loadScript(MATTER_URLS[0], MATTER_INTEGRITY)
                .catch(() => loadScript(MATTER_URLS[1], MATTER_INTEGRITY))
                .then(() => {
                    if (!window.Matter) throw new Error('matter-js did not initialise');
                    return window.Matter;
                })
                .catch(error => {
                    matterPromise = null;
                    throw error;
                });
        }
        return matterPromise;
    }

    function track(game, fn) {
        let list = disposers.get(game);
        if (!list) disposers.set(game, list = []);
        list.push(fn);
        return fn;
    }

    function dispose(game) {
        stages.delete(game);
        const list = disposers.get(game);
        if (!list) return;
        disposers.delete(game);
        for (let i = list.length - 1; i >= 0; i--) {
            try { list[i](); } catch (error) { console.warn('GameKit dispose:', error); }
        }
    }

    function after(game, ms, fn) {
        const id = setTimeout(fn, ms);
        track(game, () => clearTimeout(id));
        return id;
    }

    function isCurrent(game) {
        return !!game.hub && game.hub.currentGame === game;
    }

    function headerHTML(title, icon, withName, playerName) {
        return `
            <div class="game-header">
                <button type="button" class="btn-back" data-gk="back" aria-label="Back to games" title="Back to games">
                    <i class="fas fa-arrow-left"></i>
                </button>
                <h3><i class="${escape(iconClass(icon))}"></i> ${escape(title)}</h3>
                <div class="header-actions">
                    ${withName ? `
                    <button type="button" class="btn-player-name" data-gk="name" title="Set your name">
                        <i class="fas fa-user-edit"></i>
                        <span data-gk="name-label">${escape(playerName || 'Set Name')}</span>
                    </button>` : ''}
                    <button type="button" class="game-close" data-gk="close" aria-label="Close games" title="Close">
                        <i class="fas fa-times"></i>
                    </button>
                </div>
            </div>`;
    }

    function wireHeader(game, root) {
        root.querySelector('[data-gk="back"]')?.addEventListener('click', () => game.hub.backToMenu());
        root.querySelector('[data-gk="close"]')?.addEventListener('click', () => game.hub.hide());
        const nameBtn = root.querySelector('[data-gk="name"]');
        if (nameBtn) {
            nameBtn.addEventListener('click', () => {
                const name = game.scoreManager.promptForName();
                root.querySelector('[data-gk="name-label"]').textContent = name || 'Set Name';
            });
        }
    }

    function choice(name, label, options, selected) {
        const buttons = options.map(opt => `
            <button type="button" class="gk-chip" data-value="${escape(opt.value)}" aria-pressed="${String(opt.value) === String(selected)}"
                ${opt.disabled ? 'disabled' : ''}${opt.title ? ` title="${escape(opt.title)}"` : ''}>${opt.label}</button>`).join('');
        return `
            <div class="gk-choice" data-choice="${escape(name)}" role="group" aria-label="${escape(label)}">
                <span class="gk-choice-label">${escape(label)}</span>
                <div class="gk-seg">${buttons}</div>
            </div>`;
    }

    function choiceValue(root, name) {
        const pressed = root.querySelector(`[data-choice="${name}"] .gk-chip[aria-pressed="true"]`);
        return pressed ? pressed.dataset.value : null;
    }

    async function startScreen(game, opts = {}) {
        dispose(game);
        window.currentScoreManager = game.scoreManager;
        const scoresHTML = game.scoreManager ? await game.scoreManager.getStartScreenHTML() : '';
        if (!isCurrent(game)) return null;

        const howTo = Array.isArray(opts.howTo)
            ? `<ul class="gk-howto">${opts.howTo.map(item => `<li>${item}</li>`).join('')}</ul>`
            : (opts.howTo ? `<div class="gk-howto">${opts.howTo}</div>` : '');
        const container = game.hub.container;
        container.innerHTML = `
            <div class="gk-game gk-${escape(idOf(game))} glass-effect">
                ${headerHTML(opts.title, opts.icon, !!game.scoreManager, game.scoreManager?.getPlayerName())}
                <div class="game-content">
                    <div class="game-start-screen">
                        <div class="game-icon-large"><i class="${escape(iconClass(opts.icon))}"></i></div>
                        <h4>${escape(opts.title)}</h4>
                        ${opts.description ? `<p class="game-description">${opts.description}</p>` : ''}
                        ${howTo}
                        ${scoresHTML}
                        ${opts.optionsHTML ? `<div class="gk-options">${opts.optionsHTML}</div>` : ''}
                        <button type="button" class="btn-game-start" id="gkStart">
                            <i class="fas fa-play"></i>
                            <span>Start Game</span>
                        </button>
                    </div>
                </div>
            </div>`;
        const root = container.firstElementChild;
        wireHeader(game, root);
        root.addEventListener('click', event => {
            const chip = event.target.closest('.gk-chip');
            const group = chip && chip.closest('[data-choice]');
            if (!group || chip.disabled) return;
            group.querySelectorAll('.gk-chip').forEach(btn => btn.setAttribute('aria-pressed', String(btn === chip)));
        });
        root.querySelector('#gkStart').focus({ preventScroll: true });
        return root;
    }

    function stage(game, opts = {}) {
        const previous = stages.get(game);
        if (previous) previous();

        const hasCanvas = opts.width > 0 && opts.height > 0;
        const container = game.hub.container;
        container.innerHTML = `
            <div class="gk-game gk-${escape(idOf(game))} gk-playing glass-effect">
                ${headerHTML(opts.title, opts.icon, false)}
                <div class="gk-hud" aria-live="polite">${opts.hudHTML || ''}</div>
                <div class="gk-stage">
                    ${hasCanvas ? `<canvas class="gk-canvas" tabindex="0" role="img" aria-label="${escape(opts.title)} board"></canvas>` : ''}
                </div>
                <p class="gk-hint"${opts.hint ? '' : ' hidden'}>${opts.hint || ''}</p>
            </div>`;
        const root = container.firstElementChild;
        wireHeader(game, root);
        const body = root.querySelector('.gk-stage');
        const handle = {
            root,
            body,
            hud: root.querySelector('.gk-hud'),
            hintEl: root.querySelector('.gk-hint'),
            canvas: null,
            ctx: null,
            onResize: null
        };
        if (!hasCanvas) {
            stages.set(game, () => {});
            return handle;
        }

        const canvas = body.querySelector('canvas');
        const ctx = canvas.getContext('2d');
        const W = opts.width;
        const H = opts.height;
        canvasSizes.set(canvas, { w: W, h: H });
        handle.canvas = canvas;
        handle.ctx = ctx;
        let lastW = 0;
        let lastH = 0;

        const fit = () => {
            if (!canvas.isConnected) return;
            const availW = Math.max(160, body.clientWidth);
            const top = canvas.getBoundingClientRect().top - container.getBoundingClientRect().top;
            const reserved = Math.max(0, Math.min(top, 260)) + 90;
            const availH = Math.max(200, window.innerHeight - reserved);
            const scale = Math.min(availW / W, availH / H);
            const cssW = Math.floor(W * scale);
            const cssH = Math.floor(H * scale);
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const pxW = Math.max(1, Math.round(cssW * dpr));
            const pxH = Math.max(1, Math.round(cssH * dpr));
            if (pxW === lastW && pxH === lastH) return;
            lastW = pxW;
            lastH = pxH;
            canvas.style.width = `${cssW}px`;
            canvas.style.height = `${cssH}px`;
            canvas.width = pxW;
            canvas.height = pxH;
            ctx.setTransform(pxW / W, 0, 0, pxH / H, 0, 0);
            if (handle.onResize) handle.onResize();
        };
        let fitFrame = 0;
        const queueFit = () => {
            if (fitFrame) return;
            fitFrame = requestAnimationFrame(() => { fitFrame = 0; fit(); });
        };
        window.addEventListener('resize', queueFit);
        window.addEventListener('orientationchange', queueFit);
        const ro = window.ResizeObserver ? new ResizeObserver(queueFit) : null;
        if (ro) ro.observe(body);
        const stop = () => {
            window.removeEventListener('resize', queueFit);
            window.removeEventListener('orientationchange', queueFit);
            if (ro) ro.disconnect();
            cancelAnimationFrame(fitFrame);
        };
        stages.set(game, stop);
        track(game, stop);
        fit();
        return handle;
    }

    function loop(game, update, render) {
        let raf = 0;
        let last = 0;
        let running = true;
        const frame = now => {
            raf = 0;
            if (!running) return;
            const t = now / 1000;
            let dt = last ? t - last : 0;
            last = t;
            if (dt > 1 / 30) dt = 1 / 30;
            else if (dt < 0) dt = 0;
            if (update) update(dt, t);
            if (running && render) render(t);
            if (running && !document.hidden) raf = requestAnimationFrame(frame);
        };
        const onVisibility = () => {
            if (!running) return;
            if (document.hidden) {
                cancelAnimationFrame(raf);
                raf = 0;
            } else if (!raf) {
                last = 0;
                raf = requestAnimationFrame(frame);
            }
        };
        const handle = {
            stop() {
                running = false;
                cancelAnimationFrame(raf);
                raf = 0;
                document.removeEventListener('visibilitychange', onVisibility);
            }
        };
        document.addEventListener('visibilitychange', onVisibility);
        track(game, handle.stop);
        if (!document.hidden) raf = requestAnimationFrame(frame);
        return handle;
    }

    function input(game, el, handlers = {}) {
        const { onKey, onPointer, onSwipe } = handlers;
        const typing = target => target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
        const accepts = event => isCurrent(game)
            && game.hub.container.classList.contains('active')
            && !document.getElementById('leaderboardModal')
            && !event.ctrlKey && !event.metaKey && !event.altKey
            && !typing(event.target);

        if (onKey) {
            const keyHandler = isDown => event => {
                if (!accepts(event)) return;
                if (GAME_KEYS.has(event.key)) event.preventDefault();
                onKey(event, isDown);
            };
            const down = keyHandler(true);
            const up = keyHandler(false);
            document.addEventListener('keydown', down);
            document.addEventListener('keyup', up);
            track(game, () => {
                document.removeEventListener('keydown', down);
                document.removeEventListener('keyup', up);
            });
        }

        if (!el || (!onPointer && !onSwipe)) return;
        const size = canvasSizes.get(el);
        let swipeId = null;
        let sx = 0;
        let sy = 0;
        const emit = event => {
            if (!onPointer) return;
            const rect = el.getBoundingClientRect();
            let x = event.clientX - rect.left;
            let y = event.clientY - rect.top;
            if (size && rect.width && rect.height) {
                x *= size.w / rect.width;
                y *= size.h / rect.height;
            }
            onPointer(POINTER_TYPES[event.type], x, y, event);
        };
        const down = event => {
            if (!isCurrent(game) || (event.pointerType === 'mouse' && event.button !== 0)) return;
            if (el.setPointerCapture) {
                try { el.setPointerCapture(event.pointerId); } catch (e) { /* pointer already released */ }
            }
            if (event.isPrimary) {
                swipeId = event.pointerId;
                sx = event.clientX;
                sy = event.clientY;
            }
            emit(event);
        };
        const move = event => {
            if (!isCurrent(game)) return;
            if (onSwipe && event.pointerId === swipeId) {
                const dx = event.clientX - sx;
                const dy = event.clientY - sy;
                const ax = Math.abs(dx);
                const ay = Math.abs(dy);
                if (ax >= SWIPE_MIN || ay >= SWIPE_MIN) {
                    sx = event.clientX;
                    sy = event.clientY;
                    onSwipe(ax > ay ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
                }
            }
            emit(event);
        };
        const up = event => {
            if (event.pointerId === swipeId) swipeId = null;
            if (isCurrent(game)) emit(event);
        };
        const noMenu = event => event.preventDefault();
        el.style.touchAction = 'none';
        el.addEventListener('pointerdown', down);
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
        el.addEventListener('contextmenu', noMenu);
        track(game, () => {
            el.removeEventListener('pointerdown', down);
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            el.removeEventListener('contextmenu', noMenu);
        });
    }

    function statHTML(stat) {
        return `
            <div class="stat-item">
                <i class="${escape(iconClass(stat.icon || 'chart-bar'))}"></i>
                <div>
                    <div class="stat-label">${escape(stat.label)}</div>
                    <div class="stat-value">${escape(stat.value)}</div>
                </div>
            </div>`;
    }

    function finish(game, opts = {}) {
        dispose(game);
        const won = !!opts.won;
        let score = opts.score;
        const valid = typeof score === 'number' && Number.isInteger(score) && score >= 0;
        if (valid && Number.isFinite(game.maxScore)) score = Math.min(score, game.maxScore);
        let record = false;
        let submitted = false;
        if (opts.submit !== false && valid && game.scoreManager) {
            record = game.scoreManager.saveLocalHighScore(score);
            submitted = true;
            game.scoreManager.submitGlobalScore(score, opts.variant || null)
                .catch(error => console.warn('Score submission failed:', error));
        }
        if (!isCurrent(game)) return;
        try {
            window.soundSystem?.play(won ? 'gameWin' : 'gameOver');
        } catch (e) { /* sound is optional */ }

        window.currentScoreManager = game.scoreManager;
        const stats = (valid ? [{ icon: 'trophy', label: opts.scoreLabel || 'Score', value: score }] : []).concat(opts.stats || []);
        const container = game.hub.container;
        container.innerHTML = `
            <div class="game-over gk-over gk-${escape(idOf(game))} glass-effect">
                <h2><i class="fas fa-${won ? 'trophy' : 'flag-checkered'}"></i> ${escape(opts.title || (won ? 'Victory!' : 'Game Over'))}</h2>
                ${record ? '<div class="gk-record"><i class="fas fa-star"></i> New personal best!</div>' : ''}
                <div class="final-stats">${stats.map(statHTML).join('')}</div>
                ${opts.rating ? `<div class="rating">${escape(opts.rating)}</div>` : ''}
                <div class="game-actions">
                    ${game.scoreManager ? `
                    <button type="button" class="btn btn-secondary" data-gk="board">
                        <i class="fas fa-trophy"></i>
                        <span>View Leaderboard</span>
                    </button>` : ''}
                    <button type="button" class="btn btn-secondary" data-gk="back">
                        <i class="fas fa-th-large"></i>
                        <span>Back to games</span>
                    </button>
                    <button type="button" class="btn btn-primary play-again-btn" data-gk="again">
                        <span>Play again</span>
                        <i class="fas fa-redo"></i>
                    </button>
                </div>
            </div>`;
        const root = container.firstElementChild;
        root.querySelector('[data-gk="board"]')?.addEventListener('click', () => game.scoreManager.showLeaderboard(submitted));
        root.querySelector('[data-gk="back"]').addEventListener('click', () => game.hub.backToMenu());
        const again = root.querySelector('[data-gk="again"]');
        again.addEventListener('click', () => game.start());
        again.focus({ preventScroll: true });
    }

    style('gamekit', `
        .gk-game {
            background: var(--glass-bg);
            backdrop-filter: blur(20px);
            -webkit-backdrop-filter: blur(20px);
            border: 1px solid var(--glass-border);
            border-radius: 20px;
            padding: 1.25rem;
            width: calc(100% - 2rem);
            max-width: 860px;
            margin: 1rem auto;
            color: var(--text-primary);
            animation: slideIn 0.4s ease;
        }
        .gk-game .game-header { margin-bottom: 1rem; gap: 0.75rem; }
        .gk-game .game-header h3 { font-size: clamp(1.05rem, 3.6vw, 1.5rem); min-width: 0; text-align: center; }
        .gk-game .game-start-screen { padding: 1rem 0.5rem; }
        .gk-game .game-icon-large { font-size: 4rem; margin-bottom: 1rem; }
        .gk-howto { text-align: left; max-width: 480px; margin: 0 auto 1.5rem; padding-left: 1.2rem; color: var(--text-secondary); line-height: 1.55; }
        .gk-howto li + li { margin-top: 0.25rem; }
        .gk-howto kbd, .gk-hint kbd {
            font-family: var(--font-mono); font-size: 0.85em; padding: 0 0.35em; border-radius: 4px;
            border: 1px solid var(--glass-border); background: rgba(255, 255, 255, 0.06);
        }
        .gk-options { display: flex; flex-direction: column; align-items: center; gap: 0.9rem; margin: 1.5rem 0; }
        .gk-choice { display: flex; flex-direction: column; align-items: center; gap: 0.4rem; }
        .gk-choice-label { font-size: 0.8rem; text-transform: uppercase; letter-spacing: 1px; color: var(--text-secondary); }
        .gk-seg { display: inline-flex; flex-wrap: wrap; justify-content: center; gap: 0.4rem; }
        .gk-chip {
            padding: 0.45rem 1rem; border-radius: 999px; border: 1px solid var(--glass-border);
            background: rgba(255, 255, 255, 0.05); color: var(--text-primary); font: inherit; font-weight: 600;
            cursor: pointer; transition: background 0.2s ease, border-color 0.2s ease;
        }
        .gk-chip:hover:not(:disabled) { border-color: var(--primary-color); }
        .gk-chip[aria-pressed="true"] { background: var(--gradient-primary); border-color: transparent; color: #fff; }
        .gk-chip:disabled { opacity: 0.45; cursor: not-allowed; }
        .gk-chip:focus-visible, .gk-canvas:focus-visible, .gk-game button:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }
        .gk-hud { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.5rem; margin-bottom: 0.75rem; }
        .gk-stat {
            display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.35rem 0.85rem; border-radius: 999px;
            background: rgba(0, 240, 255, 0.08); border: 1px solid rgba(0, 240, 255, 0.25);
            font-family: var(--font-mono); font-size: 0.95rem; color: var(--text-primary); white-space: nowrap;
        }
        .gk-stat i { color: var(--primary-color); }
        .gk-stage { position: relative; display: flex; justify-content: center; align-items: center; width: 100%; }
        .gk-canvas {
            display: block; touch-action: none; user-select: none; -webkit-user-select: none;
            -webkit-tap-highlight-color: transparent; border-radius: 12px; border: 1px solid var(--glass-border); outline: none;
        }
        .gk-hint { text-align: center; color: var(--text-secondary); font-size: 0.9rem; margin: 0.75rem 0 0; }
        .gk-record {
            display: inline-flex; align-items: center; gap: 0.5rem; margin: 0 auto 1rem; padding: 0.35rem 1rem;
            border-radius: 999px; background: rgba(255, 197, 61, 0.15); border: 1px solid rgba(255, 197, 61, 0.5); color: #ffc53d; font-weight: 700;
        }
        .gk-over { text-align: center; }
        body.light-theme .gk-game { background: rgba(255, 255, 255, 0.9); }
        body.light-theme .gk-chip { background: #fff; border-color: rgba(0, 0, 0, 0.15); }
        body.light-theme .gk-chip[aria-pressed="true"] { background: var(--gradient-primary); color: #fff; border-color: transparent; }
        body.light-theme .gk-stat { background: rgba(0, 153, 255, 0.08); border-color: rgba(0, 153, 255, 0.3); }
        body.light-theme .gk-game .game-header h3 { color: #0077cc; }
        body.light-theme .gk-record { color: #8a5a00; background: rgba(255, 193, 7, 0.18); }
        body.light-theme .gk-howto kbd, body.light-theme .gk-hint kbd { background: #fff; border-color: rgba(0, 0, 0, 0.2); }
        @media (max-width: 520px) {
            .gk-game { width: 100%; margin: 0; padding: 0.75rem; border-radius: 14px; }
            .gk-game .game-header { margin-bottom: 0.6rem; padding-bottom: 0.6rem; }
            .gk-game .game-icon-large { font-size: 3rem; }
            .gk-stat { font-size: 0.85rem; padding: 0.3rem 0.65rem; }
        }
        @media (prefers-reduced-motion: reduce) {
            .gk-game, .gk-game .game-icon-large { animation: none; }
        }
    `);

    /* ---------- Sound effects ---------- */
    // Classic arcade-style effects synthesised with Web Audio through the site's soft output in
    // ui-sounds.js, so they follow its on/off setting and stay silent until the browser allows audio.
    const SFX_GAP = { key: 25, bounce: 30, paddle: 30, brick: 30, tick: 80, reveal: 25 };
    const sfxLast = {};
    let sfxBus = null;

    function route(a, node, pan) {
        if (pan && a.ctx.createStereoPanner) {
            const panner = a.ctx.createStereoPanner();
            panner.pan.value = Math.max(-1, Math.min(1, pan));
            node.connect(panner);
            node = panner;
        }
        node.connect(a.bus);
    }

    function blip(a, freq, at, dur, peak, type = 'square', glideTo = 0) {
        const t = a.ctx.currentTime + at;
        const o = a.ctx.createOscillator(), g = a.ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq * a.pitch, t);
        if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo * a.pitch, t + dur);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g);
        route(a, g, a.pan);
        o.start(t);
        o.stop(t + dur + 0.02);
    }

    function hiss(a, at, dur, peak, freq, sweepTo = 0, type = 'bandpass', q = 1) {
        const t = a.ctx.currentTime + at;
        const s = a.ctx.createBufferSource(), f = a.ctx.createBiquadFilter(), g = a.ctx.createGain();
        s.buffer = a.noise();
        f.type = type;
        f.Q.value = q;
        f.frequency.setValueAtTime(freq, t);
        if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(peak, t + Math.min(0.01, dur / 4));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        s.connect(f);
        f.connect(g);
        route(a, g, a.pan);
        s.start(t, Math.random() * Math.max(0, 1.9 - dur));
        s.stop(t + dur + 0.02);
    }

    const arp = (a, notes, step, dur, peak, type = 'square') => notes.forEach((f, i) => blip(a, f, i * step, dur, peak, type));

    const SFX = {
        select: a => blip(a, 660, 0, 0.05, 0.16),
        key: a => { hiss(a, 0, 0.03, 0.45, 3200, 0, 'bandpass', 2.5); blip(a, 140, 0, 0.03, 0.12, 'triangle'); },
        place: a => { hiss(a, 0, 0.08, 0.32, 2400, 4200, 'bandpass', 1.2); blip(a, 330, 0, 0.06, 0.14, 'triangle'); },
        tick: a => blip(a, 1000, 0, 0.03, 0.14),
        go: a => blip(a, 880, 0, 0.18, 0.24),
        correct: a => { blip(a, 880, 0, 0.09, 0.22, 'triangle'); blip(a, 1320, 0.08, 0.2, 0.22, 'triangle'); },
        wrong: a => { blip(a, 110, 0, 0.28, 0.2); blip(a, 117, 0, 0.28, 0.16); },
        coin: a => { blip(a, 988, 0, 0.07, 0.2); blip(a, 1319, 0.07, 0.3, 0.2); },
        eat: a => blip(a, 880, 0, 0.07, 0.24),
        jump: a => blip(a, 300, 0, 0.16, 0.2, 'square', 700),
        boing: a => blip(a, 150, 0, 0.3, 0.32, 'triangle', 600),
        bounce: a => blip(a, 220, 0, 0.05, 0.24),
        paddle: a => blip(a, 440, 0, 0.06, 0.26),
        brick: a => blip(a, 660, 0, 0.07, 0.24),
        crash: a => { hiss(a, 0, 0.3, 0.55, 900, 200, 'lowpass', 0.7); blip(a, 220, 0, 0.35, 0.26, 'square', 55); },
        death: a => { blip(a, 660, 0, 0.45, 0.24, 'square', 110); hiss(a, 0, 0.2, 0.3, 700, 150, 'lowpass', 0.7); },
        lose: a => arp(a, [494, 415, 349, 262], 0.12, 0.14, 0.2),
        levelUp: a => arp(a, [523, 659, 784, 1047], 0.07, 0.1, 0.2),
        slice: a => hiss(a, 0, 0.16, 0.5, 1200, 5000, 'bandpass', 1.4),
        splat: a => { hiss(a, 0, 0.18, 0.55, 700, 200, 'lowpass', 0.8); blip(a, 160, 0, 0.12, 0.28, 'sine', 70); },
        explode: a => { hiss(a, 0, 0.7, 0.8, 1800, 80, 'lowpass', 0.5); blip(a, 110, 0, 0.5, 0.4, 'sine', 35); },
        flip: a => { hiss(a, 0, 0.06, 0.45, 2500, 1200, 'bandpass', 0.9); blip(a, 260, 0, 0.04, 0.1, 'triangle'); },
        match: a => { blip(a, 784, 0, 0.18, 0.2, 'triangle'); blip(a, 1175, 0.09, 0.28, 0.2, 'triangle'); },
        mismatch: a => { blip(a, 330, 0, 0.12, 0.16, 'triangle'); blip(a, 262, 0.1, 0.2, 0.16, 'triangle'); },
        reveal: a => { hiss(a, 0, 0.03, 0.35, 3000, 0, 'bandpass', 1.5); blip(a, 900, 0, 0.025, 0.1, 'triangle'); },
        flag: a => { blip(a, 660, 0, 0.05, 0.18); blip(a, 990, 0.05, 0.06, 0.18); },
        rotate: a => blip(a, 700, 0, 0.035, 0.14),
        drop: a => { hiss(a, 0, 0.06, 0.45, 600, 0, 'lowpass', 1); blip(a, 150, 0, 0.07, 0.26, 'triangle', 90); },
        lineClear: a => { arp(a, [523, 659, 784, 1047], 0.05, 0.08, 0.18); hiss(a, 0, 0.25, 0.25, 1500, 6000, 'bandpass', 1); },
        pipe: a => { blip(a, 240, 0, 0.06, 0.26, 'triangle', 180); hiss(a, 0, 0.04, 0.3, 1500, 0, 'bandpass', 2); },
        flow: a => blip(a, 400, 0, 0.08, 0.16, 'sine', 900)
    };

    // GameKit.sfx(name, { pitch = 1, pan = 0 }): unknown names, sound off or audio not yet allowed are silent.
    function sfx(name, opts = {}) {
        if (!Object.prototype.hasOwnProperty.call(SFX, name)) return;
        const now = performance.now();
        if (now - (sfxLast[name] || 0) < (SFX_GAP[name] ?? 40)) return;
        try {
            const shared = window.soundSystem?.output?.();
            if (!shared) return;
            if (!sfxBus || sfxBus.context !== shared.ctx) {
                sfxBus = shared.ctx.createGain();
                sfxBus.connect(shared.out);
            }
            sfxLast[name] = now;
            SFX[name]({ ctx: shared.ctx, noise: shared.noise, bus: sfxBus, pitch: opts.pitch > 0 ? opts.pitch : 1, pan: opts.pan || 0 });
        } catch (e) { /* sound is optional */ }
    }

    window.GameKit = Object.freeze({
        register, style, loadScript, loadMatter, startScreen, stage, loop, input, track, dispose, after, finish,
        escape, reducedMotion, isLight, palette, store, choice, choiceValue, idOf, sfx
    });
})();
