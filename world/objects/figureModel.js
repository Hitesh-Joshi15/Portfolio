// ===================================
// WORLD — FIGURE MODELS
// Tidies a downloaded figurine before the room places it: some Sketchfab models use
// KHR_materials_unlit, which three.js loads as a flat MeshBasicMaterial that ignores the
// room's lights (it would glow with the light off). Those are swapped for a lit material that
// keeps the same texture and colour. The geometry and textures themselves are never edited.
// ===================================

const THREE = window.THREE;

function lit(m, skinned) {
    if (!m || !m.isMeshBasicMaterial) return m;
    const next = new THREE.MeshStandardMaterial({
        name: m.name,
        map: m.map,
        color: m.color,
        vertexColors: m.vertexColors,
        transparent: m.transparent,
        opacity: m.opacity,
        alphaTest: m.alphaTest,
        side: m.side,
        roughness: 0.85,
        metalness: 0,
    });
    if (skinned) next.skinning = true; // three r128 still needs this flag on skinned meshes
    m.dispose();
    return next;
}

/**
 * @param {THREE.Object3D} root   the raw GLB scene
 */
export function prepareFigure(root) {
    root.traverse((o) => {
        if (!o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const skinned = !!o.isSkinnedMesh;
        o.material = Array.isArray(o.material) ? mats.map((m) => lit(m, skinned)) : lit(mats[0], skinned);
    });
}
