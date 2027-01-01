// ===================================
// WORLD — DEV-ONLY ROOM EDITOR
// world.html loads this only for `?edit` on localhost / 127.0.0.1, so visitors
// never get it. Click an object to select it, then drag it (Shift+drag = up/down)
// or use the keys / panel to move, turn, resize or hide it. "Copy changes" gives
// JSON with ready-to-use config values. Edits are a live preview kept in this
// browser's localStorage; nothing is written to the project files.
// ===================================

import { MODELS, EXTRAS, PROPS } from './config/models.js';
import { BALL_SIZE } from './objects/ballPack.js';

const THREE = window.THREE;
const { radToDeg, degToRad } = THREE.MathUtils;
const STORE = 'roomEditor.v1';
const FITS = ['fitWidth', 'fitHeight', 'fitDepth', 'fitMax'];
const AXES = ['x', 'y', 'z'];
const BLANK = { dx: 0, dy: 0, dz: 0, turn: 0, s: 1, sx: 1, sy: 1, sz: 1, hidden: false };
const PROCEDURAL = {
    tvUnit: 'TV_UNIT in world/config/layout.js',
    sportsCrate: 'crate in RoomScene._buildSportsCorner',
    sportsShelf: 'shelf in RoomScene._buildSportsCorner',
    figureShelf1: 'FIGURE_SHELVES[0] in world/config/models.js (figures stay put: move them with their z / shelf)',
    figureShelf2: 'FIGURE_SHELVES[1] in world/config/models.js (figures stay put: move them with their z / shelf)',
    roomRug: 'RUG in world/config/models.js',
    deskLamp: 'DESK_LAMP in world/config/models.js (x, deskZOffset, rotationY)',
};
const round = (v, d = 3) => +v.toFixed(d);
const isChanged = (p) => Object.keys(BLANK).some((k) => p[k] !== BLANK[k]);

const SOURCES = new Map();
for (const [table, entries] of Object.entries({ MODELS, EXTRAS })) {
    for (const [key, e] of Object.entries(entries)) SOURCES.set(e.url, `${table}.${key}`);
}
for (const [key, url] of Object.entries(PROPS)) SOURCES.set(url, `PROPS.${key}`);

function identify(obj) {
    const e = obj.userData.entry;
    if (e?.id) return e.id;
    if (e?.url) return SOURCES.get(e.url) || e.url;
    if (e) return `ball.${Object.keys(BALL_SIZE).find((k) => BALL_SIZE[k] === e.fitMax) || 'unknown'}`;
    return PROCEDURAL[obj.name] ? obj.name : null;
}

function where(rec) {
    if (PROCEDURAL[rec.id]) return PROCEDURAL[rec.id];
    if (/^(ball\.|PROPS\.shuttlecock)/.test(rec.id)) return 'SPORTS in world/scenes/RoomScene.js';
    return /^(MODELS|EXTRAS)\.|^(SHELF_BOOKS|POSTERS|FIGURINES)\[/.test(rec.id) ? 'world/config/models.js' : 'inline entry in world/scenes/RoomScene.js';
}

const KEYS = `<b>Click</b> select · <b>drag</b> move on the floor · <b>Shift+drag</b> up/down<br>
<kbd>I</kbd><kbd>K</kbd><kbd>J</kbd><kbd>L</kbd> forward/back/left/right (from your view)<br>
<kbd>U</kbd>/<kbd>O</kbd> down/up · <kbd>Q</kbd>/<kbd>E</kbd> turn · <kbd>[</kbd>/<kbd>]</kbd> smaller/bigger<br>
<kbd>H</kbd> hide/show · <kbd>Shift</kbd> fine steps · <kbd>Ctrl+Z</kbd> undo · <kbd>Esc</kbd> deselect<br>
WASD/arrows still walk; drag empty space to look around.`;

const CSS = `.room-editor{position:fixed;top:84px;right:14px;z-index:10050;width:256px;max-height:calc(100vh - 170px);overflow:auto;padding:12px;border-radius:12px;background:rgba(12,14,22,.93);color:#e6e9f2;font:12px/1.45 system-ui,sans-serif;border:1px solid rgba(34,211,238,.35);box-shadow:0 8px 28px rgba(0,0,0,.45)}
.room-editor select,.room-editor input,.room-editor button,.room-editor textarea{font:inherit;color:inherit;background:#1b1f2c;border:1px solid #333a4d;border-radius:6px;padding:4px 6px;box-sizing:border-box}
.room-editor select,.room-editor textarea{width:100%;margin:6px 0}
.room-editor textarea{height:130px;font:11px/1.35 ui-monospace,monospace}
.room-editor .re-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.room-editor .re-grid label{display:flex;flex-direction:column;gap:2px;font-size:11px;color:#9aa3b8}
.room-editor .re-grid input{width:100%}
.room-editor .re-row{display:flex;gap:6px;margin-top:8px}
.room-editor .re-row button{flex:1;cursor:pointer}
.room-editor button:hover{border-color:#22d3ee}
.room-editor .re-main{background:#0e7490;border-color:#0e7490}
.room-editor .re-note{color:#9aa3b8;margin:4px 0;word-break:break-word}
.room-editor .re-tag{float:right;color:#f59e0b;font-size:11px}
.room-editor .re-fold{float:right;margin-left:8px;padding:0 7px;line-height:16px;cursor:pointer}
.room-editor.re-folded{width:auto}
.room-editor.re-folded .re-body{display:none}
.room-editor .re-opt{display:flex;align-items:center;gap:6px;margin-top:10px}
.room-editor .re-opt input[type=range]{flex:1}
.room-editor details{margin-top:10px;color:#9aa3b8}
.room-editor summary{cursor:pointer;color:#e6e9f2}
.room-editor kbd{border:1px solid #333a4d;border-radius:4px;padding:0 3px;font-size:10px}`;

export function startEditor(app) {
    const root = app.room.group;
    const { camera } = app;
    const canvas = app.renderer.domElement;
    const box = new THREE.Box3();
    const hitPoint = new THREE.Vector3();
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const records = new Map(); // top-level room object -> edit record
    const undoStack = [];
    let selected = null;
    let drag = null;

    const anchorOf = (rec) => {
        box.setFromObject(rec.obj);
        return new THREE.Vector3(
            (box.min.x + box.max.x) / 2,
            rec.mounted ? (box.min.y + box.max.y) / 2 : box.min.y,
            (box.min.z + box.max.z) / 2,
        );
    };

    // Rebuild the transform from the original pose, then pin the anchor (bbox
    // centre on X/Z; bottom, or centre for wall/ceiling items) — the same rule
    // AssetLoader._place uses, so the exported config reproduces it exactly.
    const apply = (rec) => {
        const { obj, p, orig } = rec;
        obj.rotation.y = orig.rotY + degToRad(p.turn);
        obj.scale.set(orig.scale.x * p.s * p.sx, orig.scale.y * p.s * p.sy, orig.scale.z * p.s * p.sz);
        obj.position.copy(orig.pos);
        const a = anchorOf(rec);
        obj.position.x += orig.anchor.x + p.dx - a.x;
        obj.position.y += orig.anchor.y + p.dy - a.y;
        obj.position.z += orig.anchor.z + p.dz - a.z;
        obj.visible = !p.hidden;
    };

    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* unreadable — start fresh */ }

    for (const obj of root.children) {
        const base = identify(obj);
        if (!base) continue;
        let id = base;
        for (let n = 2; [...records.values()].some((r) => r.id === id); n++) id = `${base}#${n}`;
        const entry = obj.userData.entry || null;
        const rec = { id, obj, entry, mounted: entry?.y !== undefined, p: { ...BLANK } };
        rec.orig = { pos: obj.position.clone(), rotY: obj.rotation.y, scale: obj.scale.clone() };
        rec.orig.anchor = anchorOf(rec);
        // A saved edit only re-applies while the object still loads where it did
        // (after the config is updated, the old preview is dropped automatically).
        rec.sig = [...rec.orig.anchor.toArray(), rec.orig.rotY, ...rec.orig.scale.toArray()].map((v) => v.toFixed(3)).join(',');
        records.set(obj, rec);
        if (saved[id]?.sig === rec.sig) {
            rec.p = { ...BLANK, ...saved[id].p };
            apply(rec);
        }
    }
    const list = [...records.values()].sort((a, b) => a.id.localeCompare(b.id));

    const helper = new THREE.BoxHelper(undefined, 0x22d3ee);
    helper.material.depthTest = false;
    helper.renderOrder = 999;
    helper.visible = false;
    app.scene.add(helper);

    // ---- panel ----
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    const panel = document.createElement('aside');
    panel.className = 'room-editor';
    panel.innerHTML = `
        <strong>Room editor</strong><button class="re-fold" data-act="fold" title="Collapse / expand">–</button><span class="re-tag">dev only</span>
        <div class="re-body">
        <select data-pick><option value="">Click an object, or pick one…</option>
            ${list.map((r) => `<option value="${r.id}">${r.id}</option>`).join('')}</select>
        <div data-obj hidden>
            <div class="re-note" data-where></div>
            <div class="re-grid">
                <label>X (m)<input data-k="x" type="number" step="0.01"></label>
                <label data-ylabel>Y (m)<input data-k="y" type="number" step="0.01"></label>
                <label>Z (m)<input data-k="z" type="number" step="0.01"></label>
                <label>Turn °<input data-k="turn" type="number" step="1"></label>
                <label>Size ×<input data-k="s" type="number" step="0.01" min="0.05"></label>
                <span></span>
                <label>Stretch X<input data-k="sx" type="number" step="0.01" min="0.05"></label>
                <label>Stretch Y<input data-k="sy" type="number" step="0.01" min="0.05"></label>
                <label>Stretch Z<input data-k="sz" type="number" step="0.01" min="0.05"></label>
            </div>
            <div class="re-note" data-size></div>
            <div class="re-row"><button data-act="hide">Hide</button><button data-act="reset">Reset</button><button data-act="undo">Undo</button></div>
        </div>
        <label class="re-opt"><input type="checkbox" data-opt="noclip"> Walk through furniture</label>
        <label class="re-opt">Eye height <input type="range" data-opt="eye" min="0.4" max="3.4" step="0.05"></label>
        <div class="re-row"><button class="re-main" data-act="copy">Copy changes (<span data-count>0</span>)</button><button data-act="clear">Clear all</button></div>
        <textarea data-out readonly hidden></textarea>
        <details><summary>Controls</summary><div class="re-note">${KEYS}</div></details>
        </div>`;
    document.body.appendChild(panel);
    const $ = (sel) => panel.querySelector(sel);
    const eye = $('[data-opt="eye"]');
    panel.addEventListener('pointerenter', () => { eye.value = app.rig.position.y; });

    const refresh = () => {
        $('[data-count]').textContent = list.filter((r) => isChanged(r.p)).length;
        $('[data-pick]').value = selected ? selected.id : '';
        $('[data-obj]').hidden = !selected;
        if (!selected) return;
        const { p, orig } = selected;
        const values = {
            x: orig.anchor.x + p.dx, y: orig.anchor.y + p.dy, z: orig.anchor.z + p.dz,
            turn: radToDeg(orig.rotY) + p.turn, s: p.s, sx: p.sx, sy: p.sy, sz: p.sz,
        };
        for (const input of panel.querySelectorAll('[data-k]')) {
            if (input !== document.activeElement) input.value = round(values[input.dataset.k], input.dataset.k === 'turn' ? 1 : 3);
        }
        $('[data-ylabel]').firstChild.textContent = selected.mounted ? 'Y centre (m)' : 'Y bottom (m)';
        $('[data-where]').textContent = where(selected);
        const size = box.setFromObject(selected.obj).getSize(new THREE.Vector3());
        $('[data-size]').textContent = `Size now: ${size.toArray().map((v) => round(v, 2)).join(' × ')} m (W × H × D)`;
        $('[data-act="hide"]').textContent = p.hidden ? 'Show' : 'Hide';
    };

    const save = () => {
        const out = {};
        for (const r of list) if (isChanged(r.p)) out[r.id] = { sig: r.sig, p: r.p };
        localStorage.setItem(STORE, JSON.stringify(out));
    };

    const select = (rec) => {
        selected = rec || null;
        helper.visible = !!selected;
        if (selected) helper.setFromObject(selected.obj);
        refresh();
    };

    const remember = (rec) => {
        undoStack.push({ rec, p: { ...rec.p } });
        if (undoStack.length > 300) undoStack.shift();
    };

    const change = (fn, rec = selected) => {
        if (!rec) return;
        remember(rec);
        fn(rec.p);
        apply(rec);
        save();
        refresh();
    };

    const undo = () => {
        const last = undoStack.pop();
        if (!last) return;
        last.rec.p = last.p;
        apply(last.rec);
        save();
        select(last.rec);
    };

    // ---- export ----
    // Fit values the loader would need to give the same size at the new turn.
    const refit = (rec) => {
        const { obj, entry: e, orig, p } = rec;
        const scale = obj.scale.clone();
        obj.scale.set(1, 1, 1);
        const raw = box.setFromObject(obj).getSize(new THREE.Vector3());
        obj.scale.copy(scale);
        const base = (a) => (orig.scale[a] / (e[`scale${a.toUpperCase()}`] || 1)) * p.s;
        if (e.fitSize) {
            const fitSize = {};
            for (const a of AXES) if (e.fitSize[a]) fitSize[a] = round(base(a) * raw[a]);
            return { fitSize };
        }
        const key = FITS.find((k) => e[k]);
        const dim = { fitWidth: raw.x, fitHeight: raw.y, fitDepth: raw.z, fitMax: Math.max(raw.x, raw.y, raw.z) }[key];
        return { [key]: round(base('y') * dim) };
    };

    const suggest = (rec, centre, bottom) => {
        const { entry: e, p, orig } = rec;
        if (p.hidden) return { remove: true };
        const cfg = {};
        if (p.dx) cfg.x = round(centre.x);
        if (p.dz) {
            if (e.onDesk) cfg.deskZOffset = round((e.deskZOffset || 0) + centre.z - e.z);
            else if (e.deskGap !== undefined) cfg.deskGap = round(e.deskGap + centre.z - e.z);
            else cfg.z = round(centre.z);
        }
        if (p.dy) {
            if (rec.mounted) cfg.y = round(centre.y);
            else if (e.onDesk) cfg.raiseAboveDesk = round((e.raiseAboveDesk || 0) + p.dy);
            else cfg.groundY = round(bottom);
        }
        if (p.turn) {
            cfg.rotationY = round(orig.rotY + degToRad(p.turn), 4);
            cfg.rotationY_deg = round(radToDeg(cfg.rotationY), 1);
        }
        const noFit = !e.fitSize && !FITS.some((k) => e[k]);
        if (!noFit && (p.turn || p.s !== 1)) Object.assign(cfg, refit(rec));
        for (const a of AXES) {
            const m = p[`s${a}`] * (noFit ? p.s : 1);
            const key = `scale${a.toUpperCase()}`;
            if (m !== 1) cfg[key] = round((e[key] || 1) * m);
        }
        return cfg;
    };

    const describe = (rec) => {
        const { p } = rec;
        box.setFromObject(rec.obj);
        const centre = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const bottom = box.min.y;
        const changes = {};
        if (p.dx || p.dy || p.dz) changes.move_m = [p.dx, p.dy, p.dz].map((v) => round(v));
        if (p.turn) changes.turn_deg = round(p.turn, 1);
        if (p.s !== 1) changes.size = round(p.s);
        if (p.sx !== 1 || p.sy !== 1 || p.sz !== 1) changes.stretch_xyz = [p.sx, p.sy, p.sz].map((v) => round(v));
        if (p.hidden) changes.hidden = true;
        const config = rec.entry ? suggest(rec, centre, bottom) : null;
        if (config && /^FIGURINES\[/.test(rec.id)) {
            // A figurine's size key is `height`, and its height comes from the shelf it stands on.
            if ('fitHeight' in config) { config.height = config.fitHeight; delete config.fitHeight; }
            if ('groundY' in config) { config.note = 'Change FIGURE_SHELVES[n].y to move it up or down'; delete config.groundY; }
        }
        return {
            id: rec.id,
            where: where(rec),
            changes,
            now: { centre: centre.toArray().map((v) => round(v)), bottomY: round(bottom), size: size.toArray().map((v) => round(v)) },
            config,
        };
    };

    const exportJson = () => JSON.stringify({
        page: 'world.html',
        note: 'Room editor changes. "config" holds the new values for that entry; "now" is the final bounding box in metres.',
        edits: list.filter((r) => isChanged(r.p)).map(describe),
    }, null, 2);

    // ---- picking & dragging ----
    const toNdc = (e) => {
        const r = canvas.getBoundingClientRect();
        return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
    };

    const pick = (pt) => {
        ndc.set(pt.x, pt.y);
        raycaster.setFromCamera(ndc, camera);
        for (const hit of raycaster.intersectObject(root, true)) {
            if (!hit.object.isMesh || !hit.object.visible) continue;
            let top = hit.object;
            while (top.parent && top.parent !== root) top = top.parent;
            const rec = records.get(top);
            if (rec?.p.hidden) continue;
            return rec ? { rec, point: hit.point } : null; // walls/floor block what's behind them
        }
        return null;
    };

    // Clicks now select instead of triggering the room's interactions.
    let standUp = true; // once the intro camera move ends, stand so the whole room is reachable
    app.interactables._setHover(null, app.input);
    // No ball grabs, screen scrolling, TV keys or ball physics while editing.
    for (const hook of ['onPress', 'onGrabMove', 'onGrabEnd', 'onWheel', 'keyHandler']) app.input[hook] = null;
    if (app.room.physics) app.room.physics.enabled = false;
    app.interactables.update = (input) => {
        if (standUp && !app.rig.isTweening) {
            standUp = false;
            if (app.state.is('seated')) app._toggleMode();
        }
        input.consumeDoubleClick?.();
        const click = input.consumeClick?.();
        if (click) select(pick(click)?.rec);
        if (selected) helper.update();
    };

    const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };

    window.addEventListener('pointerdown', (e) => {
        if (e.target !== canvas || e.button !== 0 || !selected) return;
        const hit = pick(toNdc(e));
        if (hit?.rec !== selected) return; // not on the selection: normal look-drag / click
        stop(e);
        const normal = new THREE.Vector3(0, 1, 0);
        if (e.shiftKey) {
            camera.getWorldDirection(normal);
            normal.setY(0).normalize();
        }
        drag = {
            id: e.pointerId, vertical: e.shiftKey, moved: false, p0: { ...selected.p }, from: hit.point.clone(),
            plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point),
        };
    }, true);

    window.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        stop(e);
        const pt = toNdc(e);
        ndc.set(pt.x, pt.y);
        raycaster.setFromCamera(ndc, camera);
        if (!raycaster.ray.intersectPlane(drag.plane, hitPoint)) return;
        hitPoint.sub(drag.from);
        if (hitPoint.length() > 12) return; // ray almost parallel to the plane
        if (!drag.moved) { remember(selected); drag.moved = true; }
        const p = selected.p;
        if (drag.vertical) p.dy = round(drag.p0.dy + hitPoint.y, 2);
        else {
            p.dx = round(drag.p0.dx + hitPoint.x, 2);
            p.dz = round(drag.p0.dz + hitPoint.z, 2);
        }
        apply(selected);
        refresh();
    }, true);

    window.addEventListener('pointerup', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        stop(e);
        if (drag.moved) save();
        drag = null;
    }, true);

    // ---- keyboard ----
    window.addEventListener('keydown', (e) => {
        if (panel.contains(e.target)) return;
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { undo(); return stop(e); }
        if (!selected || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.code === 'Escape') { select(null); return stop(e); }
        const step = e.shiftKey ? 0.01 : 0.05;
        const turn = e.shiftKey ? 1 : 5;
        const grow = e.shiftKey ? 1.01 : 1.05;
        // View-relative moves, snapped to the nearest room axis.
        const f = camera.getWorldDirection(new THREE.Vector3());
        const [fx, fz] = Math.abs(f.x) > Math.abs(f.z) ? [Math.sign(f.x), 0] : [0, Math.sign(f.z)];
        const moves = { KeyI: [fx, fz], KeyK: [-fx, -fz], KeyL: [-fz, fx], KeyJ: [fz, -fx] };
        const actions = {
            KeyU: (p) => { p.dy = round(p.dy - step); },
            KeyO: (p) => { p.dy = round(p.dy + step); },
            KeyQ: (p) => { p.turn = round(p.turn + turn, 2); },
            KeyE: (p) => { p.turn = round(p.turn - turn, 2); },
            BracketRight: (p) => { p.s = round(p.s * grow, 4); },
            BracketLeft: (p) => { p.s = Math.max(0.05, round(p.s / grow, 4)); },
            KeyH: (p) => { p.hidden = !p.hidden; },
        };
        if (moves[e.code]) {
            const [mx, mz] = moves[e.code];
            actions[e.code] = (p) => { p.dx = round(p.dx + mx * step); p.dz = round(p.dz + mz * step); };
        }
        if (!actions[e.code]) return;
        change(actions[e.code]);
        stop(e);
    }, true);

    // Typing in the panel must not walk the camera.
    panel.addEventListener('keydown', (e) => e.stopPropagation());
    panel.addEventListener('keyup', (e) => e.stopPropagation());

    panel.addEventListener('change', (e) => {
        const t = e.target;
        if (t.matches('[data-pick]')) return select(list.find((r) => r.id === t.value));
        if (t.matches('[data-opt="noclip"]')) {
            if (t.checked) app.rig._blocked = () => false;
            else delete app.rig._blocked;
            return;
        }
        const k = t.dataset.k;
        if (!k || !selected) return;
        const v = parseFloat(t.value);
        if (!Number.isFinite(v)) return refresh();
        const { orig } = selected;
        change((p) => {
            if (k === 'x' || k === 'y' || k === 'z') p[`d${k}`] = round(v - orig.anchor[k]);
            else if (k === 'turn') p.turn = round(v - radToDeg(orig.rotY), 2);
            else p[k] = Math.max(0.05, v);
        });
    });

    eye.addEventListener('input', () => {
        app.rig.position.y = +eye.value;
        app.rig._commit();
    });

    panel.addEventListener('click', (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'fold') e.target.textContent = panel.classList.toggle('re-folded') ? '+' : '–';
        else if (act === 'hide') change((p) => { p.hidden = !p.hidden; });
        else if (act === 'reset') change((p) => Object.assign(p, BLANK));
        else if (act === 'undo') undo();
        else if (act === 'copy') {
            const out = $('[data-out]');
            out.hidden = false;
            out.value = exportJson();
            out.select();
            navigator.clipboard?.writeText(out.value).then(
                () => app.hud.showHint('Changes copied — paste them back in the chat.', 2200),
                () => app.hud.showHint('Copy the selected text manually (Ctrl+C).', 2600),
            );
        } else if (act === 'clear' && list.some((r) => isChanged(r.p)) && window.confirm('Reset every edited object?')) {
            for (const r of list) if (isChanged(r.p)) change((p) => Object.assign(p, BLANK), r);
        }
    });

    app.hud.showHint('Room editor on — click any object to select it.', 2600);
    refresh();

    const api = { exportJson, select: (id) => select(list.find((r) => r.id === id)), records: list };
    window.__roomEditor = api;
    return api;
}
