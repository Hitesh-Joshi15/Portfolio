// ===================================
// WORLD — CREDITS CARD
// Content for the room's "Credits" button: who made every 3D model (the figures first, then
// the rest of the room) with links to the source and the licence. The data lives in
// config/credits.js.
// ===================================

import { FIGURINES } from '../config/models.js';
import { figureCredits, roomCredits } from '../config/credits.js';

/** Content for the InfoPanel: the figures first, then the rest of the room. */
export function creditsPanel() {
    const figures = figureCredits(FIGURINES.map((f) => f.credit)).map((c) => ({
        title: c.title,
        meta: `by ${c.author}`,
        text: '',
        links: [{ href: c.url, label: 'Sketchfab' }, { href: c.license.url, label: c.license.name }],
    }));
    const room = roomCredits().map((c) => ({
        title: c.title,
        meta: `by ${c.author}`,
        text: `In the room: ${c.used}`,
        links: [{ href: c.url, label: 'Sketchfab' }, { href: c.license.url, label: c.license.name }],
    }));
    return {
        title: 'Credits',
        subtitle: 'The 3D models in this room',
        icon: 'fas fa-heart',
        accent: '#ffc247',
        intro: 'Every 3D model here was made by someone else and shared on Sketchfab — thank you! They were scaled and placed for this room, and a few were recoloured or split into parts (the bed\'s pillows and lamps, for example). Some files were also re-saved with smaller textures, without changing how they look.\n\nThe characters belong to their original creators and studios; these are fan-made models, shown as decoration.',
        sections: [
            { heading: 'Figures', items: figures },
            { heading: 'The rest of the room', items: room },
        ],
    };
}
