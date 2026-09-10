(function () {
    'use strict';

    const intro = document.getElementById('professionalIntro');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let seen = false;
    try { seen = sessionStorage.getItem('professional-intro-seen') === '1'; } catch {}
    if (seen || document.hidden || window.portfolioMode.mode !== 'light' || reducedMotion.matches) return;
    try { sessionStorage.setItem('professional-intro-seen', '1'); } catch {}
    intro.hidden = false;
    let fallback;
    function dismiss() {
        intro.hidden = true;
        clearTimeout(fallback);
        document.removeEventListener('pointerdown', dismiss);
        document.removeEventListener('keydown', dismiss);
        window.removeEventListener('portfolio:modechange', dismiss);
        reducedMotion.removeEventListener('change', dismiss);
    }
    intro.addEventListener('animationend', dismiss, { once: true });
    fallback = setTimeout(dismiss, 850);
    document.addEventListener('pointerdown', dismiss, { once: true });
    document.addEventListener('keydown', dismiss, { once: true });
    window.addEventListener('portfolio:modechange', dismiss, { once: true });
    reducedMotion.addEventListener('change', dismiss, { once: true });
})();