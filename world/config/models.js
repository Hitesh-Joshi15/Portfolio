// ===================================
// WORLD — MODELS MANIFEST
// One entry per GLB with placement info. These numbers are meant to be TUNED
// after seeing the room (models come in unknown scale/orientation), so keep
// them here in one place.
//
// Placement:
//   fitWidth / fitHeight / fitMax — auto-scale so that dimension matches (metres)
//   x, z            — floor position (metres). y is derived (sits on floor).
//   onDesk: true    — sits on the desk's real tabletop (measured by a downward ray, not
//                     the model's box top); z is DESK.position.z + deskZOffset,
//                     raiseAboveDesk (optional) lifts it above the desk surface
//   rotationY       — yaw in radians
//   rotationX/Z     — tip a model authored lying down (applied before the yaw)
//   scaleX/Y/Z      — stretch after the fit, in the model's own (pre-yaw) axes
//   copies (EXTRAS) — extra instances of the same model: each item overrides
//                     any placement key (x, z, y, groundY, rotationY, fit*, scale*)
//                     and may add `tint` (hex colour; `tintMaterial` limits it to
//                     one material by name). The GLB downloads once.
//   SHELF_BOOKS     — rows / stacks of coloured books generated from book.glb
//   POSTERS         — framed wall pictures (each has a picture light: click it to switch the
//                     light, double-click to see the poster large)
//   RUG / DESK_LAMP — the floor rug and the switchable lamp on the desk
// ===================================

import { DESK } from './layout.js';

const deskZ = DESK.position.z;

export const MODELS = {
    // --- floor-standing ---
    desk: {
        url: 'world/objects/table.glb',
        fitSize: { x: DESK.size.w, y: DESK.size.h, z: DESK.size.d }, x: 0, z: deskZ, rotationY: 0,
        interactable: false,
    },
    chair: {
        url: 'world/objects/gaming_chair.glb',
        fitHeight: 1.3, scaleX: 1.1, scaleY: 1.12, scaleZ: 1.1,
        x: -0.55, deskGap: 0.32, rotationY: Math.PI, // z = the desk's front edge + deskGap
        interactable: 'chair',
    },

    // --- on the desk: left -> right = [tower, curved monitor, dual monitors] ---
    server: {
        url: 'world/objects/CPU_Server.glb',
        fitHeight: 0.66, x: -1.7, deskZOffset: -0.02, onDesk: true, rotationY: 0,
        interactable: 'server', // reserved for the future "motherboard city"; for now a click shows "coming soon"
    },
    // Super-ultrawide curved monitor. The glowing panel is the model's own curved
    // MAT_Screen surface, re-UV'd in RoomScene so the texture fits it. (With the
    // -90° yaw, scaleZ widens it and scaleY makes it taller.)
    monitor: {
        url: 'world/objects/curved_monitor.glb',
        fitWidth: 1.45, scaleY: 1.3, scaleZ: 1.3, x: -0.55, deskZOffset: -0.41, onDesk: true, rotationY: -Math.PI / 2,
        interactable: 'monitor', // its screen runs the desktop app (world/screens/DesktopApp.js)
    },
    // A 16:9 landscape monitor (projects browser) plus an angled portrait monitor (chat).
    monitor2: {
        url: 'world/objects/two_monitors.glb',
        fitWidth: 1.627, x: 1.22, deskZOffset: -0.05, onDesk: true, rotationY: -0.384,
        interactable: false,
    },

    // front row: keyboard + mouse in front of the chair; mug left, cube right
    keyboard: {
        url: 'world/objects/keyboard.glb',
        fitWidth: 0.9, scaleX: 1.1, scaleY: 1.1, scaleZ: 1.1, x: -0.64, deskZOffset: 0.42, onDesk: true, rotationY: 0,
        interactable: false,
    },
    mousepad: {
        url: 'world/objects/mousepad.glb',
        fitWidth: 0.48, x: 0.2, deskZOffset: 0.42, onDesk: true, rotationY: 0,
        interactable: false,
    },
    mouse: {
        url: 'world/objects/mouse.glb',
        fitWidth: 0.084, x: 0.22, deskZOffset: 0.42, onDesk: true, raiseAboveDesk: 0.005, rotationY: 0, // rests on the pad
        interactable: false,
    },
    mug: {
        url: 'world/objects/coffee_mug.glb',
        fitHeight: 0.165, x: -1.33, deskZOffset: 0.31, onDesk: true, rotationY: 0.1047,
        interactable: false,
    },
    cube: {
        url: 'world/objects/rubiks_cube.glb',
        fitMax: 0.105, x: 1.19, deskZOffset: 0.42, onDesk: true, rotationY: 0.3,
        interactable: false,
    },
};

// All the remaining room props. Floor items sit on the floor; items with a
// `y` are mounted at that centre height (wall / ceiling); `groundY` rests the
// model's base on that height instead of the floor (shelves, TV unit).
// `solid: true` makes the walker collide with the model's measured footprint.
export const EXTRAS = {
    // bed.glb includes the two nightstands + lamps (and a rug), so the fit width
    // covers the whole set. Headboard against the left (-X) wall, under frame3.
    bed:          { url: 'world/objects/bed.glb',          fitWidth: 3.618, x: -3.65, z: 2.83, rotationY: 0, solid: true },
    bookshelf1:   { url: 'world/objects/bookshelf_1.glb',  fitHeight: 1.8,  x: -4.78, z: -3,   rotationY: Math.PI / 2, solid: true },
    // Turned to stand against the back (-Z) wall, meeting bookshelf1 in the corner.
    bookshelf2:   { url: 'world/objects/bookshelf_2.glb',  fitHeight: 1.8,  x: -4.14, z: -4.73, rotationY: Math.PI * 1.5, solid: true },
    // Gym corner (back-right, against the far -Z wall right of the desk), clear of the
    // balcony opening (z -3.8..3.8). fitMax caps the LARGEST dimension (fitHeight on
    // a flat/wide model would scale it up massively).
    homeGym1:     { url: 'world/objects/home_gym_1.glb',   fitMax: 1.7,  x: 4.11, z: -4.38, rotationY: 0, solid: true },
    homeGym2:     { url: 'world/objects/home_gym_2.glb',   fitHeight: 2.1, scaleY: 1.11, x: 3.43, z: -4.7, rotationY: Math.PI * 1.5, solid: true },
    // Wall-mounted pull-up bar above the gym: its wall plate goes flat against the
    // right (+X) wall, in the solid strip behind the balcony opening.
    pullUps:      { url: 'world/objects/pull_ups.glb',     fitMax: 1.05, scaleX: 0.95, scaleY: 0.94, x: 4.56, z: -4.46, y: 2.6, rotationY: Math.PI * 1.5 },
    // Sports corner in the front-right corner (+X / +Z walls). The ball pack is split
    // into real-size balls and the crate / shelf are built in RoomScene
    // (_buildSportsCorner); the bat and racket are plain models.
    cricketBat:   { url: 'world/objects/cricket_bat.glb',  fitMax: 0.99, x: 4.24, z: 4.84, rotationZ: 0.2, rotationY: Math.PI / 2 },
    badminton:    { url: 'world/objects/badminton.glb',    fitMax: 0.68, x: 4.96, z: 4.89, y: 1.41, rotationX: Math.PI / 2, rotationY: Math.PI / 2 },
    wallTv:       { url: 'world/objects/wall_tv.glb',      fitWidth: 2.64, x: 0, z: 4.92, y: 2.0, rotationY: Math.PI },
    // Consoles sit on the procedural TV unit (TV_UNIT in layout.js).
    xbox:         { url: 'world/objects/xbox.glb',         fitWidth: 0.462, x: -0.95, z: 4.73, groundY: 0.45, rotationY: Math.PI },
    playstation:  { url: 'world/objects/playstation_5.glb', fitHeight: 0.418, x: 0.05, z: 4.73, groundY: 0.45, rotationY: Math.PI },
    xboxSeries:   { url: 'world/objects/xbox_series_x.glb', fitHeight: 0.341, x: 0.95, z: 4.73, groundY: 0.45, rotationY: Math.PI },
    ac:           { url: 'world/objects/ac.glb',           fitWidth: 0.55, scaleY: 0.7, scaleZ: 0.7, x: 4.82, z: 0, y: 3.2, rotationY: -Math.PI / 2 },
    ceilingFan:   { url: 'world/objects/ceiling_fan.glb',  fitWidth: 1.3,   x: 0,    z: 0,    y: 3.5, rotationY: 0 },
    frame1:       { url: 'world/objects/picture_frame_1.glb', fitHeight: 0.6, x: -4.95, z: -2.9, y: 2.47, rotationY: Math.PI / 2 },
    frame2:       { url: 'world/objects/picture_frame_2.glb', fitHeight: 0.6, x: -3.1,  z: 4.95, y: 2.47, rotationY: Math.PI },
    frame3:       { url: 'world/objects/picture_frame_3.glb', fitHeight: 0.6, x: -4.96, z: 2.80, y: 2.47, rotationY: Math.PI / 2 },
    plant:        { url: 'world/objects/small_plant.glb',  fitHeight: 0.5,  x: 1.92, z: 4.73, rotationY: 0,
        copies: [{ x: 3.28, rotationY: Math.PI }] }, // one each side of the door
    // Trophies live in the bookshelf cubbies (bookshelf1 floors: 0.938 / 1.485,
    // bookshelf2 floors: 0.9 / 1.35 / 1.373). Copies come in gold, silver and bronze;
    // `tintMaterial` recolours only the cup, not the base. trophy_2's cup is a painted gold
    // texture, so `tintFlat` swaps the texture for the plain colour.
    trophy1:      { url: 'world/objects/trophy_1.glb',     fitHeight: 0.26, x: -4.81, z: -3.98, groundY: 0.94, rotationY: Math.PI / 2,
        tint: 0xd4af37, tintMaterial: 'gold',
        copies: [
            { fitHeight: 0.18, x: -4.81, z: -3.37, tint: 0xb87333, tintMaterial: 'gold' },
            { fitHeight: 0.26, x: -4.79, z: -2.42 },
            { fitHeight: 0.3, x: -4.365, z: -4.74, groundY: 1.35, rotationY: 0 },
        ] },
    trophy2:      { url: 'world/objects/trophy_2.glb',     fitHeight: 0.24, x: -4.79, z: -3.56, groundY: 0.94, rotationY: Math.PI / 2,
        tint: 0xd4af37, tintMaterial: 'Material.001', tintFlat: true,
        copies: [
            { fitHeight: 0.2, z: -3.755, tint: 0xc8ccd4 },
            { fitHeight: 0.34, z: -3.35, groundY: 1.485 },
            { fitHeight: 0.17, z: -1.72, groundY: 0.675, tint: 0xb87333 },
            { fitHeight: 0.26, x: -4.0, z: -4.72, groundY: 0.9, rotationY: 0, tint: 0xc8ccd4 },
        ] },
    book:         { url: 'world/objects/book.glb',         fitMax: 0.24,    x: -4.8, z: -1.72, groundY: 1.18, rotationY: 0.4,
        tint: 0x2f5d8a, tintMaterial: 'Architexture' },
    // Balcony lives OUTSIDE, seen through the opening in the right (+X) wall.
    //   scaleY  = squash HEIGHT only (length/depth stay from fitWidth)
    //   groundY = sink it so the walkable floor lines up with the room floor
    //   rotationY flipped so the railing faces OUT, away from the room
    //   scaleX  = stretch LENGTH along the wall (world Z) to span the opening
    balcony:      { url: 'world/objects/balcony.glb',      fitWidth: 3.2,   x: 6.6,  z: 0,    rotationY: Math.PI / 2, groundY: -0.7, scaleY: 0.25, scaleX: 1.1 },
    door:         { url: 'world/objects/door.glb',         fitHeight: 2.15, x: 2.6,  z: 5,    rotationY: Math.PI },
    // (the sliding door is built procedurally in RoomScene._buildSlidingDoor)
    // The room's only ceiling-mounted light is the wall tube; no extra ceiling fixture.
    // Balcony overhead light fixture, mounted just under the white cover.
    balconyLight: { url: 'world/objects/modern_interior_ceiling_light.glb', fitWidth: 0.95, x: 6.15, z: 0, y: 3.55, rotationY: 0 },
};

// Books filling the two bookshelves, generated from book.glb with coloured covers
// (objects/shelfBooks.js). Each entry is ONE object (the room editor moves a whole
// row / stack): x/z = its centre, groundY = the shelf floor it stands on.
//   row   — upright books side by side along `length` metres, spines to the front;
//           `height` = [min, max] book height. rotationY: π/2 on bookshelf1 (left
//           wall, spines face +X), 0 on bookshelf2 (back wall, spines face +Z).
//   stack — `count` books lying flat, `size` = [min, max] book length.
//   seed  — picks the colours / heights / thicknesses (change it to reshuffle).
//   topic — what clicking the books opens: 'skills' | 'experience' | 'projects' |
//           'education' | 'credentials' (built from data/chatbot/*.json).
const S1 = Math.PI / 2;
export const SHELF_BOOKS = [
    // bookshelf1 — top boxes (floor 1.485)
    { x: -4.73,  z: -4.24,  groundY: 1.485, rotationY: S1, length: 0.42, height: [0.21, 0.27], seed: 1, topic: 'skills' },
    { x: -4.77,  z: -3.86,  groundY: 1.485, rotationY: S1, stack: true, count: 3, size: [0.2, 0.25], seed: 2, topic: 'skills' },
    { x: -4.74,  z: -2.88,  groundY: 1.485, rotationY: S1, length: 0.2, height: [0.24, 0.3], seed: 3, topic: 'skills' },
    { x: -4.7,   z: -2.53,  groundY: 1.485, rotationY: S1, length: 0.34, height: [0.15, 0.185], seed: 4, topic: 'skills' },
    { x: -4.77,  z: -2.24,  groundY: 1.485, rotationY: S1, stack: true, count: 2, size: [0.18, 0.2], seed: 5, topic: 'skills' },
    // bookshelf1 — middle level (floor 0.938) and the box tops
    { x: -4.745, z: -3.12,  groundY: 0.938, rotationY: S1, length: 0.18, height: [0.26, 0.31], seed: 6, topic: 'experience' },
    { x: -4.74,  z: -2.785, groundY: 0.938, rotationY: S1, length: 0.33, height: [0.23, 0.3], seed: 7, topic: 'experience' },
    { x: -4.72,  z: -2.12,  groundY: 1.18,  rotationY: S1, length: 0.18, height: [0.2, 0.25], seed: 8, topic: 'experience' },
    { x: -4.79,  z: -1.73,  groundY: 1.198, rotationY: S1 + 0.35, stack: true, count: 2, size: [0.21, 0.23], seed: 9, topic: 'experience' },
    { x: -4.7,   z: -2.03,  groundY: 0.938, rotationY: S1, length: 0.36, height: [0.17, 0.2], seed: 10, topic: 'experience' },
    { x: -4.77,  z: -2.05,  groundY: 0.675, rotationY: S1, stack: true, count: 4, size: [0.2, 0.24], seed: 11, topic: 'experience' },
    // bookshelf1 — low boxes
    { x: -4.745, z: -2.855, groundY: 0.27,  rotationY: S1, length: 0.2, height: [0.26, 0.32], seed: 12, topic: 'projects' },
    { x: -4.735, z: -2.56,  groundY: 0.501, rotationY: S1, length: 0.26, height: [0.22, 0.28], seed: 13, topic: 'projects' },
    { x: -4.77,  z: -2.5,   groundY: 0.27,  rotationY: S1, stack: true, count: 3, size: [0.24, 0.27], seed: 14, topic: 'projects' },
    { x: -4.7,   z: -2.23,  groundY: 0.27,  rotationY: S1, length: 0.2, height: [0.16, 0.19], seed: 15, topic: 'projects' },
    { x: -4.77,  z: -2.42,  groundY: 0.022, rotationY: S1, stack: true, count: 4, size: [0.22, 0.26], seed: 16, topic: 'projects' },
    // bookshelf2 — empty cubbies
    { x: -3.925, z: -4.63,  groundY: 1.373, rotationY: 0, length: 0.34, height: [0.24, 0.3], seed: 17, topic: 'education' },
    { x: -3.84,  z: -4.62,  groundY: 0.9,   rotationY: 0, stack: true, count: 3, size: [0.15, 0.17], seed: 18, topic: 'education' },
    { x: -4.33,  z: -4.64,  groundY: 0.45,  rotationY: 0, length: 0.28, height: [0.25, 0.32], seed: 19, topic: 'credentials' },
    { x: -3.95,  z: -4.67,  groundY: 0.023, rotationY: 0, stack: true, count: 3, size: [0.26, 0.3], seed: 20, topic: 'credentials' },
];

// Textures for the room surfaces.
export const TEXTURES = {
    floor: {
        color: 'world/objects/Tiles028_1K-JPG/Tiles028_1K-JPG_Color.webp',
        normal: 'world/objects/Tiles028_1K-JPG/Tiles028_1K-JPG_NormalGL.webp',
        roughness: 'world/objects/Tiles028_1K-JPG/Tiles028_1K-JPG_Roughness.webp',
        ao: 'world/objects/Tiles028_1K-JPG/Tiles028_1K-JPG_AmbientOcclusion.webp',
        repeat: 6, // tile count across the floor
    },
    nightSky: 'world/objects/NightSkyHDRI002_2K/NightSkyHDRI002_2K_TONEMAPPED.webp',
    moon: 'world/objects/moon.webp',
    // 360° equirectangular environments for the balcony sky dome (ground + horizon + sky).
    // offset = horizontal rotation of the panorama (0..1 = a full turn; negative = other way).
    environments: [
        { url: 'world/objects/Mountain_2K/DaySkyHDRI009A_2K_TONEMAPPED.webp', offset: 0.45 }, // turn the village to the front
        { url: 'world/objects/Coast_2K/DayEnvironmentHDRI070_2K_TONEMAPPED.webp', offset: 0 },
        { url: 'world/objects/NightSkyHDRI002_2K/NightSkyHDRI002_2K_TONEMAPPED.webp', offset: 0, night: true },
    ],
    // Which environment the balcony shows by local time (06:00–18:00 = day).
    // Override for testing with world.html?time=day or ?time=night.
    dayEnvironment: 0,
    nightEnvironment: 2,
};

// Wall posters: a framed picture with a click-to-enlarge view. `image` is the
// file to show; until it exists, a drawn placeholder appears instead.
// x/z = centre on the wall, y = centre height, width/height in metres,
// rotationY turns it to face into the room (-π/2 = on the right (+X) wall, π = on the front
// (+Z) wall, 0 = on the back (-Z) wall). The room editor can move / resize these (scaleX /
// scaleY stretch the frame). `quote` (optional) is shown under the enlarged poster — used here
// only for the English meaning of the Sanskrit / Hindi lines, as the artwork already carries
// its own text. Images are 1200 px wide; the room shrinks them to 1024 px on the long side.
export const POSTERS = [
    // Gym corner, on the white wall beside the pull-up bar.
    {
        title: 'Ultra Instinct Goku',
        image: 'images/posters/Goku.webp',
        x: 4.985, y: 1.45, z: -4.4, width: 0.69, height: 0.947, rotationY: -Math.PI / 2,
    },
    // Sports corner, on the front wall above the ball shelf.
    {
        title: 'Naruto Uzumaki — Six Paths Sage Mode',
        image: 'images/posters/Naruto.webp',
        x: 4.35, y: 1.95, z: 4.985, width: 0.62, height: 0.827, rotationY: Math.PI,
    },
    // Back wall, between the desk and the gym machines.
    {
        title: 'Salute to the Indian Army',
        image: 'images/posters/Army.webp',
        x: 2.5, y: 1.75, z: -4.985, width: 0.78, height: 0.439, rotationY: 0,
    },
    // Sports corner, front wall beside the Naruto poster (same size and height).
    {
        title: 'Chase the horizon',
        image: 'images/posters/car.webp',
        x: 3.6, y: 1.95, z: 4.985, width: 0.62, height: 0.845, rotationY: Math.PI,
    },
    // Back wall, between the bookshelf and the desk — a matched pair.
    {
        title: 'Lord Krishna',
        image: 'images/posters/Krishna.webp',
        x: -3.24, y: 1.75, z: -4.985, width: 0.62, height: 0.827, rotationY: 0,
        quote: { text: 'Non-violence is the highest duty — and so is the force that defends dharma.', by: 'English meaning · Mahabharata' },
    },
    {
        title: 'Lord Hanuman',
        image: 'images/posters/Hanuman.webp',
        x: -2.44, y: 1.75, z: -4.985, width: 0.62, height: 0.827, rotationY: 0,
        quote: { text: 'All joy is found in your shelter; with you as protector, what is there to fear?', by: 'English meaning · Hanuman Chalisa' },
    },
];

// Photos in the picture frames (EXTRAS.frame1..3). The frame models are empty rings, so each
// photo is a plane sitting in the opening. `opening` = the hole as a fraction of the frame's
// width / height; `focus` = which part of the photo survives the crop (0 = left / top,
// 1 = right / bottom). Clicking a photo opens it large.
export const FRAME_PHOTOS = [
    { frame: 'frame3', title: 'With my parents', image: 'images/photo1.webp', opening: [0.87, 0.87], focus: [0.5, 0.25] },
    { frame: 'frame1', title: 'Me', image: 'images/photo2.webp', opening: [0.78, 0.78], focus: [0.5, 0.15] },
    { frame: 'frame2', title: 'On a hike', image: 'images/photo3.webp', opening: [0.76, 0.84], focus: [0.5, 0.6] },
];

// Two floating display shelves on the left wall, between the bookshelf (ends at z -1.5) and
// the bed (starts at z 0.58) with a hand's width to spare on both sides.
// x = centre of the board (the wall is at x = -5), z = centre along the wall, length along z,
// y = height of the TOP surface. Figures stand on it. The room editor can move them too.
export const FIGURE_SHELVES = [
    { id: 'figureShelf1', x: -4.82, z: -0.46, y: 1.72, length: 1.6, depth: 0.36, accent: 0x22e0ff },
    { id: 'figureShelf2', x: -4.82, z: -0.46, y: 1.2, length: 1.6, depth: 0.36, accent: 0xffb347 },
];

// Collectible figures: real models from Sketchfab (credits in world/config/credits.js, shown
// on the room's Credits card). Each stands on a shelf (index in FIGURE_SHELVES) at z along the
// wall; `x` (optional) overrides the shelf's x. `height` is metres tall; rotationY (default
// π/2) turns it to face into the room — glTF models normally face +Z, so if one looks at the
// wall, add Math.PI. `credit` is the key in credits.js. The layout below comes from the room
// editor.
export const FIGURINES = [
    { id: 'goku', title: 'Goku', credit: 'goku', glb: 'world/objects/goku.glb', shelf: 0, z: -0.28, height: 0.36, rotationY: 5.0615 },
    { id: 'spiderman', title: 'Spider-Man', credit: 'spiderman', glb: 'world/objects/the_amazing_spiderman.glb', shelf: 1, z: -0.68, height: 0.36 },
    { id: 'batman', title: 'Batman', credit: 'batman', glb: 'world/objects/the_batman.glb', shelf: 1, z: -1.05, height: 0.36 },
    { id: 'miku', title: 'Hatsune Miku', credit: 'miku', glb: 'world/objects/hatsune_miku.glb', shelf: 1, z: -0.28, height: 0.36 },
    { id: 'hinata', title: 'Hinata', credit: 'hinata', glb: 'world/objects/hinata_hyuga.glb', shelf: 1, x: -4.77, z: 0.11, height: 0.36, rotationY: 0.7854 },
    { id: 'naruto', title: 'Naruto', credit: 'naruto', glb: 'world/objects/naruto-sage.glb', shelf: 0, z: -0.65, height: 0.36 },
    { id: 'luffy', title: 'Luffy', credit: 'luffy', glb: 'world/objects/luffy_one_piece.glb', shelf: 0, z: 0.1, height: 0.36 },
    { id: 'ichigo', title: 'Ichigo', credit: 'ichigo', glb: 'world/objects/fully_hollowfied_ichigo.glb', shelf: 0, z: -1.03, height: 0.36 },
];

// A woven rug in the open floor in front of the TV (x / z = centre, metres; rotationY turns it).
// Drawn in code (RoomScene._buildRug), so it costs no download.
export const RUG = { x: 0.5, z: 2.3, width: 3.0, depth: 1.9, rotationY: 0 };

// The lamp on the desk's right-hand end: x = along the desk, deskZOffset = forward of the desk's
// centre line (like the models on the desk), rotationY turns which way the shade points.
// It starts off; click it to switch it on.
export const DESK_LAMP = { x: 1.78, deskZOffset: 0.56, rotationY: 2.6 };

// Extra prop models used by the room (lighting).
export const PROPS = {
    tubeLight: 'world/objects/tube_light.glb',
    balls: 'world/objects/balls.glb',
    shuttlecock: 'world/objects/shuttlecock.glb',
};
