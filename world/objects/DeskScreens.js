// ===================================
// WORLD — DESK SCREENS
// Puts live-looking content on the room's monitors:
//   - applyScreenTexture(): maps a canvas texture onto a monitor's own screen
//     mesh (curved or flat, any rotation) by projecting its vertices onto the
//     screen plane, so the picture fills the glass exactly instead of floating
//     in front of it as an overlay.
//   - createCodeTexture() / createTerminalTexture(): the editor and terminal
//     that run on the two-monitor set.
// ===================================

import { PROFILE } from '../config/profile.js';

const THREE = window.THREE;

/**
 * Replace `mesh`'s material with an unlit, full-brightness material showing a
 * texture, and rebuild its UVs from world-space position. Call after the
 * monitor has been scaled/rotated/positioned. `textureOrFactory` is a texture or
 * a function `(aspect) => texture` (so the canvas can match the glass's shape).
 * `facing` is the direction the viewer sits in (the screen's front faces it).
 */
export function applyScreenTexture(mesh, textureOrFactory, facing = new THREE.Vector3(0, 0, 1)) {
    mesh.updateWorldMatrix(true, false);
    const geo = mesh.geometry;
    const pos = geo.attributes.position;
    const idx = geo.index;
    const v = new THREE.Vector3();
    const world = [];
    for (let i = 0; i < pos.count; i++) world.push(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).clone());

    // Average face normal (world space), flipped to point at the viewer.
    const n = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const triCount = (idx ? idx.count : pos.count) / 3;
    for (let t = 0; t < triCount; t++) {
        const a = world[idx ? idx.getX(t * 3) : t * 3];
        const b = world[idx ? idx.getX(t * 3 + 1) : t * 3 + 1];
        const c = world[idx ? idx.getX(t * 3 + 2) : t * 3 + 2];
        n.add(e1.subVectors(b, a).cross(e2.subVectors(c, a)));
    }
    n.normalize();
    if (n.dot(facing) < 0) n.negate();

    // Screen axes: v runs up the glass, u runs to the viewer's right.
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize();
    const right = new THREE.Vector3().crossVectors(n.clone().negate(), up).normalize();

    const min = new THREE.Vector2(Infinity, Infinity);
    const max = new THREE.Vector2(-Infinity, -Infinity);
    const st = world.map((p) => {
        const s = new THREE.Vector2(p.dot(right), p.dot(up));
        min.min(s);
        max.max(s);
        return s;
    });
    const uv = new Float32Array(pos.count * 2);
    st.forEach((s, i) => {
        uv[i * 2] = (s.x - min.x) / (max.x - min.x || 1);
        uv[i * 2 + 1] = (s.y - min.y) / (max.y - min.y || 1);
    });
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

    const aspect = (max.x - min.x) / (max.y - min.y || 1);
    const texture = typeof textureOrFactory === 'function' ? textureOrFactory(aspect) : textureOrFactory;
    mesh.material = new THREE.MeshBasicMaterial({
        map: texture,
        toneMapped: false,
        side: THREE.DoubleSide,
    });
    // Where the glass is (for zooming the camera onto it).
    let front = -Infinity;
    for (const p of world) front = Math.max(front, p.dot(n));
    const center = new THREE.Vector3()
        .addScaledVector(right, (min.x + max.x) / 2)
        .addScaledVector(up, (min.y + max.y) / 2)
        .addScaledVector(n, front);
    return { aspect, normal: n, texture, center, right, up, width: max.x - min.x, height: max.y - min.y };
}

// ---- canvas helpers ----

function makeCanvasTexture(lw, lh, supersample, paint) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(lw * supersample);
    canvas.height = Math.round(lh * supersample);
    const ctx = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    texture.anisotropy = 8;
    if ('sRGBEncoding' in THREE) texture.encoding = THREE.sRGBEncoding;
    const draw = () => {
        ctx.setTransform(supersample, 0, 0, supersample, 0, 0);
        paint(ctx, lw, lh);
        texture.needsUpdate = true;
    };
    draw();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw).catch(() => {});
    return texture;
}

const MONO = "'Share Tech Mono', Consolas, monospace";

// Syntax colours (One Dark-ish).
const C = {
    plain: '#c8cfdc', kw: '#c678dd', str: '#98c379', com: '#5c6a80', fn: '#61afef',
    num: '#d19a66', prop: '#e06c75', cyan: '#00f0ff', dim: '#6b7691',
};

/** A code-editor window (landscape). */
export function createCodeTexture(aspect = 16 / 9) {
    const lh = 720;
    const lw = Math.round(lh * aspect);
    const code = [
        [['// who is hitesh?', C.com]],
        [['import', C.kw], [' { ', C.plain], ['build', C.fn], [' } ', C.plain], ['from', C.kw], [" './ideas'", C.str], [';', C.plain]],
        [],
        [['const', C.kw], [' hitesh ', C.prop], ['= {', C.plain]],
        [['  role', C.prop], [': ', C.plain], [`'${PROFILE.role}'`, C.str], [',', C.plain]],
        [['  focus', C.prop], [': [', C.plain], ["'AI/ML'", C.str], [', ', C.plain], ["'GenAI & LLMs'", C.str], [',', C.plain]],
        [['           ', C.plain], ["'MUMPS'", C.str], [', ', C.plain], ["'Full-Stack'", C.str], ['],', C.plain]],
        [['  based', C.prop], [': ', C.plain], [`'${PROFILE.location}'`, C.str], [',', C.plain]],
        [['  coffee', C.prop], [': ', C.plain], ['Infinity', C.num], [',', C.plain]],
        [['};', C.plain]],
        [],
        [['export function', C.kw], [' hire', C.fn], ['(me = hitesh) {', C.plain]],
        [['  return', C.kw], [' me.focus.', C.plain], ['map', C.fn], ['(skill => ', C.plain], ['build', C.fn], ['(skill));', C.plain]],
        [['}', C.plain]],
        [],
        [['// 3D room · AI tools · LLM chatbot  →  shipping...', C.com]],
    ];
    return makeCanvasTexture(lw, lh, 2, (ctx, w, h) => {
        ctx.fillStyle = '#0f1117';
        ctx.fillRect(0, 0, w, h);

        // title bar
        ctx.fillStyle = '#171a23';
        ctx.fillRect(0, 0, w, 52);
        [['#ff5f56', 30], ['#ffbd2e', 58], ['#27c93f', 86]].forEach(([col, x]) => {
            ctx.fillStyle = col;
            ctx.beginPath(); ctx.arc(x, 26, 8, 0, Math.PI * 2); ctx.fill();
        });
        ctx.fillStyle = C.dim;
        ctx.font = `500 20px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText('portfolio — Visual Studio Code', w / 2, 33);

        // activity bar + explorer
        ctx.fillStyle = '#12141c';
        ctx.fillRect(0, 52, 64, h - 52 - 34);
        ctx.fillStyle = '#141720';
        ctx.fillRect(64, 52, 250, h - 52 - 34);
        ctx.textAlign = 'left';
        ctx.font = `600 16px ${MONO}`;
        ctx.fillStyle = C.dim;
        ctx.fillText('EXPLORER', 84, 86);
        const files = [['▾ world', C.plain], ['   RoomScene.js', C.cyan], ['   WorldApp.js', C.plain], ['▾ tools', C.plain], ['   index.html', C.plain], ['▾ data', C.plain], ['   chatbot', C.plain], ['  script.js', C.plain]];
        files.forEach(([t, col], i) => {
            ctx.fillStyle = col;
            ctx.font = `400 19px ${MONO}`;
            ctx.fillText(t, 84, 122 + i * 30);
        });

        // tabs
        const ex = 314;
        ctx.fillStyle = '#171a23';
        ctx.fillRect(ex, 52, w - ex, 40);
        ctx.fillStyle = '#0f1117';
        ctx.fillRect(ex, 52, 190, 40);
        ctx.fillStyle = C.cyan;
        ctx.fillRect(ex, 52, 190, 2);
        ctx.fillStyle = C.plain;
        ctx.font = `400 18px ${MONO}`;
        ctx.fillText('hitesh.js', ex + 22, 78);
        ctx.fillStyle = C.dim;
        ctx.fillText('chatbot.js', ex + 214, 78);

        // code
        const lineH = 34;
        code.forEach((segments, i) => {
            const y = 138 + i * lineH;
            ctx.font = `400 22px ${MONO}`;
            ctx.fillStyle = '#434b5e';
            ctx.textAlign = 'right';
            ctx.fillText(String(i + 1), ex + 52, y);
            ctx.textAlign = 'left';
            let x = ex + 78;
            segments.forEach(([text, col]) => {
                ctx.fillStyle = col;
                ctx.fillText(text, x, y);
                x += ctx.measureText(text).width;
            });
        });

        // status bar
        ctx.fillStyle = '#0a5c8f';
        ctx.fillRect(0, h - 34, w, 34);
        ctx.fillStyle = '#e8f4ff';
        ctx.font = `500 17px ${MONO}`;
        ctx.textAlign = 'left';
        ctx.fillText('⎇ main   ✓ 0  ⚠ 0', 16, h - 11);
        ctx.textAlign = 'right';
        ctx.fillText('Ln 12, Col 8   Spaces: 2   UTF-8   JavaScript', w - 16, h - 11);
    });
}

/** A terminal window (portrait). */
export function createTerminalTexture(aspect = 9 / 16) {
    const lh = 960;
    const lw = Math.round(lh * aspect);
    const lines = [
        ['$ whoami', C.cyan],
        [PROFILE.name, '#ffffff'],
        ['', C.plain],
        ['$ cat role.txt', C.cyan],
        ['Associate Software', C.plain],
        ['Engineer', C.plain],
        ['', C.plain],
        ['$ ls skills/', C.cyan],
        ['python    llm', C.str],
        ['genai     mumps', C.str],
        ['js        three', C.str],
        ['', C.plain],
        ['$ open tools/', C.cyan],
        ['→ 8 utilities', C.fn],
        ['→ 11 coming soon', C.fn],
        ['', C.plain],
        ['$ _', C.cyan],
    ];
    return makeCanvasTexture(lw, lh, 2, (ctx, w, h) => {
        ctx.fillStyle = '#0b0f14';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#151b24';
        ctx.fillRect(0, 0, w, 56);
        [['#ff5f56', 26], ['#ffbd2e', 50], ['#27c93f', 74]].forEach(([col, x]) => {
            ctx.fillStyle = col;
            ctx.beginPath(); ctx.arc(x, 28, 7, 0, Math.PI * 2); ctx.fill();
        });
        ctx.fillStyle = C.dim;
        ctx.font = `500 18px ${MONO}`;
        ctx.textAlign = 'right';
        ctx.fillText('zsh', w - 20, 34);
        ctx.textAlign = 'left';
        const size = Math.max(20, Math.min(30, Math.floor(w / 15)));
        ctx.font = `400 ${size}px ${MONO}`;
        lines.forEach(([text, col], i) => {
            ctx.fillStyle = col;
            ctx.fillText(text, 24, 110 + i * (size + 14));
        });
    });
}
