(function () {
    'use strict';

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    const transitionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    window.runProfessionalTransition = update => {
        if (window.portfolioMode.mode !== 'light' || transitionPreference.matches || typeof document.startViewTransition !== 'function') {
            update();
            return;
        }
        document.startViewTransition(update);
    };

    function detailsList(record, label) {
        const details = element('details', 'record-details');
        const summary = element('summary');
        summary.append(element('span', '', label));
        const chevron = element('i', 'fas fa-chevron-down');
        chevron.setAttribute('aria-hidden', 'true');
        summary.append(chevron);
        details.append(summary);
        const list = element('ul');
        record.details.forEach(detail => list.append(element('li', '', detail)));
        details.append(list);
        return details;
    }

    const records = window.PROFILE_EXPERIENCE;
    const career = document.getElementById('professionalCareer');
    records.filter(record => record.type !== 'education').reverse().forEach(record => {
        const entry = element('li', 'career-entry');
        entry.dataset.recordType = record.type;
        const period = element('div', 'career-period');
        period.append(element('span', 'record-label', record.type === 'work' ? 'Full-time role' : 'Internship'));
        period.append(element('p', '', record.date));
        const content = element('article', 'career-content');
        content.append(element('h3', '', record.title), element('p', 'record-company', record.company));
        const focus = element('ul', 'career-focus');
        (record.type === 'work' ? ['Product features', 'Bug fixes', 'AI integrations'] : ['Backend foundations', 'Production support']).forEach(item => {
            focus.append(element('li', '', item));
        });
        content.append(focus);
        content.append(element('p', 'record-description', record.description));
        content.append(detailsList(record, 'Responsibilities & contributions'));
        entry.append(period, content);
        career.append(entry);
    });

    const learning = records.filter(record => record.type === 'education').reverse();
    const education = document.getElementById('professionalEducation');
    learning.slice(0, 2).forEach((record, index) => {
        const entry = element('article', 'education-entry');
        const icon = element('i', `fas ${index === 0 ? 'fa-graduation-cap' : 'fa-book-open'}`);
        icon.setAttribute('aria-hidden', 'true');
        entry.append(icon, element('span', 'record-label', index === 0 ? 'In progress, alongside full-time work' : 'Undergraduate degree'));
        entry.append(element('h3', '', record.title), element('p', 'record-company', record.company));
        entry.append(element('p', 'record-date', record.date), element('p', 'record-description', record.description));
        education.append(entry);
    });
    const earlier = document.getElementById('earlierEducation');
    learning.slice(2).forEach(record => {
        const entry = element('article', 'earlier-education-entry');
        entry.append(element('h3', '', record.title), element('p', '', `${record.company} | ${record.date} | ${record.summary}`));
        earlier.append(entry);
    });

    const capabilities = [
        { title: 'Feature development', icon: 'fa-layer-group', description: 'Implementing new frontend and backend features within the established Patient Financial Manager (PFM) product, from requirements and APIs to testing.', skills: ['JavaScript', 'Node.js', 'MUMPS', 'Scrum'], href: '#experience', link: 'Feature contributions' },
        { title: 'AI & workflow automation', icon: 'fa-brain', description: 'Multi-model LLM integrations and AI-driven workflows, supported by a foundation in machine learning.', skills: ['Python', 'LLM Integration', 'MATCHA AI'], href: '#experience', link: 'Applied in my work' },
        { title: 'Bug fixes & production support', icon: 'fa-screwdriver-wrench', description: 'Investigating defects, resolving production issues, and improving reliability in the same existing PFM application. Maintaining and enhancing the software as the product evolves.', skills: ['Debugging', 'MUMPS', 'REST APIs', 'Kanban'], href: '#experience', link: 'Maintenance contributions' },
        { title: 'Interfaces & immersive web', icon: 'fa-cubes', description: 'Web interfaces and interactive experiences, from JavaScript applications to award-winning virtual reality projects.', skills: ['JavaScript', 'HTML/CSS', 'Unity'], href: '#projects', link: 'Explore the projects' }
    ];
    capabilities.forEach(capability => {
        const card = element('article', 'capability');
        const icon = element('i', `fas ${capability.icon}`);
        icon.setAttribute('aria-hidden', 'true');
        card.append(icon, element('h3', '', capability.title), element('p', '', capability.description));
        const skills = element('ul', 'capability-skills');
        capability.skills.forEach(skill => skills.append(element('li', '', skill)));
        const link = element('a', 'section-link', capability.link);
        link.href = capability.href;
        const arrow = element('i', 'fas fa-arrow-right');
        arrow.setAttribute('aria-hidden', 'true');
        link.append(arrow);
        card.append(skills, link);
        document.getElementById('professionalCapabilities').append(card);
    });

    const toolkit = document.getElementById('toolkitList');
    toolkit.style.viewTransitionName = 'toolkit-results';
    const toolkitGroups = { languages: 'Languages', backend: 'Backend', ai: 'AI', tools: 'Tools', concepts: 'Practices', methodologies: 'Practices' };
    const toolkitIcons = { languages: 'fa-code', backend: 'fa-server', ai: 'fa-brain', tools: 'fa-wrench', concepts: 'fa-diagram-project', methodologies: 'fa-users' };
    const toolkitItems = [];
    Object.entries(toolkitGroups).forEach(([key, label]) => {
        window.SKILLS_DATA[key].forEach(skill => {
            const entry = element('li', 'toolkit-item');
            const details = element('details', 'toolkit-details');
            const summary = element('summary');
            const icon = element('i', `fas ${toolkitIcons[key]}`);
            icon.setAttribute('aria-hidden', 'true');
            const text = element('div');
            const usageKey = skill.learning ? 'exploring' : skill.past || !skill.active ? 'past' : skill.occasional ? 'occasional' : 'current';
            const usage = { exploring: 'Exploring', past: 'Past experience', occasional: 'Occasional use', current: 'Current use' }[usageKey];
            text.append(element('strong', '', skill.name), element('small', '', `${label} / ${usage}`));
            const chevron = element('i', 'fas fa-chevron-down toolkit-chevron');
            chevron.setAttribute('aria-hidden', 'true');
            summary.append(icon, text, chevron);
            const context = element('div', 'toolkit-context');
            const firstYear = skill.startDate.getFullYear();
            const period = skill.endDate ? `${firstYear} - ${skill.endDate.getFullYear()}` : `Since ${firstYear}`;
            context.append(element('span', 'toolkit-period', period));
            const note = skill.context || (usageKey === 'exploring' ? 'Currently expanding my knowledge.'
                : usageKey === 'past' ? 'Used in earlier work or projects.'
                : usageKey === 'occasional' ? 'Used when a project calls for it.'
                : skill.highlight ? 'Part of my day-to-day work.' : 'Part of my current toolkit.');
            context.append(element('p', '', note));
            details.append(summary, context);
            entry.append(details);
            toolkit.append(entry);
            toolkitItems.push({ entry, skill, usageKey, category: label === 'Practices' ? 'practices' : key });
        });
    });
    let toolkitCategory = 'all';
    const search = document.getElementById('toolkitSearch');
    const usageFilter = document.getElementById('toolkitUsage');
    const clearSearch = document.getElementById('clearToolkitSearch');
    const toolkitFilters = document.querySelectorAll('[data-toolkit-filter]');
    function filterToolkit() {
        const query = search.value.trim().toLowerCase();
        let count = 0;
        toolkitItems.forEach(({ entry, skill, category, usageKey }) => {
            entry.hidden = !(toolkitCategory === 'all' || toolkitCategory === category)
                || !(usageFilter.value === 'all' || usageFilter.value === usageKey)
                || !skill.name.toLowerCase().includes(query);
            if (!entry.hidden) count++;
        });
        clearSearch.disabled = !search.value;
        document.getElementById('toolkitCount').textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
        document.getElementById('toolkitEmpty').hidden = count !== 0;
        toolkitFilters.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.toolkitFilter === toolkitCategory)));
    }
    toolkitFilters.forEach(button => button.addEventListener('click', () => window.runProfessionalTransition(() => {
        toolkitCategory = button.dataset.toolkitFilter;
        filterToolkit();
    })));
    search.addEventListener('input', filterToolkit);
    usageFilter.addEventListener('change', () => window.runProfessionalTransition(filterToolkit));
    clearSearch.addEventListener('click', () => window.runProfessionalTransition(() => {
        search.value = '';
        filterToolkit();
        search.focus();
    }));
    filterToolkit();

    const workOverview = element('div', 'work-overview professional-only');
    workOverview.setAttribute('aria-label', 'Portfolio overview');
    const overviewIntro = element('div', 'work-overview-intro');
    const overviewLabel = element('p', 'work-overview-label');
    const overviewIcon = element('i', 'fas fa-chart-simple');
    overviewIcon.setAttribute('aria-hidden', 'true');
    overviewLabel.append(overviewIcon, document.createTextNode(' portfolio.index'));
    overviewIntro.append(overviewLabel, element('p', '', 'A focused view of shipped work, engineering range, and the tools behind it.'));
    const overviewMetrics = element('dl', 'work-overview-metrics');
    [
        [document.querySelectorAll('#projects .project-card').length, 'Selected builds'],
        [capabilities.length, 'Applied areas'],
        [toolkitItems.length, 'Toolkit items']
    ].forEach(([value, label]) => {
        const metric = element('div');
        metric.append(element('dt', '', String(value).padStart(2, '0')), element('dd', '', label));
        overviewMetrics.append(metric);
    });
    const github = element('a', 'work-overview-link', 'GitHub profile');
    github.href = 'https://github.com/Hitesh-Joshi15';
    github.target = '_blank';
    github.rel = 'noopener';
    const githubIcon = element('i', 'fab fa-github');
    githubIcon.setAttribute('aria-hidden', 'true');
    github.append(githubIcon);
    workOverview.append(overviewIntro, overviewMetrics, github);
    document.querySelector('#projects .section-header').after(workOverview);

    const recognition = document.getElementById('professionalRecognition');
    const certificates = document.getElementById('professionalCertificates');
    certificates.style.viewTransitionName = 'credential-results';
    let completed = 0;
    let inProgress = 0;
    document.querySelectorAll('.cert-card').forEach(source => {
        const title = source.querySelector('h3').textContent.trim();
        const issuer = source.querySelector('.cert-issuer').textContent.trim();
        const icon = source.querySelector('.cert-badge i').cloneNode(true);
        icon.setAttribute('aria-hidden', 'true');
        if (source.dataset.category === 'achievement') {
            const entry = element('article', 'recognition-entry');
            entry.append(icon, element('h3', '', title), element('p', '', issuer));
            recognition.append(entry);
            return;
        }

        const pending = !!source.querySelector('.in-progress');
        if (pending) inProgress++; else completed++;
        const entry = element('details', 'credential-entry');
        entry.dataset.credentialState = pending ? 'learning' : 'completed';
        const summary = element('summary');
        const heading = element('span', 'credential-title');
        heading.append(element('strong', '', title), element('small', '', `${issuer} / ${pending ? 'In progress' : 'Completed'}`));
        const indicator = element('i', 'fas fa-chevron-down credential-chevron');
        indicator.setAttribute('aria-hidden', 'true');
        summary.append(icon, heading, indicator);
        const content = element('div', 'credential-body');
        const skills = element('ul', 'credential-skills');
        source.querySelectorAll('.skill-tag').forEach(skill => skills.append(element('li', '', skill.textContent.trim())));
        content.append(skills);
        const originalLink = source.querySelector('a.cert-view-btn:not(.disabled)');
        if (originalLink && originalLink.getAttribute('href') !== '#') {
            const link = element('a', 'section-link', 'View certificate');
            link.href = originalLink.href;
            link.target = '_blank';
            link.rel = 'noopener';
            const external = element('i', 'fas fa-arrow-up-right-from-square');
            external.setAttribute('aria-hidden', 'true');
            link.append(external);
            content.append(link);
        }
        entry.append(summary, content);
        certificates.append(entry);
    });
    document.getElementById('credentialCount').textContent = `${completed} completed / ${inProgress} in progress`;
    const credentialFilters = document.querySelectorAll('[data-credential-filter]');
    credentialFilters.forEach(button => button.addEventListener('click', () => window.runProfessionalTransition(() => {
        const selected = button.dataset.credentialFilter;
        credentialFilters.forEach(filter => filter.setAttribute('aria-pressed', String(filter === button)));
        const entries = Array.from(certificates.children);
        entries.forEach(entry => { entry.hidden = selected !== 'all' && entry.dataset.credentialState !== selected; });
        const count = entries.filter(entry => !entry.hidden).length;
        document.getElementById('credentialCount').textContent = selected === 'all' ? `${completed} completed / ${inProgress} in progress`
            : `${count} ${selected === 'completed' ? 'completed' : 'in progress'}`;
    })));
})();