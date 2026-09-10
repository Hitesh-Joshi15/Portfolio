(function () {
    'use strict';

    const home = document.getElementById('home');
    const projects = document.getElementById('projects');
    const grid = projects.querySelector('.projects-grid');
    const cards = Array.from(grid.children);
    const originalSections = Array.from(document.querySelectorAll('body > section'));
    const lightSections = ['home', 'projects', 'experience', 'skills', 'techstack', 'certifications', 'about', 'education', 'philosophy', 'contact'];
    const sectionTitles = Array.from(document.querySelectorAll('[data-light-title]')).map(title => ({ title, original: Array.from(title.childNodes) }));

    const nav = document.getElementById('primaryNav');
    const navItems = Array.from(nav.children);
    const lightOrder = ['portfolio', 'digit-recognition', 'parkspot', 'dtoy', 'virtual-meetup', 'e-commerce'];
    const lightNav = ['#projects', '#experience', '#skills', '#contact'];
    const filters = Array.from(document.querySelectorAll('[data-work-filter]'));
    const count = document.querySelector('.work-count');
    grid.style.viewTransitionName = 'project-results';
    let selectedFilter = 'all';
    let sectionBeforeSwitch = null;

    window.addEventListener('portfolio:beforemodechange', () => {
        if (window.portfolioMode.mode === 'dark') {
            sectionTitles.forEach(record => { record.original = Array.from(record.title.childNodes); });
        }
        const sections = Array.from(document.querySelectorAll('body > section, body > footer'));
        const current = sections.filter(section => section.getClientRects().length && section.getBoundingClientRect().top <= 110).at(-1);
        sectionBeforeSwitch = window.scrollY < 80 ? 'home' : current?.id || 'home';
    });

    for (const card of cards) {
        if (!card.querySelector('.project-preview')) {
            const preview = document.createElement('figure');
            preview.className = 'professional-only project-preview';
            const image = card.querySelector('.project-image img').cloneNode();
            image.className = '';
            image.alt = '';
            image.loading = 'lazy';
            image.decoding = 'async';
            const caption = document.createElement('figcaption');
            caption.textContent = 'Project illustration';
            preview.append(image, caption);
            card.prepend(preview);
        }
        const content = card.querySelector('.project-content');
        const category = document.createElement('p');
        category.className = 'professional-only project-kind';
        category.textContent = card.dataset.projectKind;
        content.prepend(category);

        const actions = document.createElement('div');
        actions.className = 'professional-only work-actions';
        for (const original of card.querySelectorAll('.project-overlay a')) {
            const rawHref = original.getAttribute('href');
            if (!rawHref || rawHref.startsWith('#')) continue;
            const destination = new URL(rawHref, location.href);
            if (destination.hostname === 'github.com' && destination.pathname.split('/').filter(Boolean).length < 2) continue;
            if (destination.protocol === 'http:' && destination.hostname.endsWith('.netlify.app')) destination.protocol = 'https:';
            const link = original.cloneNode(true);
            link.href = destination.href;
            link.className = 'work-link';
            link.removeAttribute('aria-label');
            link.querySelector('i')?.setAttribute('aria-hidden', 'true');
            link.prepend(document.createTextNode(destination.hostname === 'github.com' ? 'Source code ' : 'Live project '));
            actions.append(link);
        }
        if (card.dataset.repository) {
            const link = document.createElement('a');
            link.className = 'work-link';
            link.href = card.dataset.repository;
            link.target = '_blank';
            link.rel = 'noopener';
            link.textContent = 'Source code ';
            const icon = document.createElement('i');
            icon.className = 'fab fa-github';
            icon.setAttribute('aria-hidden', 'true');
            link.append(icon);
            actions.append(link);
        }
        content.append(actions);
    }

    function filterProjects() {
        const isLight = window.portfolioMode.mode === 'light';
        let visible = 0;
        for (const card of cards) {
            card.hidden = isLight && selectedFilter !== 'all' && card.dataset.category !== selectedFilter;
            if (!card.hidden) visible++;
        }
        count.textContent = `${visible} ${visible === 1 ? 'project' : 'projects'}`;
        for (const button of filters) {
            button.setAttribute('aria-pressed', String(button.dataset.workFilter === selectedFilter));
        }
    }

    function applyPresentation() {
        const isLight = window.portfolioMode.mode === 'light';
        const ordered = isLight ? lightSections.map(id => document.getElementById(id)).filter(Boolean) : originalSections;
        let previous = home;
        for (const section of ordered.filter(section => section !== home)) {
            previous.after(section);
            previous = section;
        }
        for (const { title, original } of sectionTitles) {
            if (isLight) title.textContent = title.dataset.lightTitle;
            else title.replaceChildren(...original);
        }
        if (isLight) {
            for (const project of lightOrder) {
                grid.append(cards.find(card => card.dataset.project === project));
            }
            for (const href of lightNav) {
                nav.append(navItems.find(item => item.querySelector('a').getAttribute('href') === href));
            }
        } else {
            grid.append(...cards);
            nav.append(...navItems);
        }
        for (const link of nav.querySelectorAll('a')) {
            link.textContent = isLight && link.hash === '#projects' ? 'Work'
                : isLight && link.hash === '#skills' ? 'Expertise' : link.dataset.text;
        }
        filterProjects();
        if (sectionBeforeSwitch) {
            const target = isLight && sectionBeforeSwitch === 'philosophy' ? 'about' : sectionBeforeSwitch;
            if (target === 'home') window.scrollTo({ top: 0, behavior: 'instant' });
            else document.getElementById(target)?.scrollIntoView({ behavior: 'instant', block: 'start' });
            sectionBeforeSwitch = null;
        }
    }

    function resolveLegacyHash() {
        if (window.portfolioMode.mode === 'light' && location.hash === '#philosophy') {
            document.getElementById('about').scrollIntoView({ behavior: 'instant', block: 'start' });
        }
    }

    window.addEventListener('hashchange', resolveLegacyHash);
    window.addEventListener('load', resolveLegacyHash);

    for (const button of filters) {
        button.addEventListener('click', () => {
            const update = () => {
                selectedFilter = button.dataset.workFilter;
                filterProjects();
            };
            if (window.runProfessionalTransition) window.runProfessionalTransition(update);
            else update();
        });
    }

    const gamesButton = document.getElementById('openGames');
    const gamesStatus = document.getElementById('gamesLoadStatus');
    gamesButton.addEventListener('click', async () => {
        gamesButton.disabled = true;
        gamesStatus.textContent = 'Loading games...';
        try {
            await window.portfolioMode.loadGroup('games');
            window.initializeGameHub().show(gamesButton);
            gamesStatus.textContent = '';
        } catch {
            gamesStatus.textContent = 'Games could not load. Please try again.';
        } finally {
            gamesButton.disabled = false;
        }
    });

    const characterStage = document.getElementById('professionalCharacterStage');
    const retryCharacter = document.getElementById('retryCharacter');
    let characterNearby = false;
    let characterLoading = false;
    let characterFailed = false;
    async function loadFooterCharacter() {
        if (!characterNearby || characterLoading || characterFailed || window.professionalCharacter || window.portfolioMode.mode !== 'light' || document.hidden) return;
        characterLoading = true;
        const status = document.getElementById('characterStatus');
        status.classList.remove('character-error');
        status.textContent = '';
        retryCharacter.hidden = true;
        try {
            await window.portfolioMode.loadGroup('character');
            if (window.portfolioMode.mode !== 'light' || !characterNearby) return;
            const character = await window.createProfessionalCharacter(characterStage);
            document.getElementById('professionalCharacterCanvas').hidden = false;
            character.resize();
        } catch {
            characterFailed = true;
            status.textContent = 'The footer character could not load.';
            status.classList.add('character-error');
            retryCharacter.hidden = false;
        } finally {
            characterLoading = false;
        }
    }
    const characterObserver = new IntersectionObserver(entries => {
        characterNearby = entries[0].isIntersecting;
        loadFooterCharacter();
    }, { rootMargin: '120px' });
    characterObserver.observe(characterStage);
    window.addEventListener('portfolio:modechange', loadFooterCharacter);
    document.addEventListener('visibilitychange', loadFooterCharacter);
    retryCharacter.addEventListener('click', () => {
        characterFailed = false;
        loadFooterCharacter();
    });

    applyPresentation();
    window.addEventListener('portfolio:modechange', applyPresentation);
})();