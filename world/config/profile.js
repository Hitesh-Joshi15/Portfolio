// ===================================
// WORLD — PROFILE DATA
// Single source for the contact-card details shown on the monitor
// (both the in-room screen texture and the click-to-focus overlay).
// ===================================

export const PROFILE = {
    name: 'Hitesh Joshi',
    role: 'Associate Software Engineer',
    tagline: 'AI/ML · GenAI & LLMs · MUMPS & Full-Stack',
    email: 'hiteshjoshi1503@gmail.com',
    phone: '+91 897 843 5384',
    location: 'Vadodara, Gujarat, India',
    avatar: 'images/hitesh-1.webp',
    github: 'https://github.com/Hitesh-Joshi15',
    linkedin: 'https://linkedin.com/in/hitesh-joshi15',
};

// The gym corner's card (click the gym, rack or pull-up bar). Placeholder copy
// based on what's in the room — edit it to say what you actually do.
export const OUTSIDE_WORK = {
    title: 'Outside work',
    subtitle: 'What the rest of the room is about',
    icon: 'fas fa-dumbbell',
    accent: '#f97316',
    intro: 'When the laptop closes, this corner gets used.',
    sections: [
        {
            heading: 'Staying fit',
            items: [{ text: 'Strength training on the home gym and pull-ups on the bar. It keeps long coding days in balance.' }],
        },
        {
            heading: 'Sports',
            chips: ['Cricket', 'Badminton', 'Football', 'Basketball', 'Tennis'],
        },
        {
            heading: 'Games',
            items: [{ text: 'Console games after hours. The TV here runs a few small arcade games, and each console on the TV unit opens its own set of games on the TV.' }],
        },
    ],
    actions: [{ label: 'Play the games', icon: 'fas fa-gamepad', href: 'tools/games.html', primary: true }],
};
