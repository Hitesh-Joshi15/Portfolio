// Minimal, very soft procedural UI sounds (Web Audio, no files). Unknown names are silent.
(function () {
    'use strict';
    if (window.soundSystem) return;

    const AC = window.AudioContext || window.webkitAudioContext;
    const KEY = 'soundEnabled'; // preference key shared with the old sound-system.js
    const TINKS = [2093, 2349, 2637, 3136, 3520, 4186, 4699, 5274]; // C pentatonic, 2-5 kHz
    let enabled = true;
    try { enabled = localStorage.getItem(KEY) !== 'false'; } catch {}
    let ctx = null, out = null, pink = null;
    const bed = { src: null, gain: null, bp: null, lastT: 0, stopped: false };

    function init(allowed) {
        const ua = navigator.userActivation;
        if (ctx || !AC || !enabled || (!allowed && ua && !ua.isActive && !ua.hasBeenActive)) return ctx;
        try {
            ctx = new AC();
            const lp = ctx.createBiquadFilter(), comp = ctx.createDynamicsCompressor();
            lp.frequency.value = 5600;
            comp.threshold.value = -28; comp.knee.value = 20; comp.ratio.value = 4;
            comp.attack.value = 0.004; comp.release.value = 0.25;
            out = ctx.createGain();
            out.gain.value = 0.15;
            out.connect(lp); lp.connect(comp); comp.connect(ctx.destination);
        } catch { ctx = null; }
        return ctx;
    }

    function unlockAudio(allowed) {
        if (!init(allowed)) return false;
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        return true;
    }

    const gestures = ['pointerdown', 'keydown', 'pointerup', 'touchend'];
    function onGesture() {
        if (!AC || unlockAudio()) gestures.forEach(type => window.removeEventListener(type, onGesture, true));
    }
    gestures.forEach(type => window.addEventListener(type, onGesture, { capture: true, passive: true }));

    // Without a click on this page the browser may still allow sound (a click on the previous page
    // of this site, a reload after interacting, high media engagement). A silent probe finds out
    // without the console warning an early AudioContext logs, so the loader can be heard from the start.
    (function probeAutoplay() {
        if (!AC || !enabled) return;
        if (navigator.getAutoplayPolicy) {
            if (navigator.getAutoplayPolicy('audiocontext') === 'allowed') unlockAudio(true);
            return;
        }
        try {
            const probe = new Audio('data:audio/wav;base64,UklGRjQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YRAAAACAgICAgICAgICAgICAgICA');
            const started = probe.play();
            if (started) started.then(() => { probe.pause(); unlockAudio(true); }, () => {});
        } catch {}
    })();

    function live() {
        if (!ctx || !enabled || document.hidden || ctx.state === 'closed') return false;
        if (ctx.state !== 'running') ctx.resume().catch(() => {});
        return true;
    }

    // One soft partial: linear attack, exponential decay, optional pan/glide.
    function tone(freq, at, attack, decay, peak, type, pan, glideTo) {
        const t = ctx.currentTime + at, end = t + attack + decay;
        const o = ctx.createOscillator(), g = ctx.createGain();
        let node = g;
        o.type = type || 'sine';
        o.frequency.setValueAtTime(freq, t);
        if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + attack + decay * 0.5);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(peak, t + attack);
        g.gain.exponentialRampToValueAtTime(0.0001, end);
        o.connect(g);
        if (pan && ctx.createStereoPanner) {
            node = ctx.createStereoPanner();
            node.pan.value = Math.max(-1, Math.min(1, pan));
            g.connect(node);
        }
        node.connect(out);
        o.start(t);
        o.stop(end + 0.03);
    }

    function chime(freq, at, peak, decay) {
        tone(freq, at, 0.012, decay, peak);
        tone(freq * 2, at, 0.01, decay * 0.45, peak * 0.18);
    }

    function noise() {
        if (pink) return pink;
        const len = ctx.sampleRate * 2 | 0;
        pink = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = pink.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0, max = 1e-6;
        for (let i = 0; i < len; i++) {
            const w = Math.random() * 2 - 1;
            b0 = 0.99765 * b0 + w * 0.099046;
            b1 = 0.963 * b1 + w * 0.2965164;
            b2 = 0.57 * b2 + w * 1.0526913;
            d[i] = b0 + b1 + b2 + w * 0.1848;
            max = Math.max(max, Math.abs(d[i]));
        }
        for (let i = 0; i < len; i++) d[i] /= max;
        return pink;
    }

    function filtered(freq, q) {
        const bp = ctx.createBiquadFilter(), g = ctx.createGain(), s = ctx.createBufferSource();
        bp.type = 'bandpass';
        bp.frequency.value = freq;
        bp.Q.value = q;
        g.gain.value = 0;
        s.buffer = noise();
        s.connect(bp); bp.connect(g); g.connect(out);
        return { s, bp, g };
    }

    const voices = {
        section() {
            const t = ctx.currentTime, n = filtered(900, 0.8);
            n.bp.frequency.setValueAtTime(900, t);
            n.bp.frequency.exponentialRampToValueAtTime(2300, t + 0.2);
            n.g.gain.setValueAtTime(0, t);
            n.g.gain.linearRampToValueAtTime(0.32, t + 0.09);
            n.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
            n.s.start(t, Math.random() * 1.5);
            n.s.stop(t + 0.26);
        },
        mode() {
            const up = window.portfolioMode?.mode !== 'light';
            chime(up ? 784 : 1175, 0, 0.2, 0.75);
            chime(up ? 1175 : 784, 0.11, 0.17, 0.85);
        },
        sent() {
            chime(784, 0, 0.2, 0.8);
            chime(1047, 0.12, 0.18, 0.85);
            chime(1319, 0.24, 0.16, 1);
        },
        gameWin() {
            chime(659, 0, 0.22, 0.8);
            chime(880, 0.14, 0.2, 1);
        },
        gameOver() {
            tone(196, 0, 0.006, 0.3, 0.42, 'sine', 0, 98);
            tone(392, 0, 0.006, 0.16, 0.06, 'triangle', 0, 196);
        }
    };
    const gaps = { section: 800, mode: 400, sent: 1000, gameWin: 600, gameOver: 600 };
    const lastPlayed = {};

    // Legacy names ('success', 'error', 'notification', 'click', ...) stay silent: they
    // are still fired per answer/keystroke by older games, so only explicit names sound.
    function play(name) {
        if (!Object.prototype.hasOwnProperty.call(voices, name) || !live()) return;
        const now = performance.now();
        if (now - (lastPlayed[name] || 0) < gaps[name]) return;
        lastPlayed[name] = now;
        try { voices[name](); } catch {}
    }

    function fadeBed(tau) {
        if (!bed.gain) return;
        bed.gain.gain.cancelScheduledValues(ctx.currentTime);
        bed.gain.gain.setTargetAtTime(0, ctx.currentTime, tau);
    }

    // Particle loader blend: sand-noise bed + sparse ice-shard tinks, driven by the cursor.
    const loader = {
        update(energy, pan) {
            if (bed.stopped || !enabled || !ctx || ctx.state !== 'running' || document.hidden) return;
            const e = energy > 0 ? Math.min(1, energy) : 0, t = ctx.currentTime;
            if (!bed.src) {
                const n = filtered(2400, 0.6);
                bed.src = n.s; bed.bp = n.bp; bed.gain = n.g;
                bed.src.loop = true;
                bed.src.start(t);
            }
            const g = bed.gain.gain;
            g.cancelScheduledValues(t);
            g.setTargetAtTime(0.4 * e, t, 0.08);
            g.setTargetAtTime(0, t + 0.35, 0.12); // self-fades if updates stop
            bed.bp.frequency.setTargetAtTime(2000 + 1000 * e, t, 0.1);
            const dt = bed.lastT ? Math.min(0.1, t - bed.lastT) : 0.033;
            bed.lastT = t;
            if (Math.random() < e * 14 * dt) {
                tone(TINKS[(Math.random() * 8) | 0], Math.random() * dt, 0.002 + Math.random() * 0.002,
                    0.04 + Math.random() * 0.05, 0.05 + Math.random() * 0.035,
                    Math.random() < 0.5 ? 'sine' : 'triangle', (pan || 0) * 0.8 + (Math.random() - 0.5) * 0.3);
            }
        },
        stop() {
            if (bed.stopped) return;
            bed.stopped = true;
            if (!bed.src) return;
            fadeBed(0.15);
            try { bed.src.stop(ctx.currentTime + 1); } catch {}
            bed.src = null;
        }
    };

    window.soundSystem = {
        play,
        unlockAudio,
        loader,
        // Shared soft output for the game effects in games/kit.js; null while sound is off or not allowed yet.
        output() { return live() ? { ctx, out, noise } : null; },
        get enabled() { return enabled; },
        setEnabled(on) {
            enabled = !!on;
            try { localStorage.setItem(KEY, String(enabled)); } catch {}
            if (!enabled && ctx) fadeBed(0.05);
        }
    };
})();
