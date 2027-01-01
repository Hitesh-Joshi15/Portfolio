// ===================================
// WORLD — SHELF BOOKS
// Fills the bookshelves with rows of upright books and flat stacks, all made
// from the single book.glb (288 vertices). Every row / stack is merged into two
// plain meshes (coloured covers + pages), so a whole shelf costs two draw calls,
// and bounding boxes / raycasts stay exact for the room editor.
// Layout comes from SHELF_BOOKS in config/models.js.
// ===================================

const THREE = window.THREE;

const PALETTE = [
    0x1f3a5f, 0x7a1f2b, 0x2e5e3a, 0xc9a227, 0x1f7a7a, 0x2b2b30,
    0xe8dcc0, 0x5a2a5e, 0xa0461e, 0x4f86c6, 0x6b6b2a, 0xd0644f,
];
const COVER_MATERIAL = 'Architexture'; // the rest of book.glb is the page block

// Model axes once normalised: x = page width (spine at -x), y = thickness, z = height.
// These bases turn a book upright (height up, spine facing +Z) or flat (spine +Z).
const UPRIGHT = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0));
const FLAT = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0));

let materials = null;
function getMaterials() {
    if (!materials) {
        materials = {
            cover: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.6, metalness: 0 }),
            pages: new THREE.MeshStandardMaterial({ color: 0xf1e9d6, roughness: 0.9, metalness: 0 }),
        };
    }
    return materials;
}

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Bake book.glb into a unit book (height 1, centred) split into cover and pages. */
function unitBook(raw) {
    raw.updateMatrixWorld(true);
    const parts = { cover: [], pages: [] };
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    raw.traverse((o) => {
        if (!o.isMesh) return;
        const g = o.geometry;
        const pos = g.attributes.position;
        const nrm = g.attributes.normal;
        const nm = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
        const p = [];
        const n = [];
        for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            p.push(v.x, v.y, v.z);
            box.expandByPoint(v);
            if (nrm) {
                v.fromBufferAttribute(nrm, i).applyMatrix3(nm).normalize();
                n.push(v.x, v.y, v.z);
            } else {
                n.push(0, 1, 0);
            }
        }
        const idx = g.index ? Array.from(g.index.array) : [...Array(pos.count).keys()];
        const mat = Array.isArray(o.material) ? o.material[0] : o.material;
        parts[mat && mat.name === COVER_MATERIAL ? 'cover' : 'pages'].push({ p, n, idx });
    });
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const k = 1 / (size.z || 1);
    for (const list of Object.values(parts)) {
        for (const part of list) {
            for (let i = 0; i < part.p.length; i += 3) {
                part.p[i] = (part.p[i] - c.x) * k;
                part.p[i + 1] = (part.p[i + 1] - c.y) * k;
                part.p[i + 2] = (part.p[i + 2] - c.z) * k;
            }
        }
    }
    return { parts, width: size.x * k, thick: size.y * k };
}

/** Books of one entry: [{ basis, h, t, x, y, z, yaw }], positions are book centres. */
function layout(entry, unit, rnd) {
    const books = [];
    if (entry.stack) {
        const [min, max] = entry.size || [0.2, 0.24];
        const sizes = Array.from({ length: entry.count || 3 }, () => min + rnd() * (max - min)).sort((a, b) => b - a);
        let y = 0;
        for (const h of sizes) {
            const t = 0.022 + rnd() * 0.023;
            books.push({
                basis: FLAT, h, t,
                x: (rnd() - 0.5) * 0.012, y: y + t / 2, z: -(unit.width * h) / 2 + (rnd() - 0.5) * 0.012,
                yaw: (rnd() - 0.5) * 0.25,
            });
            y += t;
        }
        return books;
    }
    const [min, max] = entry.height || [0.2, 0.26];
    const length = entry.length || 0.3;
    let x = 0;
    for (;;) {
        const t = 0.02 + rnd() * 0.035;
        if (x + t > length) break;
        const h = min + rnd() * (max - min);
        books.push({
            basis: UPRIGHT, h, t,
            x: x + t / 2, y: h / 2, z: -(unit.width * h) / 2 - rnd() * 0.006,
            yaw: (rnd() - 0.5) * 0.04,
        });
        x += t + 0.002 + rnd() * 0.003;
    }
    return books;
}

function mergePart(list, books, unit, colours) {
    const pos = [];
    const nrm = [];
    const col = colours ? [] : null;
    const idx = [];
    const m = new THREE.Matrix4();
    const nm = new THREE.Matrix3();
    const yaw = new THREE.Matrix4();
    const scale = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const tint = new THREE.Color();
    books.forEach((b, bi) => {
        scale.makeScale(b.h, b.t / unit.thick, b.h);
        yaw.makeRotationY(b.yaw);
        m.makeTranslation(b.x, b.y, b.z).multiply(yaw).multiply(b.basis).multiply(scale);
        nm.getNormalMatrix(m);
        if (colours) tint.setHex(colours[bi]).convertSRGBToLinear(); // renderer outputs sRGB
        for (const part of list) {
            const base = pos.length / 3;
            for (let i = 0; i < part.p.length; i += 3) {
                v.set(part.p[i], part.p[i + 1], part.p[i + 2]).applyMatrix4(m);
                pos.push(v.x, v.y, v.z);
                v.set(part.n[i], part.n[i + 1], part.n[i + 2]).applyMatrix3(nm).normalize();
                nrm.push(v.x, v.y, v.z);
                if (col) col.push(tint.r, tint.g, tint.b);
            }
            for (const i of part.idx) idx.push(base + i);
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
}

/**
 * Build one group per SHELF_BOOKS entry from book.glb's raw scene. Each group's
 * origin is its footprint centre at floor level, so x/z/groundY place it exactly
 * the way AssetLoader places a model (and the room editor exports it back).
 */
export function createShelfBooks(raw, entries) {
    const unit = unitBook(raw);
    const mats = getMaterials();
    return entries.map((entry, i) => {
        const rnd = mulberry32(entry.seed ?? i + 1);
        const books = layout(entry, unit, rnd);
        let last = -1;
        const colours = books.map(() => {
            let c;
            do { c = Math.floor(rnd() * PALETTE.length); } while (c === last && PALETTE.length > 1);
            last = c;
            return PALETTE[c];
        });
        const group = new THREE.Group();
        const geos = [
            [mergePart(unit.parts.cover, books, unit, colours), mats.cover],
            [mergePart(unit.parts.pages, books, unit, null), mats.pages],
        ];
        const box = new THREE.Box3();
        for (const [g] of geos) {
            g.computeBoundingBox();
            box.union(g.boundingBox);
        }
        const cx = (box.min.x + box.max.x) / 2;
        const cz = (box.min.z + box.max.z) / 2;
        for (const [g, mat] of geos) {
            g.translate(-cx, -box.min.y, -cz);
            g.computeBoundingSphere();
            group.add(new THREE.Mesh(g, mat));
        }
        group.name = `shelfBooks${i}`;
        group.position.set(entry.x || 0, entry.groundY || 0, entry.z || 0);
        group.rotation.y = entry.rotationY || 0;
        group.scale.set(entry.scaleX || 1, entry.scaleY || 1, entry.scaleZ || 1);
        group.userData.entry = { ...entry, id: `SHELF_BOOKS[${i}]` };
        return group;
    });
}
