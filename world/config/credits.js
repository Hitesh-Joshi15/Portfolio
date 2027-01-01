// ===================================
// WORLD — MODEL CREDITS
// Who made the 3D models in the room. One list feeds the room's Credits button (the card built
// in ui/creditsPanel.js); CREDITS.md at the repo root mirrors it. The Creative Commons licences
// ask for credit, and CC BY 4.0 also asks you to say if a model was changed — the room scales,
// re-positions and now and then recolours or splits models.
// ===================================

export const LICENSES = {
    BY: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    STANDARD: { name: 'Sketchfab Free Standard', url: 'https://sketchfab.com/licenses' },
};
const BY = 'BY', STANDARD = 'STANDARD';

export const sketchfabUrl = (id) => `https://sketchfab.com/3d-models/${id}`;

// The shelf figures. Keys match `credit` in FIGURINES (config/models.js). `url` is the
// model's Sketchfab short link. All are CC BY except Miku (Sketchfab Free Standard: use in
// any work, commercial or not, but the raw file may not be offered for others to download).
export const FIGURE_CREDITS = {
    goku: { title: 'Goku', author: 'Nemix', url: 'https://skfb.ly/6sBIn', license: BY },
    spiderman: { title: 'The Amazing Spiderman', author: 'iqbalmulyawan', url: 'https://skfb.ly/6sRDt', license: BY },
    batman: { title: 'The Batman', author: 'lmmfs.1998', url: 'https://skfb.ly/o6KoE', license: BY },
    miku: { title: 'Hatsune Miku', author: 'Tigerar1', url: sketchfabUrl('hatsune-miku-34f3e7daa4c64c8a8000ae7f90b01ceb'), license: STANDARD },
    hinata: { title: 'Hinata Hyuga', author: 'daghistyuni', url: 'https://skfb.ly/orSVN', license: BY },
    naruto: { title: 'Naruto-sage', author: 'qwits', url: 'https://skfb.ly/o7rVy', license: BY },
    luffy: { title: 'Luffy One Piece', author: 'AnmAn', url: 'https://skfb.ly/wYAt', license: BY },
    ichigo: { title: 'Fully Hollowfied Ichigo', author: 'asifsaj', url: 'https://skfb.ly/6vWTW', license: BY },
};

// Everything else the room loads. `id` is the model's Sketchfab address after /3d-models/.
export const ROOM_CREDITS = [
    { title: 'Gaming Table', author: 'chayaruart', id: 'gaming-table-2813ff817fb34e3dbfe3608fb98370b5', license: BY, used: 'Desk' },
    { title: 'Curved Monitor', author: 'Arnau Rocher Alcayde', id: 'curved-monitor-5aeacd0cc5f649a4b92ce90bca6917e7', license: BY, used: 'Curved monitor' },
    { title: 'Two Monitors', author: 'PedroTwoKey', id: 'two-monitors-126ce70746924eb08daf8930ea51cee8', license: BY, used: 'Side monitors' },
    { title: 'Pc low poly', author: 'Aninha', id: 'pc-low-poly-fe6b3b45c74d44aaacb569cbc368483e', license: BY, used: 'Tower' },
    { title: 'Logitech mechanical gaming keyboard', author: 'BlackCube', id: 'logitech-mechanical-gaming-keyboard-c775d45baf854606931584404d7b9109', license: BY, used: 'Keyboard' },
    { title: 'Gaming Mouse - Free low poly', author: 'LagzDesign', id: 'gaming-mouse-free-low-poly-47f83a631bdc48fcb76e530f5cde3f07', license: BY, used: 'Mouse' },
    { title: 'Mousepad HyperX Speed Edition Fury S Pro', author: 'Aklabikc', id: 'mousepad-hyperx-speed-edition-fury-s-pro-0e9249914643435483dcd745ec7f87c0', license: BY, used: 'Mouse pad' },
    { title: 'Gaming chair', author: 'snjvsngh_negi', id: 'gaming-chair-601afdea98f14c488ee0be0ffb4b92dd', license: BY, used: 'Chair' },
    { title: 'Low Poly Coffee Mug', author: 'KennyT', id: 'low-poly-coffee-mug-6a879d84a86c455c9d393efcec2fc066', license: BY, used: 'Mug' },
    { title: 'Rubik\'s Cube', author: 'explainedlake98', id: 'rubiks-cube-6c7d70a8bda0429d85c34c5489e8f194', license: BY, used: 'Rubik\'s cube' },
    { title: 'Bed 07', author: 'Doaa Sheha', id: 'bed-07-95e58eda71e8438fbf0be4169fefef86', license: BY, used: 'Bed (pillows and lamps split out)' },
    { title: 'Bookshelf', author: 'igor-tkachenko', id: 'bookshelf-f7ee4446491e492b8193fd07d0e81132', license: BY, used: 'Bookshelf' },
    { title: 'Bookshelf', author: 'alvianarif377', id: 'bookshelf-6cdeb78cd91d49ed87434239f95b5544', license: BY, used: 'Corner bookshelf' },
    { title: 'Book', author: 'Eric Fan', id: 'book-fc1b43e332d147edb7dca8f89cffa4d7', license: BY, used: 'Books (recoloured)' },
    { title: 'Small plant in a pot', author: 'Livins', id: 'small-plant-in-a-pot-1c44dd662e1447e28890a75ca6d9507e', license: BY, used: 'Plants' },
    { title: 'Trophy', author: 'JeremyW', id: 'trophy-2e32184ea51d4b50968beaf48aef0d2a', license: BY, used: 'Trophies (recoloured)' },
    { title: 'Trophy', author: 'Urielgc', id: 'trophy-cafed175700143669f1786dd04d84b6b', license: BY, used: 'Trophies (recoloured)' },
    { title: 'Picture Frame', author: 'Velivian Fesothe', id: 'picture-frame-by-velivian-fesothe-9150adf097a24d929840eae6b2903dc4', license: BY, used: 'Photo frame' },
    { title: 'Red Voxel Picture Frame', author: 'Velivian Fesothe', id: 'red-voxel-picture-frame-by-velivian-fesothe-5901332b2312420a8899b6923933e62c', license: BY, used: 'Photo frame' },
    { title: 'Square Picture Frame', author: 'Velivian Fesothe', id: 'square-picture-frame-by-velivian-fesothe-c432cfa8b38e4644ad8a951b3e82b11c', license: BY, used: 'Photo frame' },
    { title: 'Door', author: 'Arnau Rocher Alcayde', id: 'door-d6b9b84b78ae4462a6cf021b412085fe', license: BY, used: 'Door' },
    { title: 'Balcon, balcony, años 30', author: 'mateochoque', id: 'balcon-balcony-anos-30-428476e173c8420ca138ba52d8f3fa58', license: BY, used: 'Balcony' },
    { title: 'AC', author: 'giga', id: 'ac-5394c50890d94351abf4468e979f11b0', license: BY, used: 'Air conditioner' },
    { title: 'Low-Poly Crompton Aura Ceiling Fan', author: 'Ronstu', id: 'low-poly-crompton-aura-ceiling-fan-3760b3a8d54d40efb441c1dde78e0862', license: BY, used: 'Ceiling fan' },
    { title: 'Modern Interior Ceiling Light', author: 'The Exceptionist', id: 'modern-interior-ceiling-light-7feb0e85ef70462893fd98ab12725be3', license: BY, used: 'Balcony light' },
    { title: 'Tube Light', author: 'ROY', id: 'tube-light-c0a1a915abba44319f47c87aa9c1fa52', license: BY, used: 'Wall tube light' },
    { title: 'TV', author: 'CN Entertainment', id: 'tv-1b7eff20a86b4cc692bc4222ac1ac252', license: BY, used: 'TV' },
    { title: 'Xbox', author: 'rubikreef', id: 'xbox-6ded51a4060d49198bc80ed5403718ff', license: BY, used: 'Console' },
    { title: 'XBOX SERIES X', author: 'Abdurhman Aljakthami', id: 'xbox-series-x-29460c063c7b4046aea8be633f90210e', license: BY, used: 'Console' },
    { title: 'Playstation 5 Digital Lowpoly', author: 'amine.boymtrane', id: 'playstation-5-digital-lowpoly-fc7c2aad7dd641c29194088cc7fbf058', license: BY, used: 'Console' },
    { title: 'home gym equipment', author: 'cezarmanea22', id: 'home-gym-equipment-d7e45f51deed4e28b78c9d111899d05f', license: BY, used: 'Gym corner' },
    { title: 'simulator crossover GYM', author: 'scletron2018', id: 'simulator-crossover-gym-590f4ffc443c48ee8ac7ae486ffd38af', license: BY, used: 'Gym corner' },
    { title: 'FREE LowPoly Crossfit - Pull Ups', author: '3DLAND', id: 'free-lowpoly-crossfit-pull-ups-8663988fb0de490e97beafd79b806e20', license: BY, used: 'Pull-up bar' },
    { title: 'Cricket BAT 3D model SS', author: 'knitro_vedant', id: 'cricket-bat-3d-model-ss-757ec245077b4957820ad84ee746ecd6', license: BY, used: 'Cricket bat' },
    { title: 'Badminton from Poly by Google', author: 'IronEqual', id: 'badminton-from-poly-by-google-e5bc00cffa4c4aec84006affcad2cdb1', license: BY, used: 'Badminton racket' },
    { title: '3December 2021 Day 13: Sport', author: 'Liberi Arcano', id: '3december-2021-day-13-sport-40d2e7afca9f4d3d94cd16038a190333', license: BY, used: 'Sports balls' },
    { title: 'Shuttlecock', author: 'Alex Petuhov', id: 'shuttlecock-c3e9b43766314a6186a0c92d1769980d', license: BY, used: 'Shuttlecocks' },
];

/** Figure credits in shelf order (each once), as { title, author, url, license: {name,url} }. */
export function figureCredits(keys) {
    return keys.filter((k, i) => FIGURE_CREDITS[k] && keys.indexOf(k) === i).map((k) => {
        const c = FIGURE_CREDITS[k];
        return { ...c, license: LICENSES[c.license] };
    });
}

/** Room credits as { title, author, url, used, license: {name,url} }. */
export function roomCredits() {
    return ROOM_CREDITS.map((c) => ({ ...c, url: sketchfabUrl(c.id), license: LICENSES[c.license] }));
}
