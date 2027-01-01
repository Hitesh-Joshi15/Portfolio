// ===================================
// WORLD — ROOM DECOR
// Two small pieces built in code (no downloads): the floor rug and the desk lamp.
// Uses the global THREE (r128) already loaded by index.html.
// ===================================

const THREE = window.THREE;

// ---------------------------------------------------------------------
// Rug
// ---------------------------------------------------------------------

/** A woven-looking rug texture: navy field, teal and amber borders, a lattice and a centre medallion. */
function drawRugTexture(aspect) {
    const H = 640;
    const W = Math.round(H * aspect);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');

    const navy = '#1a2747', deep = '#121c36', teal = '#2a8f8f', amber = '#e0a43a', cream = '#efe3c7', rust = '#b4533a';
    g.fillStyle = navy;
    g.fillRect(0, 0, W, H);

    // Border bands, drawn inward from the edge.
    const band = (inset, width, color) => {
        g.fillStyle = color;
        g.fillRect(inset, inset, W - 2 * inset, H - 2 * inset);
        g.fillStyle = navy;
        g.fillRect(inset + width, inset + width, W - 2 * (inset + width), H - 2 * (inset + width));
    };
    g.fillStyle = teal;
    g.fillRect(0, 0, W, H);
    g.fillStyle = deep;
    g.fillRect(16, 16, W - 32, H - 32);
    band(30, 8, amber);
    band(52, 22, teal);
    band(82, 6, cream);
    g.fillStyle = navy;
    g.fillRect(88, 88, W - 176, H - 176);

    // Repeating motif in the teal band.
    g.fillStyle = cream;
    for (let x = 64; x < W - 64; x += 44) {
        for (const y of [63, H - 63]) {
            g.beginPath();
            g.moveTo(x, y - 7); g.lineTo(x + 7, y); g.lineTo(x, y + 7); g.lineTo(x - 7, y);
            g.closePath();
            g.fill();
        }
    }
    for (let y = 64; y < H - 64; y += 44) {
        for (const x of [63, W - 63]) {
            g.beginPath();
            g.moveTo(x, y - 7); g.lineTo(x + 7, y); g.lineTo(x, y + 7); g.lineTo(x - 7, y);
            g.closePath();
            g.fill();
        }
    }

    // Lattice in the field.
    g.save();
    g.beginPath();
    g.rect(92, 92, W - 184, H - 184);
    g.clip();
    g.strokeStyle = 'rgba(224,164,58,0.38)';
    g.lineWidth = 3;
    const step = 64;
    for (let k = -H; k < W + H; k += step) {
        g.beginPath(); g.moveTo(k, 0); g.lineTo(k + H, H); g.stroke();
        g.beginPath(); g.moveTo(k, H); g.lineTo(k + H, 0); g.stroke();
    }
    g.restore();

    // Centre medallion.
    const cx = W / 2, cy = H / 2;
    const diamond = (rx, ry, color) => {
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(cx, cy - ry); g.lineTo(cx + rx, cy); g.lineTo(cx, cy + ry); g.lineTo(cx - rx, cy);
        g.closePath();
        g.fill();
    };
    diamond(190, 150, deep);
    diamond(170, 132, amber);
    diamond(158, 122, navy);
    diamond(120, 92, teal);
    diamond(100, 76, cream);
    diamond(66, 50, rust);
    diamond(30, 23, amber);

    // Light wear so it doesn't look printed.
    const img = g.getImageData(0, 0, W, H);
    for (let i = 0; i < img.data.length; i += 4) {
        const n = (Math.random() - 0.5) * 16;
        img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
        img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
        img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + n));
    }
    g.putImageData(img, 0, 0);
    return c;
}

/** The floor rug: a thin slab with the woven pattern on top and a fringe at both short ends. */
export function buildRug({ x, z, width, depth, rotationY = 0 }) {
    const group = new THREE.Group();
    group.name = 'roomRug';
    const thick = 0.012;

    const tex = new THREE.CanvasTexture(drawRugTexture(width / depth));
    if ('sRGBEncoding' in THREE) tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 8;
    const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
    const side = new THREE.MeshStandardMaterial({ color: 0x141d36, roughness: 1, metalness: 0 });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(width, thick, depth), [side, side, top, side, side, side]);
    slab.position.y = thick / 2;
    group.add(slab);

    // Fringe: a row of thin cream strands off each short end.
    const fringe = new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 1, metalness: 0 });
    const strands = Math.round(depth / 0.045);
    const geo = new THREE.BoxGeometry(0.07, 0.004, 0.012);
    for (const sx of [-1, 1]) {
        for (let i = 0; i < strands; i++) {
            const s = new THREE.Mesh(geo, fringe);
            s.position.set(sx * (width / 2 + 0.03), 0.003, -depth / 2 + (i + 0.5) * (depth / strands));
            group.add(s);
        }
    }

    group.position.set(x, 0, z);
    group.rotation.y = rotationY;
    return group;
}

// ---------------------------------------------------------------------
// Desk lamp
// ---------------------------------------------------------------------

const LAMP_WARM = 0xffc98a;

function rod(a, b, radius, material) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 10), material);
    m.position.copy(a).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return m;
}

/**
 * A small articulated desk lamp standing on the desk (origin = the centre of its base on the
 * desktop, head pointing along +X before `rotationY`). Starts OFF; setDeskLamp() switches it.
 * Returns the group; `userData.lamp` holds what setDeskLamp needs.
 */
export function buildDeskLamp({ rotationY = 0 } = {}) {
    const group = new THREE.Group();
    group.name = 'deskLamp';

    const metal = new THREE.MeshStandardMaterial({ color: 0x23252d, roughness: 0.45, metalness: 0.65 });
    const shadeOut = new THREE.MeshStandardMaterial({ color: 0xd9d4c8, roughness: 0.5, metalness: 0.25 });
    const shadeIn = new THREE.MeshBasicMaterial({ color: 0x8c8676, side: THREE.BackSide, toneMapped: false });
    const bulb = new THREE.MeshBasicMaterial({ color: 0xb9b3a2, toneMapped: false });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.068, 0.016, 28), metal);
    base.position.y = 0.008;
    group.add(base);

    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    const foot = v(0, 0.014, 0);
    const elbow = v(-0.035, 0.2, 0);
    const wrist = v(0.085, 0.262, 0);
    group.add(rod(foot, elbow, 0.0055, metal), rod(elbow, wrist, 0.0055, metal));
    for (const p of [foot, elbow, wrist]) {
        const j = new THREE.Mesh(new THREE.SphereGeometry(0.0095, 12, 10), metal);
        j.position.copy(p);
        group.add(j);
    }

    // Cone shade: narrow end at the wrist, opening down and forward.
    const dir = v(0.55, -0.83, 0).normalize();
    const shade = new THREE.Group();
    const cone = new THREE.CylinderGeometry(0.018, 0.062, 0.085, 28, 1, true);
    shade.add(new THREE.Mesh(cone, shadeOut), new THREE.Mesh(cone, shadeIn));
    shade.position.copy(wrist).addScaledVector(dir, 0.035);
    shade.quaternion.setFromUnitVectors(v(0, -1, 0), dir);
    group.add(shade);

    const bulbMesh = new THREE.Mesh(new THREE.SphereGeometry(0.02, 16, 12), bulb);
    bulbMesh.position.copy(wrist).addScaledVector(dir, 0.028);
    group.add(bulbMesh);

    const light = new THREE.PointLight(LAMP_WARM, 0, 2.6, 2);
    light.position.copy(wrist).addScaledVector(dir, 0.07);
    group.add(light);

    // An invisible, slightly generous box so the lamp is easy to click.
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.34, 0.2), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.set(0.03, 0.17, 0);
    hit.name = 'deskLampHit';
    group.add(hit);

    group.rotation.y = rotationY;
    group.userData.lamp = { on: false, light, bulb, shadeIn };
    return group;
}

export function setDeskLamp(group, on) {
    const l = group.userData.lamp;
    if (!l) return false;
    l.on = !!on;
    l.light.intensity = l.on ? 0.9 : 0;
    l.bulb.color.setHex(l.on ? 0xfff1c9 : 0xb9b3a2);
    l.shadeIn.color.setHex(l.on ? 0xffd592 : 0x8c8676);
    return l.on;
}
