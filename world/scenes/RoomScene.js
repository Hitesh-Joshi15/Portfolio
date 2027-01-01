// ===================================
// WORLD — ROOM SCENE (Slice 3)
// Builds the real room: tiled floor, lavender + white walls with LED cove,
// night-sky dome + moon + tube light, and the desk area loaded from the models
// manifest. Everything lives under one group for easy disposal. Model
// placement numbers come from config/models.js and are meant to be tuned.
// ===================================

import { COLORS } from '../config/theme.js';
import { ROOM, DESK, OPENING, TV_UNIT } from '../config/layout.js';
import { MODELS, TEXTURES, PROPS, EXTRAS, SHELF_BOOKS, POSTERS, FRAME_PHOTOS, FIGURE_SHELVES, FIGURINES, RUG, DESK_LAMP } from '../config/models.js';
import { OUTSIDE_WORK } from '../config/profile.js';
import { State } from '../core/StateMachine.js';
import { applyScreenTexture } from '../objects/DeskScreens.js';
import { splitBedLamps, setLampState } from '../objects/bedLamps.js';
import { splitBedPillows } from '../objects/bedPillows.js';
import { splitBalls, BALL_SIZE, ballRadius } from '../objects/ballPack.js';
import { createShelfBooks } from '../objects/shelfBooks.js';
import { prepareFigure } from '../objects/figureModel.js';
import { BallPhysics } from '../objects/BallPhysics.js';
import { CubePuzzle, MugSteam, buildPoster, buildFramePhoto, drawPosterPlaceholder, thud, addLedGlow, powerBlip, setPosterLight, tickPosterLights } from '../objects/roomFx.js';
import { buildRug, buildDeskLamp, setDeskLamp } from '../objects/roomDecor.js';
import { MovableChair } from '../objects/chairRig.js';
import { DesktopApp } from '../screens/DesktopApp.js';
import { ChatApp } from '../screens/ChatApp.js';
import { ProjectsApp } from '../screens/ProjectsApp.js';
import { TvArcade } from '../screens/TvArcade.js';
import { panelFor } from '../screens/portfolioData.js';
import { openLink } from '../screens/CanvasScreen.js';

const THREE = window.THREE;

// Lighting levels. ONE main light (the wall tube) lights the room. With it off the
// only light is a faint cool glow from the painted stars + moon (a diffuse
// hemisphere light, so it never makes shiny hot-spots), plus the LED strips.
// Open curtains let the outside in: daylight by day, a little moonlight at night.
const LIGHT = {
    tube: 1.0,          // main point light
    fillOn: 0.42,       // soft bounce (ambient) while the main light is on
    glowDark: 0.1,      // star/moon glow when the room is dark
    glowLit: 0.04,      // ...and while the main light is on
    dayOutside: 0.55,   // daylight through fully open curtains
    nightOutside: 0.06, // night sky through fully open curtains
};

// What the shelf books open (SHELF_BOOKS[].topic).
const TOPIC_LABEL = {
    skills: 'Skills',
    experience: 'Experience',
    projects: 'Projects',
    education: 'Education',
    credentials: 'Certificates',
};

// Props that balls fly past rather than bounce off (outside, or up by the ceiling).
const NO_COLLIDE = new Set(['EXTRAS.balcony', 'EXTRAS.balconyLight', 'EXTRAS.ceilingFan', 'EXTRAS.ac']);

// Loose props: hold one to pick it up and throw it; "Tidy up" puts everything back.
//   mass (kg) sets how hard a kick sends it; flat props lie down once picked up;
//   snd is the radius used for the landing sound (over 0.08 = a soft thump, else a tick);
//   kick: a plain click tosses it (the others keep their own click: steam, awards, skills).
const LOOSE = {
    pillow: { mass: 0.35, e: 0.15, flat: true, snd: 0.1, kick: true },
    shuttle: { mass: 0.006, e: 0.3, snd: 0.03, kick: true, nudge: true },
    plant: { mass: 1.4, e: 0.15, snd: 0.1, kick: true },
    bat: { mass: 1.0, e: 0.2, flat: true, snd: 0.07, kick: true },
    mug: { mass: 0.3, e: 0.2, snd: 0.06 },
    cube: { mass: 0.1, e: 0.25, snd: 0.04 },
    trophy: { mass: 0.8, e: 0.15, snd: 0.07 },
    book: { mass: 0.5, e: 0.2, flat: true, snd: 0.06 },
    figure: { mass: 0.3, e: 0.2, snd: 0.04 },
};
const HOLD_HINT = ' · hold to pick up';
const _chairBox = new THREE.Box3();

// The wall tube (left wall, high up near the ceiling); its point light sits just
// in front of it so the light comes from where the fixture is.
const TUBE = { x: -4.9, y: 3.3, z: 0, length: 1.8 };

// Prop entries that need their raw scene edited before placement.
const PREPARE = {
    bed: (root) => {
        const hits = splitBedLamps(root);
        splitBedPillows(root);
        return hits;
    },
};

/** Recolour a placed model. Materials are cloned first so copies stay independent;
 *  `onlyMaterial` limits it to one material name (e.g. a book's cover, not its pages).
 *  The room has no environment map, so a fully metallic part would render almost
 *  black; tinted metal is eased to a satin finish so its colour reads. */
function tintModel(group, color, onlyMaterial, flat) {
    group.traverse((o) => {
        if (!o.isMesh) return;
        const single = !Array.isArray(o.material);
        const mats = (single ? [o.material] : o.material).map((m) => {
            if (!m || !m.color || (onlyMaterial && m.name !== onlyMaterial)) return m;
            const own = m.clone();
            own.color.setHex(color).convertSRGBToLinear(); // renderer outputs sRGB
            if (flat) own.map = null;                      // painted texture -> the plain colour
            if (own.metalness > 0.6) {
                own.metalness = 0.6;
                own.roughness = Math.max(own.roughness ?? 0, 0.3);
            }
            return own;
        });
        o.material = single ? mats[0] : mats;
    });
}

// Sports corner (front-right corner: +X and +Z walls). Ball spots are
// [ball, x, z, on] where `on` is 'crate' (floor of the crate) or 'shelf'.
const SPORTS = {
    crate: { x: ROOM.width / 2 - 0.25, z: 4.4 },   // long side against the right wall
    shelf: { y: 1.05, length: 1.1, depth: 0.26 },  // along the front wall, flush in the corner
    balls: [
        ['basketball', 4.76, 4.41, 'crate'], ['soccer', 4.74, 4.12, 'crate'], ['football', 4.73, 4.67, 'crate'],
        ['baseball', 4.04, 4.86, 'shelf'],
        ['tennis', 4.37, 4.92, 'shelf'], ['tennis', 4.33, 4.83, 'shelf'], ['tennis', 4.41, 4.83, 'shelf'],
        ['cricket', 4.62, 4.82, 'shelf'], ['cricket', 4.58, 4.91, 'shelf'], ['cricket', 4.66, 4.91, 'shelf'],
    ],
    // Shuttlecocks beside the racket's foot: [x, z, rotationY]
    shuttles: [[4.9, 4.94, 0], [4.82, 4.94, 0.8], [4.86, 4.84, 1.9], [4.78, 4.84, 2.6]],
};

export class RoomScene {
    constructor(scene, loader, interactables, handlers = {}) {
        this.scene = scene;
        this.loader = loader;
        this.interactables = interactables;
        this.handlers = handlers;
        this.group = new THREE.Group();
        this.scene.add(this.group);
        this.deskTopY = DESK.size.h; // fallback until the desk model loads
        this.deskFrontZ = DESK.position.z + DESK.size.d / 2; // fallback
        this.seatedView = null;
        this.tubeLight = null;
        this.tubeOn = true;
        this.starsOn = true;
        this.tubeGlow = [];
        this.lamps = [];
        this.ceilingMat = null;
        this.moonMat = null;
        this.models = {};        // desk models by name (desk, chair, monitor, mug, cube…)
        this.extras = {};        // EXTRAS groups by id ('EXTRAS.bed', 'EXTRAS.trophy1.copies[0]'…)
        this.shelfBooks = [];
        this.screens = {};       // desk screens by id: desktop | projects | chat
        this.computerOn = true;  // the PC: all three desk screens + the tower's fan LEDs
        this.towerGlow = null;   // { mat, intensity } — the tower's RGB fan rings
        this.pcGlow = [];        // every lit part of the PC (fans, keyboard, mouse): { mat, intensity }
        this._screenLevel = 1;   // screen brightness, fades 1 <-> 0 with the power
        this.arcade = null;      // the wall TV's games (TvArcade)
        this.openTv = null;      // (source?) wake the TV, pick a game set and walk up to it
        this.tvScreen = null;    // { center, normal, width, height } of the TV picture
        this.balls = [];
        this.pillows = [];       // pivots of the four bed pillows (cut out of bed.glb)
        this.shuttles = [];      // the shuttlecocks by the racket
        this.figurines = [];     // { obj, cfg } for each figure on the wall shelves (real GLB models)
        this.figureShelves = []; // the two display shelves they stand on
        this.framePhotos = [];   // the photo planes sitting in the picture frames (FRAME_PHOTOS)
        this.posters = [];       // the framed posters, each with a picture light (userData.light)
        this.rug = null;         // the floor rug (RUG)
        this.deskLamp = null;    // the switchable lamp on the desk (DESK_LAMP)
        this.chair = null;       // MovableChair: rolls when pushed, follows the screen you use
        this.chairBoxes = [];    // { mesh, box } — the chair's collision boxes for balls, kept with its pose
        this.physics = null;
        this.cube = null;
        this.steam = null;
        this.steamBody = null;   // the mug's physics body, so the steam follows the cup
        this.steamOffset = new THREE.Vector3();
        this.curtainFrac = 0;    // 0 = closed .. 1 = open
        this.isDay = null;
        this.envManual = false;  // the balcony easter egg overrides the clock
    }

    async build(onProgress) {
        this._buildWalls();
        this._buildLights();

        const M = MODELS;
        const tasks = [
            () => this._buildFloor(),
            () => this._buildCeiling(),
            () => this._loadTubeLight(),
            () => this._loadFloorModel('desk', M.desk),
            () => this._loadFloorModel('chair', { ...M.chair, z: this.deskFrontZ + M.chair.deskGap }),
            () => this._loadDeskModel('server', M.server),
            () => this._loadDeskModel('monitor', M.monitor),
            () => this._loadDeskModel('monitor2', M.monitor2),
            () => this._loadDeskModel('keyboard', M.keyboard),
            () => this._loadDeskModel('mousepad', M.mousepad),
            () => this._loadDeskModel('mouse', M.mouse),
            () => this._loadDeskModel('mug', M.mug),
            () => this._loadDeskModel('cube', M.cube),
            () => this._loadExtras(),
            () => this._buildShelfBooks(),
            () => this._buildSportsCorner(),
            () => this._buildFigurines(),
            () => this._buildRug(),
            () => this._buildInteractions(),
        ];
        await this.loader.runWithProgress(tasks, onProgress);
    }

    // ---- static geometry ----
    _buildWalls() {
        const { width, depth, height } = ROOM;
        const white = new THREE.MeshStandardMaterial({ color: COLORS.wallWhite, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide });
        const lav = new THREE.MeshStandardMaterial({ color: COLORS.wallLavender, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide });

        const mkWall = (w, h, mat, x, y, z, ry) => {
            const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
            m.position.set(x, y, z);
            m.rotation.y = ry;
            this.group.add(m);
        };
        // Back (-Z) = lavender feature wall behind the desk; others off-white.
        mkWall(width, height, lav, 0, height / 2, -depth / 2, 0);
        mkWall(width, height, white, 0, height / 2, depth / 2, Math.PI);
        mkWall(depth, height, white, -width / 2, height / 2, 0, Math.PI / 2);

        // Right (+X) wall has a large opening onto the OUTDOOR balcony:
        // two side panels + a header above the doorway (see OPENING in layout.js).
        const oZ0 = OPENING.z0, oZ1 = OPENING.z1, oTop = OPENING.top;
        mkWall(oZ0 + depth / 2, height, white, width / 2, height / 2, (-depth / 2 + oZ0) / 2, -Math.PI / 2);
        mkWall(depth / 2 - oZ1, height, white, width / 2, height / 2, (oZ1 + depth / 2) / 2, -Math.PI / 2);
        mkWall(oZ1 - oZ0, height - oTop, white, width / 2, (oTop + height) / 2, (oZ0 + oZ1) / 2, -Math.PI / 2);

        this._buildCove();
        this._buildTvUnit();
        this._buildExterior();
        this._buildSlidingDoor();
        this._buildCurtains();
    }

    // Just outside the balcony opening: a plain overhead cover, plus a distant
    // outdoor scene beyond the railing. (The floor is tiled in _buildFloor; the
    // visible ceiling-light fixture is a model placed via EXTRAS.balconyLight.
    // Per user: NO point light here — the balcony reads better unlit.)
    _buildExterior() {
        const { width, height } = ROOM;
        const cz = (OPENING.z0 + OPENING.z1) / 2;
        const bW = OPENING.z1 - OPENING.z0;

        // Plain overhead cover over the balcony (a soft grey).
        const ceil = new THREE.Mesh(
            new THREE.PlaneGeometry(2.3, bW),
            new THREE.MeshStandardMaterial({ color: 0xccd0da, roughness: 0.95, side: THREE.DoubleSide }),
        );
        ceil.rotation.x = Math.PI / 2; // face down onto the balcony
        ceil.position.set(width / 2 + 1.15, height, cz);
        this.group.add(ceil);

        this._buildOutside(cz, bW);
    }

    // Real 360° environment photo (equirectangular) on an inside-out sky dome, so
    // the balcony overlooks a landscape (ground + horizon + sky) instead of floating.
    // Clicking the view outside changes it (mountains, coast, night).
    _buildOutside(cz, bW) {
        const { width, height } = ROOM;
        this.envList = TEXTURES.environments;
        this.envCache = {};
        this.envIndex = 0;

        // Inside-out sphere; starts a plain sky colour, then the photo loads in.
        this.skyMat = new THREE.MeshBasicMaterial({ color: 0x9fc0e0, side: THREE.BackSide, fog: false });
        const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 48, 32), this.skyMat);
        sky.position.set(0, 1.5, 0);              // horizon sits near eye level
        this.group.add(sky);

        // Day or night follows the visitor's clock (?time=day|night overrides).
        this._dayCheckIn = 0;
        this._checkDayNight(true);

        // Invisible catcher out past the railing: one click changes the view.
        const catcher = new THREE.Mesh(
            new THREE.PlaneGeometry(bW + 3, height + 3),
            new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
        );
        catcher.rotation.y = -Math.PI / 2;
        catcher.position.set(width / 2 + 2.6, height / 2, cz);
        this.group.add(catcher);

        this.interactables.register({
            object3D: catcher,
            prompt: 'Click to change the view',
            states: [State.WALKING],
            onClick: () => this._tapOutside(),
            highlight: false,
        });
    }

    async _applyEnv(i) {
        this.envIndex = i;
        const env = this.envList[i];
        let tex = this.envCache[i];
        if (!tex) {
            tex = await this.loader.loadTexture(env.url, { srgb: true, wrap: true, repeat: 1 });
            if (!tex) return;
            this.envCache[i] = tex;
        }
        if (this.envIndex !== i) return;          // a newer choice landed while this one loaded
        tex.offset.x = env.offset || 0;           // horizontal rotation of the panorama
        tex.needsUpdate = true;
        if (!this.skyMat) return;
        this.skyMat.map = tex;
        this.skyMat.color.setHex(0xffffff);       // show the photo unmodified
        this.skyMat.needsUpdate = true;
        this._updateDaylight();
    }

    /** Pick the day or night sky from the local time (6:00–17:59 is day). */
    _checkDayNight(force = false) {
        if (this.envManual || !this.envList) return;
        const q = new URLSearchParams(window.location.search).get('time');
        const h = new Date().getHours();
        const day = q === 'day' ? true : q === 'night' ? false : h >= 6 && h < 18;
        if (!force && day === this.isDay) return;
        this.isDay = day;
        this._applyEnv(day ? (TEXTURES.dayEnvironment ?? 0) : (TEXTURES.nightEnvironment ?? 0));
    }

    _tapOutside() {
        this.envManual = true;                     // the visitor's choice beats the clock
        this._applyEnv((this.envIndex + 1) % this.envList.length);
    }

    /** Outside light through the curtains: none when closed, full when open. */
    _updateDaylight() {
        if (!this.daylight) return;
        const env = this.envList && this.envList[this.envIndex];
        const level = env && env.night ? LIGHT.nightOutside : LIGHT.dayOutside;
        this.daylight.intensity = level * this.curtainFrac;
        this.daylight.visible = this.daylight.intensity > 0.001;
    }

    // Cloth curtains on the room side of the opening; a single click opens/closes.
    _buildCurtains() {
        const cz = (OPENING.z0 + OPENING.z1) / 2;
        const W = OPENING.z1 - OPENING.z0;
        const H = OPENING.top + 0.15;
        const x = ROOM.width / 2 - 0.18;          // just inside the room

        const rodMat = new THREE.MeshStandardMaterial({ color: 0x2a2a30, metalness: 0.7, roughness: 0.3 });
        const clothMat = new THREE.MeshStandardMaterial({ color: 0x6b3f5b, roughness: 0.92, metalness: 0.0, side: THREE.DoubleSide });

        const curtains = new THREE.Group();
        curtains.position.set(x, 0, cz);

        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, W + 0.3, 10), rodMat);
        rod.rotation.x = Math.PI / 2;             // lie along Z
        rod.position.set(0, H, 0);
        curtains.add(rod);

        const panelW = W / 2;
        const panelH = H - 0.05;
        // Pleated (folding) panel: a corrugated plane; scaling its width compresses
        // the folds like a real curtain gathering.
        const mkPanel = () => {
            const geo = new THREE.PlaneGeometry(panelW, panelH, 28, 1);
            const pos = geo.attributes.position;
            const amp = 0.07, pleats = 14;
            for (let i = 0; i < pos.count; i++) {
                const u = pos.getX(i) / panelW + 0.5;                 // 0..1 across width
                const zig = Math.abs(((u * pleats) % 1) - 0.5) * 4 - 1; // triangle wave -1..1
                pos.setZ(i, zig * amp);
            }
            pos.needsUpdate = true;
            geo.computeVertexNormals();
            const p = new THREE.Mesh(geo, clothMat);
            p.rotation.y = -Math.PI / 2;          // face into the room (-X); width runs along Z
            p.position.y = panelH / 2;
            return p;
        };
        this.curtainL = mkPanel();
        this.curtainR = mkPanel();
        this.curtainL.position.z = -W / 4;
        this.curtainR.position.z = W / 4;
        curtains.add(this.curtainL, this.curtainR);

        this._curtainClosedZ = [-W / 4, W / 4];
        this._curtainOpenZ = [-W / 2 + 0.25, W / 2 - 0.25];
        this.curtainsOpen = false;
        this.curtainAnim = null;
        this.group.add(curtains);

        this.interactables.register({
            object3D: curtains,
            prompt: 'Click to open / close the curtains',
            states: [State.WALKING],
            onClick: () => this._toggleCurtains(),
            highlight: false,
        });
    }

    _toggleCurtains() {
        if (this.curtainAnim) return;
        this.curtainsOpen = !this.curtainsOpen;
        this.curtainAnim = { t: 0, dur: 0.8 };
    }

    _buildCove() {
        const { width, depth, height } = ROOM;
        const cyan = new THREE.MeshBasicMaterial({ color: COLORS.coveCyan });
        const mag = new THREE.MeshBasicMaterial({ color: COLORS.coveMagenta });
        const t = 0.04;
        const yBot = 0.06;
        const yTop = height - 0.06;
        const strip = (len, mat, x, y, z, ry) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(len, t, t), mat);
            m.position.set(x, y, z);
            m.rotation.y = ry;
            this.group.add(m);
        };
        // floor-edge cove (cyan) + top-edge cove (magenta)
        strip(width, cyan, 0, yBot, -depth / 2 + 0.03, 0);
        // Near (+Z) wall: leave a gap for the entrance door so the strip doesn't glow under it.
        const doorL = EXTRAS.door.x - 0.55, doorR = EXTRAS.door.x + 0.55;
        strip(doorL + width / 2, cyan, (-width / 2 + doorL) / 2, yBot, depth / 2 - 0.03, 0);
        strip(width / 2 - doorR, cyan, (doorR + width / 2) / 2, yBot, depth / 2 - 0.03, 0);
        strip(width, mag, 0, yTop, -depth / 2 + 0.03, 0);
        strip(width, mag, 0, yTop, depth / 2 - 0.03, 0);
        strip(depth, cyan, -width / 2 + 0.03, yBot, 0, Math.PI / 2);
        // (no cyan floor cove on the +X wall — it would glow under the sliding door)
        strip(depth, mag, -width / 2 + 0.03, yTop, 0, Math.PI / 2);
        strip(depth, mag, width / 2 - 0.03, yTop, 0, Math.PI / 2);
    }

    // Low media cabinet under the wall TV: dark carcass, two lighter drawer
    // fronts and a thin cyan underglow to match the cove strips.
    _buildTvUnit() {
        const { w, h, d } = TV_UNIT.size;
        const unit = new THREE.Group();
        unit.name = 'tvUnit';
        unit.position.set(TV_UNIT.position.x, 0, TV_UNIT.position.z);

        const body = new THREE.Mesh(
            new THREE.BoxGeometry(w, h - 0.06, d),
            new THREE.MeshStandardMaterial({ color: 0x23232b, roughness: 0.6, metalness: 0.1 }),
        );
        body.position.y = 0.06 + (h - 0.06) / 2;   // raised on a short plinth
        unit.add(body);

        const frontMat = new THREE.MeshStandardMaterial({ color: 0x3a3a46, roughness: 0.45, metalness: 0.15 });
        for (const sx of [-w / 4, w / 4]) {
            const front = new THREE.Mesh(new THREE.BoxGeometry(w / 2 - 0.04, h - 0.14, 0.01), frontMat);
            front.position.set(sx, body.position.y, -d / 2 - 0.005); // faces into the room (-Z)
            unit.add(front);
        }

        const glow = new THREE.Mesh(
            new THREE.BoxGeometry(w - 0.1, 0.015, 0.015),
            new THREE.MeshBasicMaterial({ color: COLORS.coveCyan }),
        );
        glow.position.set(0, 0.04, -d / 2 + 0.02);
        unit.add(glow);

        this.group.add(unit);
        this.tvUnit = unit;
    }

    _buildLights() {
        // The ONLY real light source: the tube on the left wall (click the HUD Light button).
        this.tubeLight = new THREE.PointLight(0xeaf1ff, LIGHT.tube, 26, 2);
        this.tubeLight.position.set(TUBE.x + 0.6, TUBE.y, TUBE.z);
        this.group.add(this.tubeLight);

        // Soft bounce that exists only while the tube is on (so the dark room is truly dark).
        this.fill = new THREE.AmbientLight(0xc9cde6, LIGHT.fillOn);
        this.group.add(this.fill);

        // Starlight: a faint, cool, diffuse wash from the painted ceiling. Hemisphere
        // lights have no specular term, so this never adds glints to shiny surfaces.
        this.starGlow = new THREE.HemisphereLight(0x7f95ee, 0x07070d, LIGHT.glowDark);
        this.group.add(this.starGlow);

        // Light from outside when the curtains open (sky-blue above, warm floor bounce).
        // Also a hemisphere light, so it brightens the room without shiny reflections.
        this.daylight = new THREE.HemisphereLight(0xdfeaff, 0x8a7f70, 0);
        this.daylight.visible = false;
        this.group.add(this.daylight);

        this._applyLighting();
    }

    _applyLighting() {
        const on = this.tubeOn;
        const glow = this.starsOn;
        if (this.tubeLight) this.tubeLight.intensity = on ? LIGHT.tube : 0;
        if (this.fill) this.fill.intensity = on ? LIGHT.fillOn : 0;
        if (this.starGlow) this.starGlow.intensity = glow ? (on ? LIGHT.glowLit : LIGHT.glowDark) : 0;
        // The painted ceiling and moon are unlit materials: dim them when the glow is off.
        if (this.ceilingMat) this.ceilingMat.color.setHex(glow ? 0xffffff : 0x25252d);
        if (this.moonMat) this.moonMat.color.setHex(glow ? 0xffffff : 0x34343e);
        for (const t of this.tubeGlow) t.mat.emissive.setHex(on ? t.emissive : 0x000000);
    }

    setTubeLight(on) {
        this.tubeOn = on;
        this._applyLighting();
        return this.tubeOn;
    }

    toggleTubeLight() {
        return this.setTubeLight(!this.tubeOn);
    }

    /** Stars + moon glow on the ceiling (click the moon). */
    setStarGlow(on) {
        this.starsOn = on;
        this._applyLighting();
        return this.starsOn;
    }

    toggleStarGlow() {
        const on = this.setStarGlow(!this.starsOn);
        if (this.handlers.onNotice) this.handlers.onNotice(on ? 'Starlight on' : 'Starlight off');
        return on;
    }

    toggleLamp(lamp) {
        setLampState(lamp, !lamp.on);
        if (this.handlers.onNotice) this.handlers.onNotice(lamp.on ? 'Bedside lamp on' : 'Bedside lamp off');
    }

    /**
     * Turn the computer on or off: the three desk screens fade to black and the
     * tower's RGB fans, the keyboard backlight and the mouse glow go dark. Click
     * any dark screen or the monitor to switch it back on; the desktop's power
     * button switches it off. (The tower itself is reserved for a future feature.)
     */
    setComputerPower(on) {
        on = !!on;
        if (on === this.computerOn) return on;
        this.computerOn = on;
        for (const g of this.pcGlow) g.mat.emissiveIntensity = on ? g.intensity : 0;
        if (on) for (const id in this.screens) this.screens[id].app.invalidate?.();
        else for (const id in this.screens) this.screens[id].app.leave?.();
        this.interactables.invalidateHover();
        if (this.handlers.onComputerPower) this.handlers.onComputerPower(on);
        if (this.handlers.onNotice) this.handlers.onNotice(on ? 'Computer on' : 'Computer off');
        powerBlip(on);
        return on;
    }

    _updateScreenPower(dt) {
        const target = this.computerOn ? 1 : 0;
        if (this._screenLevel === target) return;
        // A quick fade out (like a panel switching off), a slightly slower wake-up.
        const rate = this.computerOn ? 2.5 : 4;
        this._screenLevel = target > this._screenLevel
            ? Math.min(target, this._screenLevel + dt * rate)
            : Math.max(target, this._screenLevel - dt * rate);
        for (const id in this.screens) this.screens[id].mesh.material.color.setScalar(this._screenLevel);
    }

    /** The tower's front has three RGB fan rings printed on it: make them glow faintly. */
    _setupTowerGlow(group) {
        let mat = null;
        group.traverse((o) => {
            if (mat || !o.isMesh) return;
            const m = Array.isArray(o.material) ? o.material[0] : o.material;
            if (m && m.map && m.name === 'Frente') mat = m;
        });
        if (!mat || !addLedGlow(mat)) return;
        const intensity = 0.9;
        mat.emissiveIntensity = this.computerOn ? intensity : 0;
        this.towerGlow = { mat, intensity };
        this.pcGlow.push(this.towerGlow);
    }

    /** Keyboard / mouse backlights that come with their models: they switch off with the PC. */
    _collectPcGlow(group) {
        group.traverse((o) => {
            if (!o.isMesh) return;
            for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
                if (!m || !m.emissive || this.pcGlow.some((g) => g.mat === m)) continue;
                if (m.emissive.getHex() === 0 && !m.emissiveMap) continue;
                this.pcGlow.push({ mat: m, intensity: m.emissiveIntensity });
                if (!this.computerOn) m.emissiveIntensity = 0;
            }
        });
    }

    // ---- textured async parts ----
    async _buildFloor() {
        const T = TEXTURES.floor;
        const [color, normal, rough, ao] = await Promise.all([
            this.loader.loadTexture(T.color, { srgb: true, repeat: T.repeat }),
            this.loader.loadTexture(T.normal, { repeat: T.repeat }),
            this.loader.loadTexture(T.roughness, { repeat: T.repeat }),
            this.loader.loadTexture(T.ao, { repeat: T.repeat }),
        ]);
        const mat = new THREE.MeshStandardMaterial({
            map: color,
            normalMap: normal,
            roughnessMap: rough,
            aoMap: ao,
            roughness: 1.0,
            metalness: 0.0,
            color: color ? 0xffffff : COLORS.floor,
        });
        const geo = new THREE.PlaneGeometry(ROOM.width, ROOM.depth);
        geo.setAttribute('uv2', geo.attributes.uv); // aoMap requires uv2
        const floor = new THREE.Mesh(geo, mat);
        floor.rotation.x = -Math.PI / 2;
        this.group.add(floor);

        // Balcony floor outside the +X opening, using the same room tiles.
        const bW = OPENING.z1 - OPENING.z0;
        const bGeo = new THREE.PlaneGeometry(2.3, bW);
        bGeo.setAttribute('uv2', bGeo.attributes.uv);
        const bFloor = new THREE.Mesh(bGeo, mat);
        bFloor.rotation.x = -Math.PI / 2;
        bFloor.position.set(ROOM.width / 2 + 1.15, 0, (OPENING.z0 + OPENING.z1) / 2);
        this.group.add(bFloor);
    }

    async _buildCeiling() {
        const { width, depth, height } = ROOM;

        // Night sky is PAINTED on a flat, closed ceiling (fixed). MeshBasic is unlit,
        // so the stars read as glowing; _applyLighting() dims it when starlight is off.
        const sky = await this.loader.loadTexture(TEXTURES.nightSky, { srgb: true, wrap: false });
        this.ceilingMat = new THREE.MeshBasicMaterial({ map: sky || null, side: THREE.DoubleSide, fog: false });
        if (!sky) this.ceilingMat.color = new THREE.Color(0x06070f);
        const ceil = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), this.ceilingMat);
        ceil.rotation.x = Math.PI / 2; // face down into the room
        ceil.position.y = height;
        this.group.add(ceil);

        // Fixed moon, flush on the ceiling. Click it to switch the starlight on/off.
        const moonTex = await this.loader.loadTexture(TEXTURES.moon, { wrap: false });
        this.moonMat = new THREE.MeshBasicMaterial({ map: moonTex || null, transparent: true, depthWrite: false, fog: false });
        if (!moonTex) this.moonMat.color = new THREE.Color(0xdfe6ff);
        const moon = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), this.moonMat);
        moon.rotation.x = Math.PI / 2;
        moon.position.set(-2.4, height - 0.02, -2.2);
        this.group.add(moon);

        this.interactables.register({
            object3D: moon,
            prompt: 'Click the moon to switch the starlight on / off',
            states: [State.WALKING, State.SEATED, State.LYING],
            onClick: () => this.toggleStarGlow(),
            highlight: false,
        });
        this._applyLighting();
    }

    async _loadTubeLight() {
        const g = await this.loader.loadModel(
            { url: PROPS.tubeLight, fitDepth: TUBE.length, x: TUBE.x, z: TUBE.z, y: TUBE.y, rotationY: Math.PI / 2 },
        );
        if (!g) return;
        this.group.add(g);
        // The tube's glowing element follows the light switch.
        g.traverse((o) => {
            if (!o.isMesh) return;
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            mats.forEach((m, i) => {
                if (!m.emissive || m.emissive.getHex() === 0) return;
                const own = m.clone();
                if (Array.isArray(o.material)) o.material[i] = own; else o.material = own;
                this.tubeGlow.push({ mat: own, emissive: own.emissive.getHex() });
            });
        });
        this._applyLighting();
    }

    /**
     * Load every remaining prop in parallel; `solid` ones become walker obstacles.
     * An entry's `copies` reuse its downloaded model (cloned) for extra instances.
     */
    async _loadExtras() {
        await Promise.all(Object.entries(EXTRAS).map(async ([key, cfg]) => {
            const { copies, ...base } = cfg;
            const entry = { ...base, id: `EXTRAS.${key}` };
            if (PREPARE[key]) entry.prepare = PREPARE[key];
            if (!copies || !copies.length) {
                const g = await this.loader.loadModel(entry, { groundY: entry.groundY ?? 0 });
                if (g) this._addExtra(entry, g);
                return;
            }
            const raw = await this.loader.loadRaw(base.url);
            if (!raw) return;
            if (entry.prepare) entry.prepare(raw);
            const entries = [entry, ...copies.map((c, i) => ({ ...base, ...c, id: `EXTRAS.${key}.copies[${i}]` }))];
            const roots = entries.map((_, i) => (i ? raw.clone(true) : raw)); // clone before the first is placed
            entries.forEach((e, i) => this._addExtra(e, this.loader.place(roots[i], e, e.groundY ?? 0)));
        }));
    }

    /** Rows and stacks of coloured books on both bookshelves (SHELF_BOOKS). */
    async _buildShelfBooks() {
        const raw = await this.loader.loadRaw(EXTRAS.book.url);
        if (!raw) return;
        for (const g of createShelfBooks(raw, SHELF_BOOKS)) {
            this.group.add(g);
            this.shelfBooks.push(g);
        }
    }

    _addExtra(entry, g) {
        if (entry.tint !== undefined) tintModel(g, entry.tint, entry.tintMaterial, entry.tintFlat);
        this.group.add(g);
        this.extras[entry.id] = g;
        if (entry.solid && this.handlers.onObstacle) {
            for (const b of this._footprints(entry, g)) {
                this.handlers.onObstacle({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z });
            }
        }
        g.traverse((o) => { if (o.userData.lamp) this._registerLamp(o); });
        if (entry.id === 'EXTRAS.bed') this._liftPillows(g);
    }

    /**
     * What the walker bumps into. Normally the model's whole box; the bed is built from its parts
     * (headboard, mattress, nightstands, lamps), so the flat rug in bed.glb and the open floor beside
     * the mattress don't become an invisible wall.
     */
    _footprints(entry, g) {
        if (entry.id === 'EXTRAS.bed') {
            let marker = null;
            g.updateMatrixWorld(true);
            g.traverse((o) => { if (o.userData.bedBoxes) marker = o; });
            if (marker) {
                const boxes = marker.userData.bedBoxes
                    .map(([x0, y0, z0, x1, y1, z1]) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)).applyMatrix4(marker.matrixWorld))
                    .filter((b) => b.max.y - b.min.y >= 0.3);
                if (boxes.length) return boxes;
            }
        }
        return [new THREE.Box3().setFromObject(g)];
    }

    /** The pillows cut out of bed.glb become free objects, each turning about its own centre. */
    _liftPillows(bed) {
        bed.updateMatrixWorld(true);
        const meshes = [];
        bed.traverse((o) => { if (o.isMesh && o.name.startsWith('bedPillow')) meshes.push(o); });
        for (const mesh of meshes) {
            const pivot = new THREE.Group();
            pivot.name = mesh.name;
            pivot.position.copy(new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3()));
            this.group.add(pivot);
            pivot.updateMatrixWorld(true);
            pivot.attach(mesh); // keeps where the pillow is
            this.pillows.push(pivot);
        }
    }

    _registerLamp(hit) {
        const lamp = hit.userData.lamp;
        this.lamps.push(lamp);
        this.interactables.register({
            object3D: hit,
            prompt: 'Click to turn the lamp on / off',
            states: [State.WALKING, State.SEATED, State.LYING],
            onClick: () => this.toggleLamp(lamp),
            highlight: false,
        });
    }

    // Sports corner in the front-right corner: a wooden crate of big balls on the
    // floor against the right wall, and a wall shelf along the front wall with the
    // small balls, shuttlecocks and the badminton racket (EXTRAS) standing on it.
    // Every ball is cut out of balls.glb and scaled to its real-world size (BALL_SIZE).
    async _buildSportsCorner() {
        const wood = new THREE.MeshStandardMaterial({ color: 0x8f6137, roughness: 0.85, metalness: 0 });
        const box = (parent, sx, sy, sz, x, y, z) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), wood);
            m.position.set(x, y, z);
            parent.add(m);
            return m;
        };

        // Open wooden crate on the floor.
        const cw = 0.5, ch = 0.2, cl = 0.9, ct = 0.025;
        const { x: crateX, z: crateZ } = SPORTS.crate;
        const crate = new THREE.Group();
        crate.name = 'sportsCrate';
        crate.position.set(crateX, 0, crateZ);
        box(crate, cw, ct, cl, 0, ct / 2, 0);
        box(crate, cw, ch, ct, 0, ch / 2, -cl / 2 + ct / 2);
        box(crate, cw, ch, ct, 0, ch / 2, cl / 2 - ct / 2);
        box(crate, ct, ch, cl, -cw / 2 + ct / 2, ch / 2, 0);
        box(crate, ct, ch, cl, cw / 2 - ct / 2, ch / 2, 0);
        this.group.add(crate);
        this.sportsCrate = crate;
        if (this.handlers.onObstacle) {
            this.handlers.onObstacle({ minX: crateX - cw / 2, maxX: crateX + cw / 2, minZ: crateZ - cl / 2, maxZ: crateZ + cl / 2 });
        }

        // Wall shelf with a front lip so the small balls don't roll off. Built along
        // its local Z, then turned so it runs along the front wall, lip to the room.
        const { y: shelfY, length: shelfL, depth: shelfD } = SPORTS.shelf;
        const shelf = new THREE.Group();
        shelf.name = 'sportsShelf';
        shelf.position.set(ROOM.width / 2 - shelfL / 2, shelfY, ROOM.depth / 2 - shelfD / 2);
        shelf.rotation.y = Math.PI / 2;
        box(shelf, shelfD, 0.035, shelfL, 0, 0, 0);
        box(shelf, 0.02, 0.03, shelfL, shelfD / 2 - 0.01, 0.03, 0);
        for (const bz of [-shelfL / 2 + 0.12, shelfL / 2 - 0.12]) box(shelf, shelfD - 0.04, 0.18, 0.03, -0.02, -0.105, bz);
        this.group.add(shelf);
        this.sportsShelf = shelf;
        const shelfTop = shelfY + 0.0175;
        // A solid wall shelf: you can't walk through it.
        if (this.handlers.onObstacle) {
            this.handlers.onObstacle({ minX: ROOM.width / 2 - shelfL, maxX: ROOM.width / 2, minZ: ROOM.depth / 2 - shelfD, maxZ: ROOM.depth / 2 });
        }

        const raw = await this.loader.loadRaw(PROPS.balls);
        if (raw) {
            const balls = splitBalls(raw);
            const radius = {};
            const seen = {};
            for (const [name, x, z, on] of SPORTS.balls) {
                const n = (seen[name] = (seen[name] || 0) + 1);
                const oval = name === 'football';
                // The ball's origin is its centre (physics moves it); the inner clone
                // carries the size and a turn so duplicates don't look identical.
                const inner = balls[name].clone();
                if (radius[name] === undefined) radius[name] = ballRadius(inner, oval ? 0.97 : 0.5);
                inner.scale.setScalar(BALL_SIZE[name] / 2 / radius[name]);
                inner.rotation.y = (n - 1) * 1.9;
                const wrap = new THREE.Group();
                wrap.add(inner);
                const box = new THREE.Box3().setFromObject(wrap);
                const r = oval ? (box.max.y - box.min.y) / 2 : BALL_SIZE[name] / 2;
                wrap.position.set(x, (on === 'crate' ? ct : shelfTop) - box.min.y, z);
                wrap.userData.entry = { id: `ball.${name}`, fitMax: BALL_SIZE[name], x, z };
                this.group.add(wrap);
                this.balls.push({ obj: wrap, kind: name, r });
            }
        }

        const shuttle = await this.loader.loadRaw(PROPS.shuttlecock);
        if (shuttle) {
            for (const [x, z, rotationY] of SPORTS.shuttles) {
                const entry = { url: PROPS.shuttlecock, fitHeight: 0.09, x, z, rotationY };
                const s = this.loader.place(shuttle.clone(true), entry, shelfTop);
                this.group.add(s);
                this.shuttles.push(s);
            }
        }
    }

    /**
     * Two floating display shelves on the left wall, the collectible figures standing on them
     * (FIGURE_SHELVES / FIGURINES in config/models.js). The
     * shelves carry a little LED strip under the front edge — a plain glowing material, not a
     * light. The figures are real GLB models; one that fails to load is simply left out.
     */
    async _buildFigurines() {
        const wood = new THREE.MeshStandardMaterial({ color: 0x2b2118, roughness: 0.7, metalness: 0 });
        const footprints = new Set();
        FIGURE_SHELVES.forEach((s) => {
            const shelf = new THREE.Group();
            shelf.name = s.id;
            shelf.position.set(s.x, s.y, s.z);
            const part = (material, sx, sy, sz, x, y, z) => {
                const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
                m.position.set(x, y, z);
                shelf.add(m);
            };
            part(wood, s.depth, 0.04, s.length, 0, -0.02, 0);
            part(wood, 0.02, 0.03, s.length, s.depth / 2 - 0.01, 0.015, 0);
            part(new THREE.MeshBasicMaterial({ color: s.accent, toneMapped: false }), 0.012, 0.006, s.length - 0.16, s.depth / 2 - 0.035, -0.043, 0);
            this.group.add(shelf);
            this.figureShelves.push(shelf);
            // Solid: one footprint per spot on the wall (the shelves stack above each other).
            const key = `${s.x}|${s.z}|${s.depth}|${s.length}`;
            if (this.handlers.onObstacle && !footprints.has(key)) {
                footprints.add(key);
                this.handlers.onObstacle({ minX: s.x - s.depth / 2, maxX: s.x + s.depth / 2, minZ: s.z - s.length / 2, maxZ: s.z + s.length / 2 });
            }
        });

        const loaded = await Promise.all(FIGURINES.map((cfg, i) => {
            const shelf = FIGURE_SHELVES[cfg.shelf];
            if (!shelf || !cfg.glb) return null;
            const entry = {
                id: `FIGURINES[${i}]`,
                fitHeight: cfg.height,
                x: cfg.x !== undefined ? cfg.x : shelf.x,
                z: cfg.z,
                groundY: shelf.y,
                rotationY: cfg.rotationY !== undefined ? cfg.rotationY : Math.PI / 2,
            };
            return this.loader
                .loadModel({ ...entry, url: cfg.glb, prepare: prepareFigure }, { groundY: shelf.y })
                .then((obj) => {
                    if (obj) obj.userData.entry = entry;
                    return obj;
                })
                .catch(() => null);
        }));
        loaded.forEach((obj, i) => {
            if (!obj) return;
            this.group.add(obj);
            this.figurines.push({ obj, cfg: FIGURINES[i] });
        });
    }

    // ---- interactions (built last, once every model is in place) ----
    _buildInteractions() {
        const h = this.handlers;
        const ex = this.extras;
        const reg = (cfg) => this.interactables.register(cfg);
        const panel = (p) => h.onPanel && h.onPanel(p);

        this._buildTvScreen();
        this._buildChair();
        this._buildBallPhysics();

        // Consoles: each opens the TV on its own set of games.
        const consoles = [
            ['EXTRAS.playstation', 'playstation', 'PlayStation'],
            ['EXTRAS.xbox', 'xbox', 'Xbox'],
            ['EXTRAS.xboxSeries', 'xboxSeries', 'Xbox Series X'],
        ];
        for (const [id, source, name] of consoles) {
            if (!ex[id]) continue;
            reg({
                object3D: ex[id],
                prompt: `Click to play ${name} games`,
                states: [State.WALKING],
                onClick: () => (this.openTv ? this.openTv(source) : openLink('tools/games.html')),
            });
        }

        // Bed: lie down and watch the ceiling stars. Only the mattress area counts
        // (not the nightstands, lamps or the rug).
        const bed = ex['EXTRAS.bed'];
        if (bed) {
            const { x, z } = EXTRAS.bed;
            this.bedView = {
                lie: { position: { x: x - 0.6, y: 0.98, z: z - 0.1 }, lookAt: { x: x + 2.45, y: 2.7, z: z - 0.1 } },
                getUp: { position: { x: x + 2.45, y: 1.75, z: z + 0.01 }, lookAt: { x, y: 0.9, z } },
            };
            reg({
                object3D: bed,
                prompt: 'Click to lie down',
                states: [State.WALKING],
                highlight: false,
                accept: (hit) => !hit.object.userData.lamp &&
                    hit.point.x > x - 0.95 && hit.point.x < x + 1.35 &&
                    hit.point.z > z - 1.13 && hit.point.z < z + 0.92 && hit.point.y < 1.0,
                onClick: () => h.onBed && h.onBed(),
            });
        }

        // Books: each shelf group is one subject.
        for (const g of this.shelfBooks) {
            const topic = g.userData.entry && g.userData.entry.topic;
            if (!topic) continue;
            reg({
                object3D: g,
                prompt: `Click to read: ${TOPIC_LABEL[topic] || topic}`,
                states: [State.WALKING, State.SEATED],
                onClick: () => panel(panelFor(topic)),
            });
        }
        if (ex['EXTRAS.book']) {
            reg({
                object3D: ex['EXTRAS.book'],
                prompt: `Click to read: Skills${HOLD_HINT}`,
                states: [State.WALKING, State.SEATED],
                onClick: () => panel(panelFor('skills')),
                ...this._grabProp(ex['EXTRAS.book']),
            });
        }

        // Trophies (every copy): awards.
        for (const [id, g] of Object.entries(ex)) {
            if (!id.startsWith('EXTRAS.trophy')) continue;
            reg({
                object3D: g,
                prompt: `Click to see the awards${HOLD_HINT}`,
                states: [State.WALKING, State.SEATED],
                onClick: () => panel(panelFor('awards')),
                ...this._grabProp(g),
            });
        }

        // Gym corner: a short "outside work" card.
        for (const id of ['EXTRAS.homeGym1', 'EXTRAS.homeGym2', 'EXTRAS.pullUps']) {
            if (!ex[id]) continue;
            reg({ object3D: ex[id], prompt: 'Click: life outside work', states: [State.WALKING], highlight: false, onClick: () => panel(OUTSIDE_WORK) });
        }

        // The room's door: back to the main site (asks first).
        if (ex['EXTRAS.door']) {
            reg({
                object3D: ex['EXTRAS.door'],
                prompt: 'Click to go back to the main site',
                states: [State.WALKING],
                highlight: false,
                onClick: async () => {
                    const ok = h.onConfirm ? await h.onConfirm({
                        title: 'Leave the room?',
                        text: 'This takes you back to the main site.',
                        icon: 'fas fa-door-open',
                        okLabel: 'Leave',
                        cancelLabel: 'Stay',
                    }) : true;
                    if (ok && h.onExitRoom) h.onExitRoom();
                },
            });
        }

        // Mug: a fresh cup steams for a while (fainter with the light off). The steam
        // follows the cup if it is picked up.
        const mug = this.models.mug;
        if (mug) {
            const b = new THREE.Box3().setFromObject(mug);
            const top = new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y - 0.01, (b.min.z + b.max.z) / 2);
            this.steam = new MugSteam(this.group, top, () => (this.tubeOn ? 1 : 0.3));
            const body = mug.userData.prop;
            if (body) {
                this.steamBody = body;
                this.steamOffset.copy(top).sub(body.anchor);
            }
            reg({
                object3D: mug,
                prompt: `Click for a fresh cup${HOLD_HINT}`,
                states: [State.SEATED, State.WALKING],
                onClick: () => this.steam.start(20),
                ...this._grabProp(mug),
            });
        }

        // Rubik's cube: scrambles itself, then solves itself.
        const cube = this.models.cube;
        if (cube) {
            this.cube = new CubePuzzle(cube);
            if (this.cube.ok) {
                reg({
                    object3D: cube,
                    prompt: () => `${this.cube.prompt()}${HOLD_HINT}`,
                    states: [State.SEATED, State.WALKING],
                    onClick: () => this.cube.click(),
                    ...this._grabProp(cube),
                });
            }
        }

        // Figurines are plain props: hold to pick one up and throw it. No card opens.
        for (const { obj, cfg } of this.figurines) {
            reg({
                object3D: obj,
                prompt: `${cfg.title}${HOLD_HINT}`,
                states: [State.WALKING, State.SEATED],
                ...this._grabProp(obj),
            });
        }

        // Photos in the picture frames: click one to see it large.
        FRAME_PHOTOS.forEach((p, i) => {
            const frame = this.extras[`EXTRAS.${p.frame}`];
            if (!frame) return;
            const plane = buildFramePhoto(frame, p, this.loader);
            this.group.add(plane);
            frame.attach(plane); // moves with the frame (room editor)
            this.framePhotos.push(plane);
            reg({
                object3D: plane,
                prompt: `Click to view: ${p.title}`,
                states: [State.WALKING, State.SEATED],
                highlight: false,
                onClick: () => panel({
                    title: p.title,
                    icon: 'fas fa-image',
                    image: { src: p.image, alt: p.title },
                }),
            });
        });

        // Posters: each has a picture light. Click switches the light; double-click shows the picture large.
        POSTERS.forEach((p, i) => {
            const g = buildPoster(p, `POSTERS[${i}]`, this.loader);
            this.group.add(g);
            this.posters.push(g);
            const info = g.userData.poster;
            const lit = () => g.userData.light.on;
            let clickedAt = -1e9;
            reg({
                object3D: g,
                prompt: () => `${p.title} · click: light ${lit() ? 'off' : 'on'} · double-click: view`,
                states: [State.WALKING, State.SEATED],
                highlight: false,
                onClick: () => {
                    setPosterLight(g, !lit());
                    clickedAt = performance.now();
                },
                // A double-click arrives as a click (which already flipped the light) and then this: undo that flip.
                onDoubleClick: () => {
                    if (performance.now() - clickedAt < 700) setPosterLight(g, !lit());
                    clickedAt = -1e9;
                    panel({
                        title: p.title,
                        icon: 'fas fa-image',
                        image: { src: p.image, alt: p.title, fallback: () => drawPosterPlaceholder(p.title, info.aspect) },
                        quote: p.quote,
                    });
                },
            });
        });

        this._buildDeskLamp();
    }

    /** The floor rug in front of the TV (RUG in config/models.js). */
    _buildRug() {
        this.rug = buildRug(RUG);
        this.group.add(this.rug);
    }

    /** A lamp on the desk: click to switch it on or off. Starts off, so the room keeps its one main light. */
    _buildDeskLamp() {
        const z = DESK.position.z + (DESK_LAMP.deskZOffset || 0);
        const lamp = buildDeskLamp({ rotationY: DESK_LAMP.rotationY });
        lamp.position.set(DESK_LAMP.x, this.deskTopY, z);
        this.group.add(lamp);
        this.deskLamp = lamp;
        this.interactables.register({
            object3D: lamp,
            prompt: () => `Click to turn the desk lamp ${lamp.userData.lamp.on ? 'off' : 'on'}`,
            states: [State.SEATED, State.WALKING],
            onClick: () => {
                const on = setDeskLamp(lamp, !lamp.userData.lamp.on);
                if (this.handlers.onNotice) this.handlers.onNotice(on ? 'Desk lamp on' : 'Desk lamp off');
            },
        });
    }

    /** A live picture on the wall TV, running the room's little arcade. */
    _buildTvScreen() {
        const tv = this.extras['EXTRAS.wallTv'];
        if (!tv) return;
        const h = this.handlers;
        const box = new THREE.Box3().setFromObject(tv);
        const W = box.max.x - box.min.x;
        const H = box.max.y - box.min.y;
        // The model's glass, inside its thin bezel (measured from wall_tv.glb: the bottom edge is
        // a little thicker). The TV is turned to face -Z, but the insets are symmetric in x.
        const x0 = box.min.x + 0.009 * W, x1 = box.max.x - 0.009 * W;
        const y0 = box.min.y + 0.032 * H, y1 = box.max.y - 0.015 * H;
        const w = x1 - x0, hh = y1 - y0;
        this.arcade = new TvArcade(w / hh);
        const plane = new THREE.Mesh(
            new THREE.PlaneGeometry(w, hh),
            new THREE.MeshBasicMaterial({ map: this.arcade.texture, toneMapped: false }),
        );
        plane.name = 'tvScreen';
        plane.rotation.y = Math.PI;               // faces into the room (-Z)
        plane.position.set((x0 + x1) / 2, (y0 + y1) / 2, box.min.z - 0.002);
        this.group.add(plane);
        tv.attach(plane);                         // moves with the TV (room editor)
        this.tvScreen = {
            center: new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, box.min.z - 0.002),
            normal: new THREE.Vector3(0, 0, -1),
            width: w,
            height: hh,
        };

        const isTv = () => !!(h.isTv && h.isTv());
        const arcade = this.arcade;
        // The standby light on the TV's bottom edge glows red while the TV is off.
        let standby = null;
        tv.traverse((o) => { if (o.isMesh && o.material && o.material.name === 'RedLight') standby = o.material; });
        const setStandby = (on) => { if (standby) standby.emissive.setHex(on ? 0x000000 : 0xff0000); };
        setStandby(arcade.powered);
        arcade.onPower = (on) => {
            setStandby(on);
            this.interactables.invalidateHover();
            if (h.onTvPower) h.onTvPower(on);
            if (h.onNotice) h.onNotice(on ? 'TV on' : 'TV off');
            powerBlip(on);
        };
        const tvPrompt = () => (!arcade.powered ? 'Click to turn the TV on' : (isTv() ? null : 'Click the TV to play'));
        // A dark TV wakes up on the click and you walk up to it, like picking up a remote.
        // A console passes its own game set; the TV itself shows its default classics
        // unless a game is still in progress.
        this.openTv = (source) => {
            if (source) arcade.setSource(source);
            else if (arcade.screen !== 'play') arcade.setSource('tv');
            if (!arcade.powered) arcade.setPower(true);
            if (h.onTv && !isTv()) h.onTv();
        };
        const openTv = () => this.openTv();
        this.interactables.register({
            object3D: plane,
            prompt: tvPrompt,
            states: [State.WALKING, State.TV],
            highlight: false,
            onClick: (hit) => {
                if (isTv() && arcade.powered) {
                    if (hit && hit.uv) arcade.click(hit.uv);
                } else openTv();
            },
            onHoverMove: (hit) => isTv() && arcade.powered && !!(hit && hit.uv && arcade.hover(hit.uv)),
            onHoverLeave: () => arcade.leave(),
            onPress: (hit) => {
                if (!isTv() || !arcade.powered || !hit || !hit.uv) return false;
                arcade.pointerDown(hit.uv);
                return true;
            },
            onGrabMove: ({ hit }) => { if (hit && hit.uv) arcade.pointerMove(hit.uv); },
            onGrabEnd: () => {
                arcade.pointerUp();
                return false;                     // a tap is still a click (menu buttons)
            },
        });
        // The bezel works too.
        this.interactables.register({
            object3D: tv,
            prompt: () => (arcade.powered ? 'Click the TV to play' : 'Click to turn the TV on'),
            states: [State.WALKING],
            highlight: false,
            onClick: openTv,
        });
    }

    /** Balls and loose props you can kick, pick up and throw; furniture becomes boxes they bounce off. */
    _buildBallPhysics() {
        const h = this.handlers;
        const camera = this.interactables.camera;
        const physics = new BallPhysics(camera, () => (h.isWalking && h.isWalking() ? camera.position : null));
        physics.onBounce = (b, speed) => thud(speed, b.r);
        physics.onDirty = (dirty) => { if (h.onTidyChange) h.onTidyChange(dirty); };
        this.physics = physics;

        const M = this.models;

        // Everything that can be picked up (the furniture boxes below skip these).
        const loose = [];
        const addLoose = (obj, kind) => { if (obj) loose.push({ obj, kind }); };
        this.pillows.forEach((o) => addLoose(o, 'pillow'));
        this.shuttles.forEach((o) => addLoose(o, 'shuttle'));
        addLoose(M.mug, 'mug');
        addLoose(M.cube, 'cube');
        this.figurines.forEach((f) => addLoose(f.obj, 'figure'));
        for (const [id, g] of Object.entries(this.extras)) {
            if (id.startsWith('EXTRAS.plant')) addLoose(g, 'plant');
            else if (id.startsWith('EXTRAS.trophy')) addLoose(g, 'trophy');
            else if (id === 'EXTRAS.book') addLoose(g, 'book');
            else if (id === 'EXTRAS.cricketBat') addLoose(g, 'bat');
        }
        const isLoose = new Set(loose.map((l) => l.obj));

        const add = (obj, opts) => { if (obj) physics.addObject(obj, opts); };
        add(this.sportsCrate, { perMesh: true });
        add(this.sportsShelf, { perMesh: true });
        this.figureShelves.forEach((s) => add(s, { perMesh: true }));
        add(M.desk, { maxY: this.deskTopY });
        this._addChairBoxes(physics);
        add(M.monitor, { perMesh: true });
        add(M.monitor2, { perMesh: true });
        add(M.server);
        add(M.keyboard);
        add(this.tvUnit);
        for (const [id, g] of Object.entries(this.extras)) {
            if (NO_COLLIDE.has(id) || isLoose.has(g)) continue;
            if (id === 'EXTRAS.bed') this._addBedBoxes(physics, g);
            else add(g);
        }

        for (const { obj, kind, r } of this.balls) {
            const ball = physics.addBall(obj, kind, r);
            this.interactables.register({
                object3D: obj,
                prompt: 'Click to kick · hold to pick up and throw',
                states: [State.WALKING],
                onClick: () => physics.kick(ball),
                ...this._grab(ball),
            });
        }

        for (const { obj, kind } of loose) {
            const cfg = LOOSE[kind];
            const body = physics.addProp(obj, cfg);
            if (!body || !cfg.kick) continue;
            this.interactables.register({
                object3D: obj,
                prompt: 'Click to toss · hold to pick up and throw',
                states: [State.WALKING],
                onClick: () => physics.kick(body),
                ...this._grab(body),
            });
        }
    }

    /** Hold-to-pick-up handlers for an interactable whose object is a physics body (ball or prop). */
    _grab(body) {
        const physics = this.physics;
        if (!physics || !body) return {};
        return {
            onPress: (_hit, ndc) => physics.press(body, ndc),
            onGrabMove: ({ ndc, samples }) => physics.move(ndc, samples),
            onGrabEnd: (_e, info) => physics.release(info),
        };
    }

    /** Same as _grab, for a prop looked up by its object. */
    _grabProp(obj) {
        return this._grab(obj && obj.userData.prop);
    }

    /**
     * bed.glb is one fused mesh, so one box round it would float anything that lands on
     * the mattress. Use the boxes of its real parts (headboard, mattress, base,
     * nightstands — recorded by splitBedPillows) instead, plus the lamps.
     */
    _addBedBoxes(physics, bed) {
        let marker = null;
        bed.traverse((o) => { if (o.userData.bedBoxes) marker = o; });
        if (!marker) {
            physics.addObject(bed, { perMesh: true });
            return;
        }
        bed.updateMatrixWorld(true);
        for (const [x0, y0, z0, x1, y1, z1] of marker.userData.bedBoxes) {
            physics.addBox(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)).applyMatrix4(marker.matrixWorld));
        }
        bed.traverse((o) => {
            if (!o.isMesh || o.userData.fusedBed) return;
            const b = new THREE.Box3().setFromObject(o);
            if (!b.isEmpty()) physics.addBox(b);
        });
    }

    // Procedural sliding door filling the wall opening: FOUR glass segments on
    // two depth tracks [A,B,B,A] so any pair can overlap another. The double-
    // click position decides which panels move:
    //   left third  -> the 2 left panels slide right   (opens the left)
    //   right third -> the 2 right panels slide left    (opens the right)
    //   centre      -> the inner 2 split apart          (opens the centre)
    _buildSlidingDoor() {
        const x = ROOM.width / 2;                 // the +X wall plane
        const z0 = OPENING.z0, z1 = OPENING.z1;
        const W = z1 - z0;                        // opening width
        const cz = (z0 + z1) / 2;                 // opening centre (z)
        const H = OPENING.top + 0.1;              // door height (overlaps the header to hide the top gap)

        const frameMat = new THREE.MeshStandardMaterial({ color: 0x1b2036, metalness: 0.6, roughness: 0.35 });
        const glassMat = new THREE.MeshStandardMaterial({ color: 0x9fb4d8, metalness: 0.0, roughness: 0.05, transparent: true, opacity: 0.26 });

        const door = new THREE.Group();
        door.position.set(x, 0, cz);
        const TX = 0.08;                          // frame is thin in X (sits in the Y-Z plane)
        const rail = (sy, sz, y, z) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(TX, sy, sz), frameMat);
            m.position.set(0, y, z);
            door.add(m);
        };
        rail(0.1, W + 0.12, H - 0.05, 0);         // top
        rail(0.08, W + 0.12, 0.04, 0);            // bottom
        rail(H, 0.12, H / 2, -W / 2);             // left jamb
        rail(H, 0.12, H / 2, W / 2);              // right jamb

        const w = W / 4;
        const panelW = w - 0.02;
        const panelH = H - 0.16;
        const dx = 0.04;                          // depth-track separation
        const tracks = [dx, -dx, -dx, dx];        // [A,B,B,A] so overlaps never collide
        const closed = [-3 * W / 8, -W / 8, W / 8, 3 * W / 8];
        this._doorW = W;
        this.doorClosedZ = closed.slice();
        this.doorTargetZ = closed.slice();
        this.doorFromZ = closed.slice();
        this.doorPanels = [];
        for (let i = 0; i < 4; i++) {
            const p = this._makeDoorPanel(panelW, panelH, frameMat, glassMat);
            p.position.set(tracks[i], panelH / 2 + 0.06, closed[i]);
            door.add(p);
            this.doorPanels.push(p);
        }

        this.slidingDoor = door;
        this.slidingDoorAnim = null;
        this.slidingDoorOpen = false;
        this.group.add(door);

        this.slidingDoorItem = this.interactables.register({
            object3D: door,
            prompt: () => (this.slidingDoorOpen ? 'Click to close the balcony door' : 'Click to open the balcony door'),
            states: [State.WALKING],
            onClick: (hit) => this._slideDoor(hit && hit.point),
            highlight: false,
        });
    }

    _makeDoorPanel(w, h, frameMat, glassMat) {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(new THREE.BoxGeometry(0.03, h, w), glassMat));
        const b = 0.05;
        const bar = (sy, sz, y, z) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(0.045, sy, sz), frameMat);
            m.position.set(0, y, z);
            g.add(m);
        };
        bar(b, w, h / 2, 0);     // top
        bar(b, w, -h / 2, 0);    // bottom
        bar(h, b, 0, -w / 2);    // left
        bar(h, b, 0, w / 2);     // right
        return g;
    }

    // A click toggles the door: open by click zone (which panels move) or close.
    _slideDoor(point) {
        if (this.slidingDoorAnim) return;
        const W = this._doorW, w = W / 4;
        const c = this.doorClosedZ;
        this.doorFromZ = this.doorPanels.map((p) => p.position.z);

        if (this.slidingDoorOpen) {                 // OPEN -> close every panel
            this.doorTargetZ = c.slice();
            this.slidingDoorAnim = { t: 0, dur: 1.0 };
            this.slidingDoorOpen = false;
            if (this.handlers.onBalconyClose) this.handlers.onBalconyClose();
            return;
        }

        const cz = this.slidingDoor.position.z;     // CLOSED -> open by click zone
        const lz = point ? point.z - cz : 0;
        let targets, gapMin, gapMax;
        if (lz < -W / 6) {            // left third  -> 2 left panels slide right (opens LEFT)
            targets = [c[0] + 2 * w, c[1] + 2 * w, c[2], c[3]];
            gapMin = cz - W / 2; gapMax = cz;
        } else if (lz > W / 6) {      // right third -> 2 right panels slide left (opens RIGHT)
            targets = [c[0], c[1], c[2] - 2 * w, c[3] - 2 * w];
            gapMin = cz; gapMax = cz + W / 2;
        } else {                      // centre      -> inner 2 split apart (opens CENTRE)
            targets = [c[0], c[1] - w, c[2] + w, c[3]];
            gapMin = cz - W / 4; gapMax = cz + W / 4;
        }
        this.doorTargetZ = targets;
        this.slidingDoorAnim = { t: 0, dur: 1.0 };
        this.slidingDoorOpen = true;
        if (this.handlers.onBalconyOpen) this.handlers.onBalconyOpen(gapMin, gapMax);
    }

    /** "Tidy up": balls, loose props and the chair back where they started. */
    tidyUp() {
        if (this.physics) this.physics.resetAll();
        if (this.chair) {
            // Seated at a side monitor: roll back to the desk rather than jump.
            if (this.handlers.isSeated && this.handlers.isSeated()) this.chair.rollHome(0.8);
            else this.chair.reset();
            this._refreshChairBoxes();
        }
    }

    // ---- the movable chair ----
    /** Wrap the gaming chair in a MovableChair (physics boxes follow it; the camera rides along when seated). */
    _buildChair() {
        const obj = this.models.chair;
        if (!obj) return;
        const h = this.handlers;
        this.chair = new MovableChair(obj, () => (h.getObstacles ? h.getObstacles() : []));
    }

    /** One collision box per chair mesh for thrown balls; refreshed whenever the chair moves. */
    _addChairBoxes(physics) {
        const obj = this.models.chair;
        if (!obj) return;
        obj.updateMatrixWorld(true);
        obj.traverse((o) => {
            if (!o.isMesh) return;
            const b = new THREE.Box3().setFromObject(o);
            const box = b.max.y > b.min.y ? physics.addBox(b) : null;
            if (box) this.chairBoxes.push({ mesh: o, box });
        });
    }

    _refreshChairBoxes() {
        if (!this.chairBoxes.length) return;
        this.models.chair.updateMatrixWorld(true);
        for (const { mesh, box } of this.chairBoxes) {
            const b = _chairBox.setFromObject(mesh);
            box.min.copy(b.min);
            box.max.copy(b.max);
        }
        if (this.physics) this.physics.wakeNear(this.chair.x, this.chair.z, 1.2);
    }

    _updateChair(dt) {
        const c = this.chair;
        if (!c) return;
        const h = this.handlers;
        c.frozen = !!window.__roomEditor;   // the room editor moves the model itself
        const walker = h.getWalker ? h.getWalker() : null;
        if (c.update(dt, walker, h.pushWalker)) {
            this._refreshChairBoxes();
            // Something you knocked out of place: offer "Tidy up" (rolling to a screen is not a mess).
            if (walker && c.displaced && this.physics) this.physics._markDirty(true);
        }
    }

    /** Where the camera sits relative to the chair, for CameraRig: the chair's pose plus where it was placed. */
    chairSeat() {
        const c = this.chair;
        if (!c || c.frozen) return null;
        return { x: c.x, z: c.z, yaw: c.yaw, homeX: c.home.x, homeZ: c.home.z };
    }

    chairRollHome(seconds) {
        if (this.chair && !this.chair.frozen) this.chair.rollHome(seconds);
    }

    /**
     * Where the chair has to be so you sit squarely in front of a screen: the desktop monitor is
     * the placed position; a side monitor is reached by sliding along the desk and turning to face it.
     */
    _seatGoal(id) {
        const c = this.chair;
        const s = this.screens[id];
        const sv = this.seatedView;
        if (!c || !s || !sv) return null;
        if (id === 'desktop') return { x: c.home.x, z: c.home.z, yaw: 0 };
        const { center, normal } = s.info;
        const eye = sv.eye;
        const rx = eye.x - c.home.x;
        const rz = eye.z - c.home.z;
        // The eye stays the same distance from the desk, on the line straight out from the screen.
        const slope = normal.z > 0.25 ? normal.x / normal.z : 0;
        const ex = Math.min(1.85, Math.max(-1.85, center.x + slope * (eye.z - center.z)));
        const yaw = Math.atan2(-(center.x - ex), -(center.z - eye.z)) - Math.atan2(-(sv.look.x - eye.x), -(sv.look.z - eye.z));
        const cs = Math.cos(yaw);
        const sn = Math.sin(yaw);
        return { x: ex - (rx * cs + rz * sn), z: eye.z - (-rx * sn + rz * cs), yaw };
    }

    _chairAt(id) {
        const g = this._seatGoal(id);
        const c = this.chair;
        if (!g || !c) return true;
        return !c.goal && Math.abs(c.x - g.x) < 0.15 && Math.abs(c.z - g.z) < 0.25 && Math.abs(c.yaw - g.yaw) < 0.15;
    }

    /** Seated: the chair needs to move before this screen can be used. */
    _needsRoll(id) {
        const h = this.handlers;
        return !!(this.chair && !this.chair.frozen && h.isSeated && h.isSeated() && !this._chairAt(id));
    }

    /** Roll the chair to a screen (`instant` snaps it there — used by tests and the editor). */
    seatAt(id, instant = false) {
        const g = this._seatGoal(id);
        if (!g || !this.chair) return false;
        if (instant) {
            this.chair.snapTo(g.x, g.z, g.yaw);
            this._refreshChairBoxes();
        } else this.chair.rollTo(g.x, g.z, g.yaw);
        return true;
    }

    /** Per-frame hook (called from WorldApp): animations, screens, balls and effects. */
    update(dt) {
        this._updateDoor(dt);
        this._updateCurtains(dt);
        this._updateScreenPower(dt);
        if (this.computerOn) for (const id in this.screens) this.screens[id].app.update(dt);
        if (this.arcade) this.arcade.update(dt);
        this._updateChair(dt);
        tickPosterLights(this.posters, dt);
        if (this.physics) this.physics.update(dt);
        if (this.cube) this.cube.update(dt);
        if (this.steam) {
            if (this.steamBody) this.steam.origin.copy(this.steamBody.anchor).add(this.steamOffset);
            this.steam.update(dt);
        }
        this._dayCheckIn -= dt;
        if (this._dayCheckIn <= 0) {
            this._dayCheckIn = 60;
            this._checkDayNight();
        }
    }

    _updateDoor(dt) {
        const a = this.slidingDoorAnim;
        if (!a || !this.doorPanels) return;
        a.t = Math.min(1, a.t + dt / a.dur);
        const e = a.t < 0.5 ? 2 * a.t * a.t : 1 - Math.pow(-2 * a.t + 2, 2) / 2; // easeInOutQuad
        for (let i = 0; i < this.doorPanels.length; i++) {
            const from = this.doorFromZ[i];
            this.doorPanels[i].position.z = from + (this.doorTargetZ[i] - from) * e;
        }
        if (a.t >= 1) this.slidingDoorAnim = null;
    }

    _updateCurtains(dt) {
        const a = this.curtainAnim;
        if (!a || !this.curtainL) return;
        a.t = Math.min(1, a.t + dt / a.dur);
        const e = a.t < 0.5 ? 2 * a.t * a.t : 1 - Math.pow(-2 * a.t + 2, 2) / 2;
        const f = this.curtainsOpen ? e : 1 - e;  // 0 = closed .. 1 = open
        const bunch = 1 - 0.62 * f;                // panels gather as they open
        this.curtainL.position.z = this._curtainClosedZ[0] + (this._curtainOpenZ[0] - this._curtainClosedZ[0]) * f;
        this.curtainR.position.z = this._curtainClosedZ[1] + (this._curtainOpenZ[1] - this._curtainClosedZ[1]) * f;
        this.curtainL.scale.x = bunch;
        this.curtainR.scale.x = bunch;
        this.curtainFrac = f;
        this._updateDaylight();
        if (a.t >= 1) this.curtainAnim = null;
    }

    // ---- models ----
    async _loadFloorModel(name, entry) {
        entry = { ...entry, id: `MODELS.${name}` };
        const g = await this.loader.loadModel(entry, { groundY: entry.groundY ?? 0 });
        if (!g) return;
        this.group.add(g);
        this.models[name] = g;
        if (name === 'desk') {
            const box = new THREE.Box3().setFromObject(g);
            this.deskFrontZ = box.max.z;
            // The model has a raised edge above its tabletop, so its box top isn't
            // the surface: drop a ray onto the middle of the desk to find it.
            g.updateMatrixWorld(true);
            const ray = new THREE.Raycaster(
                new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y + 1, (box.min.z + box.max.z) / 2),
                new THREE.Vector3(0, -1, 0),
            );
            const hit = ray.intersectObject(g, true)[0];
            this.deskTopY = hit ? hit.point.y : box.max.y;
        }
        this._registerInteractable(entry, g);
    }

    async _loadDeskModel(name, entry) {
        const z = DESK.position.z + (entry.deskZOffset || 0);
        entry = { ...entry, z, id: `MODELS.${name}` };
        const g = await this.loader.loadModel(entry, { groundY: this.deskTopY + (entry.raiseAboveDesk || 0) });
        if (!g) return;
        this.group.add(g);
        this.models[name] = g;
        const h = this.handlers;
        if (name === 'monitor') {
            // The curved glass runs a small desktop (contact card, terminal, notes...).
            this._mountScreen(g, 'Curved_Monitor_MAT_Screen_0', 'desktop', (aspect) => new DesktopApp(aspect, {
                onZoom: () => h.onScreenZoom && h.onScreenZoom('desktop'),
                isZoomed: () => !!(h.isZoomed && h.isZoomed('desktop')),
                onPower: () => this.setComputerPower(false),
            }));
            this._computeSeatedView(g);
        } else if (name === 'monitor2') {
            this._mountScreen(g, 'monitor_TelaLed_0', 'projects', (aspect) => new ProjectsApp(aspect));
            this._mountScreen(g, 'monitor2_TelaLed_0', 'chat', (aspect) => new ChatApp(aspect, { textProxy: h.textProxy }));
        } else if (name === 'server') {
            this._setupTowerGlow(g);
        } else if (name === 'keyboard' || name === 'mouse') {
            this._collectPcGlow(g);
        }
        this._registerInteractable(entry, g);
    }

    /**
     * Run a canvas app on the named screen mesh of a placed monitor. The screen is
     * registered before its monitor, so it wins the pick wherever the two overlap.
     * Seated: click / hover / wheel use it in place; double-click zooms in.
     * Zoomed in: dragging scrolls it too.
     */
    _mountScreen(group, meshName, id, makeApp) {
        group.updateMatrixWorld(true);
        let mesh = null;
        group.traverse((o) => { if (o.isMesh && o.name === meshName) mesh = o; });
        if (!mesh) {
            console.warn('[World] screen mesh not found:', meshName);
            return;
        }
        let app = null;
        const info = applyScreenTexture(mesh, (aspect) => {
            app = makeApp(aspect);
            return app.texture;
        });
        if (!app || !info) return;
        app.onChange = () => this.interactables.invalidateHover();
        this.screens[id] = { app, mesh, info };

        const h = this.handlers;
        const zoomed = () => !!(h.isZoomed && h.isZoomed(id));
        const on = () => this.computerOn;
        const canvasY = (hit) => (1 - hit.uv.y) * app.h;
        let lastY = null;
        this.interactables.register({
            object3D: mesh,
            prompt: () => {
                if (!on()) return 'Click to turn the computer on';
                if (!zoomed() && this._needsRoll(id)) return id === 'desktop' ? 'Click to roll back to the main monitor' : 'Click to roll your chair over to this screen';
                return null;
            },
            states: [State.SEATED, State.MONITOR],
            highlight: false,
            onClick: (hit) => {
                if (!on()) {
                    this.setComputerPower(true);
                } else if (!zoomed() && this._needsRoll(id)) {
                    this.seatAt(id);                 // the chair glides over first; the next click uses the screen
                } else if (hit && hit.uv) {
                    app.click(hit.uv);
                }
            },
            onHoverMove: (hit) => !!(on() && !this._needsRoll(id) && hit && hit.uv && app.hover(hit.uv)),
            onHoverLeave: () => app.leave(),
            onWheel: (dy, hit) => {
                if (!on() || this._needsRoll(id) || !hit || !hit.uv) return false;
                app.wheel(dy, hit.uv);
                return true;
            },
            onDoubleClick: () => on() && h.onScreenZoom && h.onScreenZoom(id),
            // Seated, a drag still looks around; zoomed in, it scrolls the screen.
            onPress: (hit) => {
                if (!on() || !zoomed() || !hit || !hit.uv) return false;
                lastY = canvasY(hit);
                return true;
            },
            onGrabMove: ({ hit }) => {
                if (!hit || !hit.uv || lastY === null) return;
                const y = canvasY(hit);
                app.drag(y - lastY);
                lastY = y;
            },
            onGrabEnd: (_e, info2) => {
                lastY = null;
                return !!(info2 && info2.moved);   // a real drag isn't also a click
            },
        });
    }

    _computeSeatedView(monitorGroup) {
        const box = new THREE.Box3().setFromObject(monitorGroup);
        const c = box.getCenter(new THREE.Vector3());
        const width = box.max.x - box.min.x;
        // Far enough back that the whole curved screen fits the view (about ±36°),
        // looking slightly down so the keyboard edge of the desk shows too.
        const dist = Math.max(1.0, width / 2 / Math.tan(THREE.MathUtils.degToRad(36)));
        this.seatedView = {
            eye: { x: c.x, y: c.y + 0.1, z: box.max.z + dist },
            look: { x: c.x, y: c.y - 0.05, z: c.z },
        };
    }

    _registerInteractable(entry, group) {
        if (!entry.interactable) return;
        const h = this.handlers;
        const map = {
            monitor: {
                prompt: () => (this.computerOn ? 'Click to zoom in on the screen' : 'Click to turn the computer on'),
                states: [State.SEATED],
                onClick: h.onMonitor && (() => {
                    if (!this.computerOn) this.setComputerPower(true);
                    else if (this._needsRoll('desktop')) this.seatAt('desktop');
                    else h.onMonitor();
                }),
            },
            chair: { prompt: 'Click to sit down', states: [State.WALKING], onClick: h.onChair },
            // The tower is being kept for the Motherboard City idea, so it only shows a teaser.
            server: { prompt: 'Click to enter the machine', states: [State.SEATED, State.WALKING], onClick: h.onServer },
        };
        const cfg = map[entry.interactable];
        if (cfg && cfg.onClick) {
            this.interactables.register({
                object3D: group,
                prompt: cfg.prompt,
                states: cfg.states,
                onClick: cfg.onClick,
            });
        }
    }

    dispose() {
        for (const s of Object.values(this.screens)) s.app.dispose?.();
        this.arcade?.dispose?.();
        if (this.physics) this.physics.enabled = false;
        this.scene.remove(this.group);
        this.group.traverse((o) => {
            if (!o.isMesh) return;
            o.geometry?.dispose?.();
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            mats.forEach((m) => {
                if (!m) return;
                m.map?.dispose?.();
                m.normalMap?.dispose?.();
                m.roughnessMap?.dispose?.();
                m.aoMap?.dispose?.();
                m.emissiveMap?.dispose?.();
                m.dispose?.();
            });
        });
    }
}
