// ===================================
// WORLD — SPORTS BALLS
// balls.glb is a "ball pack": six balls fused in one mesh and modelled at
// arbitrary relative sizes. This splits the pack into individual balls, each
// centred on its own origin so the loader can scale it to a real-world size.
// ===================================

import { splitTriangles } from './meshSplit.js';

const THREE = window.THREE;

// Centre / radius of each ball inside the pack (model units, measured from the GLB).
const PACK = {
    soccer:     { c: [0.09, 0.98, -1.74], r: 0.965 },
    basketball: { c: [-1.05, 0.99, 0.0],  r: 1.0 },
    football:   { c: [1.05, 0.71, -0.27], r: 0.78 },
    baseball:   { c: [1.70, 0.42, 0.74],  r: 0.41 },
    tennis:     { c: [0.0, 0.45, 0.95],   r: 0.42 },
    cricket:    { c: [-0.83, 0.44, 1.38], r: 0.42 },
};

// Real-world diameter (longest dimension) in metres. Balls are scaled by their
// measured radius (see ballRadius), so stray pack geometry can't skew the size.
// Tennis and cricket balls are the same size in real life (about 7 cm).
export const BALL_SIZE = {
    soccer: 0.22,
    basketball: 0.24,
    football: 0.28,
    baseball: 0.075,
    tennis: 0.07,
    cricket: 0.07,
};

/**
 * The radius of a split ball (model units), from the distances of its vertices
 * to its origin. `pct` picks the percentile: 0.5 (the median) suits round balls
 * and ignores stray triangles; ~0.97 gives the half-length of an oval football.
 */
export function ballRadius(group, pct = 0.5) {
    const d = [];
    const v = new THREE.Vector3();
    group.traverse((o) => {
        if (!o.isMesh) return;
        const pos = o.geometry.attributes.position;
        const step = Math.max(1, Math.floor(pos.count / 4000));
        for (let i = 0; i < pos.count; i += step) d.push(v.fromBufferAttribute(pos, i).length());
    });
    if (!d.length) return 1;
    d.sort((a, b) => a - b);
    return d[Math.min(d.length - 1, Math.floor(d.length * pct))] || 1;
}

/** Returns { soccer: Group, basketball: Group, ... } built from the raw GLB scene. */
export function splitBalls(root) {
    root.updateMatrixWorld(true);
    const groups = Object.fromEntries(Object.keys(PACK).map((k) => [k, new THREE.Group()]));
    const centres = Object.fromEntries(Object.entries(PACK).map(([k, p]) => [k, new THREE.Vector3(...p.c)]));

    const meshes = [];
    root.traverse((o) => { if (o.isMesh) meshes.push(o); });

    for (const mesh of meshes) {
        const buckets = splitTriangles(mesh, (_t, ctr) => {
            let best = null;
            let bestScore = Infinity;
            for (const [name, p] of Object.entries(PACK)) {
                const score = ctr.distanceTo(centres[name]) / p.r; // < 1 inside the ball, ~1 on its skin
                if (score < bestScore) { bestScore = score; best = name; }
            }
            return best;
        });
        for (const [name, geo] of buckets) {
            geo.applyMatrix4(mesh.matrixWorld);
            geo.translate(-centres[name].x, -centres[name].y, -centres[name].z);
            groups[name].add(new THREE.Mesh(geo, mesh.material));
        }
    }
    return groups;
}
