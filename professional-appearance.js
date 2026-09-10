(function () {
    'use strict';

    const root = document.documentElement;
    const notice = document.getElementById('browserAppearanceNotice');
    const message = document.getElementById('browserAppearanceMessage');
    const contrastPreference = window.matchMedia('(forced-colors: active)');
    const sample = document.createElement('canvas');
    sample.width = sample.height = 1;
    const context = sample.getContext('2d', { willReadFrequently: true });
    let frame = null;

    function isDarkSurface(element) {
        if (!context || !element) return false;
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = getComputedStyle(element).backgroundColor;
        context.fillRect(0, 0, 1, 1);
        const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
        return alpha > 240 && (red * 0.2126 + green * 0.7152 + blue * 0.0722) < 110;
    }

    function checkAppearance() {
        frame = null;
        delete root.dataset.browserPalette;
        if (window.portfolioMode.mode !== 'light') {
            notice.hidden = true;
            return;
        }

        const forced = contrastPreference.matches;
        const extension = root.getAttribute('data-darkreader-scheme') === 'dark';
        const darkSurface = !forced && (isDarkSurface(document.querySelector('.hero')) || isDarkSurface(document.body));
        if (darkSurface) root.dataset.browserPalette = 'dark';
        notice.hidden = forced || !(extension || darkSurface);
        message.textContent = 'Your browser is applying dark colors to the Professional view.';
    }

    function scheduleCheck() {
        if (frame === null) frame = requestAnimationFrame(checkAppearance);
    }

    const observer = new MutationObserver(scheduleCheck);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    observer.observe(root, { attributes: true, attributeFilter: ['style', 'class', 'data-darkreader-mode', 'data-darkreader-scheme'] });
    observer.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
    contrastPreference.addEventListener('change', scheduleCheck);
    window.addEventListener('portfolio:modechange', scheduleCheck);
    window.addEventListener('pageshow', scheduleCheck);
    window.addEventListener('load', scheduleCheck);
    document.getElementById('useSiteDarkMode').addEventListener('click', () => window.portfolioMode.setMode('dark'));
    checkAppearance();
})();