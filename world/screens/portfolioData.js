// ===================================
// WORLD — PORTFOLIO DATA
// Reads the public chatbot knowledge base (data/chatbot/*.json) once and turns
// it into what the room shows: the shelf books' panels, the trophies, and the
// desk computer's pages. Everything degrades to a short message if a file
// can't be loaded (e.g. opened from disk).
// ===================================

import { loadJSON } from './CanvasScreen.js';

const BASE = 'data/chatbot/';

const SKILL_GROUPS = {
    languages: 'Languages',
    backend: 'Backend',
    ai: 'AI & ML',
    tools: 'Tools',
    practices: 'Practices',
    methodologies: 'Ways of working',
};

const STATUS = {
    current: 'Using now',
    occasional: 'Now and then',
    exploring: 'Learning',
    past: 'Used before',
};

// Project id -> the illustration set in images/projects/.
const PROJECT_IMAGE = {
    'project.portfolio': 'portfolio',
    'project.digit-recognition': 'digit-recognition',
    'project.parkspot': 'parkspot',
    'project.dtoy': 'dtoy-vr',
    'project.virtual-meetup': 'virtual-meetup',
    'project.ecommerce': 'e-commerce',
};

export async function loadPortfolio() {
    const [profile, skills, experience, education, credentials, projects] = await Promise.all(
        ['profile', 'skills', 'experience', 'education', 'credentials', 'projects'].map((n) => loadJSON(`${BASE}${n}.json`)),
    );
    return {
        profile: profile && profile.profile,
        skills: (skills && skills.skills) || [],
        experience: (experience && experience.records) || [],
        education: (education && education.records) || [],
        recognitions: (credentials && credentials.recognitions) || [],
        credentials: (credentials && credentials.credentials) || [],
        projects: ((projects && projects.projects) || []).map((p) => ({
            ...p,
            image: (p.media && p.media.path) || (PROJECT_IMAGE[p.id] ? `images/projects/${PROJECT_IMAGE[p.id]}-1.webp` : null),
            images: [
                ...(p.media && p.media.path ? [p.media.path] : []),
                ...(PROJECT_IMAGE[p.id] ? [1, 2, 3, 4].map((n) => `images/projects/${PROJECT_IMAGE[p.id]}-${n}.webp`) : []),
            ],
        })),
    };
}

/** Skills grouped by category, in a stable order: [{ id, label, skills: [{ name, status }] }]. */
export function groupSkills(skills) {
    const out = [];
    for (const [id, label] of Object.entries(SKILL_GROUPS)) {
        const list = skills.filter((s) => s.category === id);
        if (list.length) out.push({ id, label, skills: list.map((s) => ({ name: s.name, status: s.status, statusLabel: STATUS[s.status] || '' })) });
    }
    const known = new Set(Object.keys(SKILL_GROUPS));
    const rest = skills.filter((s) => !known.has(s.category));
    if (rest.length) out.push({ id: 'other', label: 'Other', skills: rest.map((s) => ({ name: s.name, status: s.status, statusLabel: STATUS[s.status] || '' })) });
    return out;
}

const FALLBACK = {
    title: 'Not available offline',
    icon: 'fas fa-book',
    intro: 'This shelf reads the portfolio data, which could not be loaded right now. Try again in a moment, or open the main site.',
    actions: [{ label: 'Open the main site', icon: 'fas fa-house', href: 'index.html' }],
};

/** InfoPanel content for a book topic or a trophy. */
export async function panelFor(topic) {
    const d = await loadPortfolio();
    const empty = !d.profile && !d.skills.length && !d.projects.length;
    if (empty) return FALLBACK;

    switch (topic) {
        case 'skills':
            return {
                title: 'Skills',
                subtitle: 'From the shelf of things I work with',
                icon: 'fas fa-screwdriver-wrench',
                accent: '#00f0ff',
                sections: groupSkills(d.skills).map((g) => ({
                    heading: g.label,
                    chips: g.skills.map((s) => (s.status === 'current' ? s.name : `${s.name} · ${s.statusLabel.toLowerCase()}`)),
                })),
                actions: [{ label: 'Ask the chatbot', icon: 'fas fa-comments', href: 'tools/portfolio-chat.html' }],
            };
        case 'experience':
            return {
                title: 'Experience',
                subtitle: d.profile ? d.profile.summary : '',
                icon: 'fas fa-briefcase',
                accent: '#a78bfa',
                sections: [{
                    items: d.experience.map((r) => ({
                        title: r.title,
                        meta: `${r.organization} · ${r.dateLabel || ''}`,
                        text: r.summary,
                        points: (r.contributions || []).slice(0, 6),
                        tags: (r.technologies || []).slice(0, 10),
                    })),
                }],
                actions: [
                    d.profile && d.profile.publicLinks && d.profile.publicLinks.resume
                        ? { label: 'Résumé (PDF)', icon: 'fas fa-file-arrow-down', href: d.profile.publicLinks.resume }
                        : null,
                    { label: 'Full timeline', icon: 'fas fa-timeline', href: 'index.html#experience', primary: true },
                ].filter(Boolean),
            };
        case 'projects':
            return {
                title: 'Projects',
                subtitle: 'Things I have built',
                icon: 'fas fa-diagram-project',
                accent: '#34d399',
                sections: [{
                    items: d.projects.map((p) => ({
                        title: p.title,
                        meta: p.kind,
                        text: p.description,
                        tags: p.tags,
                        link: p.liveUrl ? { href: p.liveUrl, label: 'Live demo' } : (p.sourceUrl ? { href: p.sourceUrl, label: 'Source code' } : null),
                    })),
                }],
                actions: [{ label: 'All projects', icon: 'fas fa-arrow-right', href: 'index.html#projects', primary: true }],
            };
        case 'education':
            return {
                title: 'Education',
                subtitle: 'Where I studied',
                icon: 'fas fa-graduation-cap',
                accent: '#fbbf24',
                sections: [{
                    items: d.education.map((r) => ({
                        title: r.title,
                        meta: [r.institutionShort || r.institution, r.dateLabel || datesOf(r)].filter(Boolean).join(' · '),
                        text: [r.description, r.grade ? `Grade: ${r.grade}` : ''].filter(Boolean).join(' '),
                        points: (r.details || []).slice(0, 4),
                        tags: r.focus,
                    })),
                }],
            };
        case 'credentials':
            return {
                title: 'Certificates',
                subtitle: 'Courses and certifications',
                icon: 'fas fa-certificate',
                accent: '#f472b6',
                sections: [{
                    items: d.credentials.map((c) => ({
                        title: c.title,
                        meta: c.status === 'in_progress' ? 'In progress' : c.issuer,
                        tags: c.topics,
                        link: c.certificateUrl ? { href: c.certificateUrl, label: 'View certificate' } : null,
                    })),
                }],
            };
        case 'awards':
            return {
                title: 'Awards',
                subtitle: 'Trophies on the shelf',
                icon: 'fas fa-trophy',
                accent: '#fbbf24',
                sections: [{
                    items: d.recognitions.map((r) => ({
                        title: r.title,
                        meta: [r.issuer, r.date].filter(Boolean).join(' · '),
                        text: r.description,
                        tags: r.topics,
                    })),
                }],
            };
        default:
            return FALLBACK;
    }
}

function datesOf(r) {
    const y = (s) => (s ? String(s).slice(0, 4) : '');
    const a = y(r.startDate);
    const b = y(r.endDate || r.expectedEndDate);
    return a && b ? `${a} – ${b}` : a || b;
}
