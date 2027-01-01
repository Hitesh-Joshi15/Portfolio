// ===================================
// WORLD — BED PILLOWS
// bed.glb is one fused mesh. This cuts the four pillows out as separate meshes
// (so they can be picked up and thrown) and records simple collision boxes for
// what is left of the bed (headboard, mattress, base, nightstands), so things
// that land on the bed rest on the mattress instead of on a box around the lot.
// Runs on the raw GLB scene, after splitBedLamps, in the model's own units.
// ===================================

import { triangleComponents, splitTriangles } from './meshSplit.js';

const THREE = window.THREE;

function isPillow(b, tris) {
    const size = b.max.clone().sub(b.min);
    return tris > 150 && tris < 600 &&
        size.x < 0.14 && size.y < 0.14 && size.z > 0.15 && size.z < 0.3 &&
        b.min.x > -0.29 && b.max.x < -0.1 && b.min.y > -0.09 && b.max.y < 0.06;
}

/** Cuts the pillows out of the bed mesh and stores the leftover collision boxes on `root`. */
export function splitBedPillows(root) {
    root.updateMatrixWorld(true);
    let bed = null;
    root.traverse((o) => {
        if (o.isMesh && (!bed || o.geometry.attributes.position.count > bed.geometry.attributes.position.count)) bed = o;
    });
    if (!bed) return;

    const { comp, bounds } = triangleComponents(bed);
    const counts = new Map();
    for (const id of comp) counts.set(id, (counts.get(id) || 0) + 1);

    const pillowOf = new Map();
    const boxes = [];
    for (const [id, b] of bounds) {
        const tris = counts.get(id) || 0;
        if (isPillow(b, tris)) pillowOf.set(id, pillowOf.size);
        else if (tris >= 40) boxes.push([b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]); // plain numbers survive clone()
    }
    if (!pillowOf.size) return;

    const buckets = splitTriangles(bed, (t) => (pillowOf.has(comp[t]) ? pillowOf.get(comp[t]) : null));
    const parent = bed.parent;
    const materials = Array.isArray(bed.material) ? bed.material : [bed.material];
    for (const [i, geo] of buckets) {
        const pillow = new THREE.Mesh(geo, materials[0]);
        pillow.name = `bedPillow${i}`;
        pillow.position.copy(bed.position);
        pillow.quaternion.copy(bed.quaternion);
        pillow.scale.copy(bed.scale);
        parent.add(pillow);
    }

    bed.userData.fusedBed = true;
    const marker = new THREE.Object3D();
    marker.name = 'bedBoxes';
    marker.userData.bedBoxes = boxes;
    root.add(marker);
}
