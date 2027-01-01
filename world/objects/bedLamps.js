// ===================================
// WORLD — BEDSIDE LAMPS
// bed.glb has the two nightstand lamps fused into the bed mesh. This pulls each
// lampshade out into its own mesh (so it can glow) and adds a warm point light
// plus an invisible click box per lamp. Runs on the raw GLB scene, before the
// loader scales/places it, so everything is in the model's own units.
// ===================================

import { triangleComponents, splitTriangles } from './meshSplit.js';

const THREE = window.THREE;

const LAMP_GLOW = 0xffcf8f;
const LAMP_LIGHT = 0xffbf73;

function lampPiece(b) {
    const size = b.max.clone().sub(b.min);
    const smallEnough = size.x < 0.1 && size.z < 0.1 && size.y < 0.3;
    const abovePedestal = b.min.y > -0.06 && b.max.y < 0.22;
    const inLampColumn = b.min.x > -0.21 && b.max.x < -0.09;
    return smallEnough && abovePedestal && inLampColumn;
}

/** Splits the lampshades out of the bed mesh; returns the lamp hit-boxes (userData.lamp). */
export function splitBedLamps(root) {
    root.updateMatrixWorld(true);
    let bed = null;
    root.traverse((o) => {
        if (o.isMesh && (!bed || o.geometry.attributes.position.count > bed.geometry.attributes.position.count)) bed = o;
    });
    if (!bed) return [];

    const { comp, bounds } = triangleComponents(bed);
    const lamps = []; // [{ all: Box3, shade: Box3 }] keyed by lamp column position
    const lampOfComp = new Map();
    for (const [id, b] of bounds) {
        if (!lampPiece(b)) continue;
        const zc = (b.min.z + b.max.z) / 2;
        let lamp = lamps.find((l) => Math.abs(l.z - zc) < 0.08);
        if (!lamp) {
            lamp = { z: zc, all: new THREE.Box3(), shade: new THREE.Box3() };
            lamps.push(lamp);
        }
        lamp.all.min.min(b.min); lamp.all.max.max(b.max);
        const isShade = b.min.y >= 0.06;
        if (isShade) { lamp.shade.min.min(b.min); lamp.shade.max.max(b.max); }
        lampOfComp.set(id, { lamp, isShade });
    }
    if (!lamps.length) return [];

    const buckets = splitTriangles(bed, (t) => {
        const info = lampOfComp.get(comp[t]);
        return info && info.isShade ? lamps.indexOf(info.lamp) : null;
    });

    const parent = bed.parent;
    const hits = [];
    lamps.forEach((lamp, i) => {
        const geo = buckets.get(i);
        if (!geo) return;

        const mat = bed.material.clone();
        mat.map = bed.material.map; // keep the baked texture
        mat.emissiveMap = null;
        mat.metalnessMap = null;
        mat.roughnessMap = null;
        mat.metalness = 0;
        mat.roughness = 0.75;
        mat.emissive = new THREE.Color(0x000000);
        mat.emissiveIntensity = 1;

        const shade = new THREE.Mesh(geo, mat);
        shade.name = `bedLampShade${i}`;
        shade.position.copy(bed.position);
        shade.quaternion.copy(bed.quaternion);
        shade.scale.copy(bed.scale);
        parent.add(shade);

        // Lamp-local box (root space == bed's parent space for this model).
        const centre = lamp.all.getCenter(new THREE.Vector3());
        const size = lamp.all.getSize(new THREE.Vector3());
        const hit = new THREE.Mesh(
            new THREE.BoxGeometry(size.x + 0.08, size.y + 0.08, size.z + 0.08),
            new THREE.MeshBasicMaterial({ visible: false }),
        );
        hit.visible = false; // raycast still works on invisible meshes
        hit.position.copy(centre);

        const light = new THREE.PointLight(LAMP_LIGHT, 0, 3.4, 2);
        light.position.copy(lamp.shade.getCenter(new THREE.Vector3()));

        root.add(hit, light);
        hit.userData.lamp = { shade, light, on: false };
        hits.push(hit);
    });
    return hits;
}

export function setLampState(lamp, on) {
    lamp.on = on;
    lamp.shade.material.emissive.setHex(on ? LAMP_GLOW : 0x000000);
    lamp.shade.material.emissiveIntensity = on ? 1.25 : 0;
    lamp.shade.material.needsUpdate = true;
    lamp.light.intensity = on ? 1.1 : 0;
}
