// ===================================
// WORLD — MESH SPLITTING HELPERS
// Some GLB props are authored as one fused mesh (a bed with its lamps baked in,
// a "ball pack" in a single mesh). These helpers pull individual objects out of
// such a mesh so each one can be lit, clicked or placed on its own.
// ===================================

const THREE = window.THREE;

/**
 * Group a mesh's triangles into connected pieces (vertices that share a position
 * are welded first). Returns, per triangle, the id of its piece, plus each
 * piece's world-space bounds.
 */
export function triangleComponents(mesh, precision = 1e4) {
    mesh.updateWorldMatrix(true, false);
    const geo = mesh.geometry;
    const pos = geo.attributes.position;
    const idx = geo.index;
    const triCount = (idx ? idx.count : pos.count) / 3;
    const vi = (k) => (idx ? idx.getX(k) : k);

    const v = new THREE.Vector3();
    const world = new Float32Array(pos.count * 3);
    const weldOf = new Int32Array(pos.count);
    const weldIds = new Map();
    for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        world[i * 3] = v.x; world[i * 3 + 1] = v.y; world[i * 3 + 2] = v.z;
        const key = `${Math.round(v.x * precision)},${Math.round(v.y * precision)},${Math.round(v.z * precision)}`;
        let id = weldIds.get(key);
        if (id === undefined) { id = weldIds.size; weldIds.set(key, id); }
        weldOf[i] = id;
    }

    const parent = Int32Array.from({ length: weldIds.size }, (_, i) => i);
    const find = (a) => {
        while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; }
        return a;
    };
    const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
    for (let t = 0; t < triCount; t++) {
        const a = weldOf[vi(t * 3)];
        union(a, weldOf[vi(t * 3 + 1)]);
        union(a, weldOf[vi(t * 3 + 2)]);
    }

    const comp = new Int32Array(triCount);
    const bounds = new Map();
    for (let t = 0; t < triCount; t++) {
        const id = find(weldOf[vi(t * 3)]);
        comp[t] = id;
        let b = bounds.get(id);
        if (!b) {
            b = { min: new THREE.Vector3(Infinity, Infinity, Infinity), max: new THREE.Vector3(-Infinity, -Infinity, -Infinity) };
            bounds.set(id, b);
        }
        for (let k = 0; k < 3; k++) {
            const i = vi(t * 3 + k);
            v.set(world[i * 3], world[i * 3 + 1], world[i * 3 + 2]);
            b.min.min(v);
            b.max.max(v);
        }
    }
    return { comp, bounds };
}

/**
 * Move triangles out of `mesh`. `classify(triIndex, worldCentroid)` returns a
 * bucket key (the triangle moves into that bucket) or null (it stays).
 * `mesh.geometry` is replaced by the remainder; the buckets come back as
 * non-indexed geometries in the mesh's LOCAL space, keyed by bucket.
 */
export function splitTriangles(mesh, classify) {
    mesh.updateWorldMatrix(true, false);
    const geo = mesh.geometry;
    const pos = geo.attributes.position;
    const idx = geo.index;
    const triCount = (idx ? idx.count : pos.count) / 3;
    const vi = (k) => (idx ? idx.getX(k) : k);
    const names = Object.keys(geo.attributes);

    const newBucket = () => Object.fromEntries(names.map((n) => [n, []]));
    const keep = newBucket();
    const buckets = new Map();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const ctr = new THREE.Vector3();

    for (let t = 0; t < triCount; t++) {
        const i0 = vi(t * 3), i1 = vi(t * 3 + 1), i2 = vi(t * 3 + 2);
        a.fromBufferAttribute(pos, i0);
        b.fromBufferAttribute(pos, i1);
        c.fromBufferAttribute(pos, i2);
        ctr.copy(a).add(b).add(c).multiplyScalar(1 / 3).applyMatrix4(mesh.matrixWorld);
        const key = classify(t, ctr);
        let dst = keep;
        if (key !== null && key !== undefined) {
            dst = buckets.get(key);
            if (!dst) { dst = newBucket(); buckets.set(key, dst); }
        }
        for (const n of names) {
            const attr = geo.attributes[n];
            for (const i of [i0, i1, i2]) {
                dst[n].push(attr.getX(i));
                if (attr.itemSize > 1) dst[n].push(attr.getY(i));
                if (attr.itemSize > 2) dst[n].push(attr.getZ(i));
                if (attr.itemSize > 3) dst[n].push(attr.getW(i));
            }
        }
    }

    const build = (data) => {
        const g = new THREE.BufferGeometry();
        for (const n of names) {
            const src = geo.attributes[n];
            g.setAttribute(n, new THREE.Float32BufferAttribute(data[n], src.itemSize));
        }
        return g;
    };

    const out = new Map();
    for (const [key, data] of buckets) out.set(key, build(data));
    mesh.geometry = build(keep);
    geo.dispose();
    return out;
}
