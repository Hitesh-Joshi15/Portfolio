export function retargetAvatarClip(clip, boneMap) {
    const tracks = [];
    for (const track of clip.tracks) {
        const dotIndex = track.name.indexOf('.');
        if (dotIndex === -1) {
            tracks.push(track);
            continue;
        }
        const baseName = track.name.substring(0, dotIndex).replace(/^mixamorig[:\.]?/i, '');
        const property = track.name.substring(dotIndex);
        const candidates = [baseName, baseName.replace('Left', 'Left_'), baseName.replace('Right', 'Right_')];
        const target = candidates.map(name => boneMap[name.toLowerCase()]).find(Boolean);
        if (!target) continue;
        const mapped = track.clone();
        mapped.name = target + property;
        if (property === '.position') {
            for (let index = 0; index < mapped.values.length; index++) mapped.values[index] *= 0.01;
            if (baseName.toLowerCase() === 'hips' && mapped.values.length >= 3) {
                const startZ = mapped.values[2];
                for (let index = 0; index < mapped.values.length; index += 3) mapped.values[index + 2] = startZ;
            }
        }
        tracks.push(mapped);
    }
    return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}