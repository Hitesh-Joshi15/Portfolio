(function () {
    'use strict';

    const intro = document.getElementById('professionalIntro');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (document.hidden || window.portfolioMode.mode !== 'light' || reducedMotion.matches) return;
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
    // The inner elements animate too, so only the overlay's own animation ends the intro.
    intro.addEventListener('animationend', event => { if (event.target === intro) dismiss(); });
    fallback = setTimeout(dismiss, 900);
    document.addEventListener('pointerdown', dismiss, { once: true });
    document.addEventListener('keydown', dismiss, { once: true });
    window.addEventListener('portfolio:modechange', dismiss, { once: true });
    reducedMotion.addEventListener('change', dismiss, { once: true });
})();