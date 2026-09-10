(function () {
    'use strict';

    const dialog = document.createElement('dialog');
    dialog.className = 'portfolio-preview';
    dialog.id = 'portfolioPreview';
    dialog.setAttribute('aria-labelledby', 'previewTitle');
    dialog.innerHTML = `
        <header class="preview-header">
            <h2 id="previewTitle"></h2>
            <button type="button" class="preview-close" aria-label="Close preview" title="Close preview"><i class="fas fa-xmark" aria-hidden="true"></i></button>
        </header>
        <div class="preview-layout">
            <div class="preview-media"><img class="preview-image" alt=""><iframe class="preview-frame" title="Interactive preview" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer" loading="eager" hidden></iframe></div>
            <aside class="preview-sidebar">
                <div class="preview-details"><p class="preview-description"></p><ul class="preview-tags"></ul><p class="preview-status" role="status"></p></div>
                <footer class="preview-toolbar"><button type="button" class="preview-load"><i class="fas fa-play" aria-hidden="true"></i> Load live preview</button><a class="preview-external" target="_blank" rel="noopener noreferrer">Open in new tab <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></a></footer>
            </aside>
        </div>`;
    document.body.append(dialog);
    const title = dialog.querySelector('h2');
    const description = dialog.querySelector('.preview-description');
    const media = dialog.querySelector('.preview-media');
    const image = dialog.querySelector('img');
    const frame = dialog.querySelector('iframe');
    const tags = dialog.querySelector('.preview-tags');
    const load = dialog.querySelector('.preview-load');
    const external = dialog.querySelector('.preview-external');
    const status = dialog.querySelector('.preview-status');
    let targetUrl = null;
    let opener = null;
    let timeout = null;
    let fitFrame = false;
    const preconnectedOrigins = new Set();
    const desktopViewportWidth = 1920;

    function sizeFrame() {
        if (!dialog.open || frame.hidden) return;
        if (!fitFrame) {
            frame.style.removeProperty('width');
            frame.style.removeProperty('height');
            frame.style.removeProperty('transform');
            frame.removeAttribute('data-preview-scale');
            return;
        }
        const bounds = media.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;
        const scale = Math.min(1, bounds.width / desktopViewportWidth);
        frame.style.width = `${desktopViewportWidth}px`;
        frame.style.height = `${Math.ceil(bounds.height / scale)}px`;
        frame.style.transform = `scale(${scale})`;
        frame.dataset.previewScale = scale.toFixed(4);
    }

    function setLoadState(state) {
        load.dataset.previewState = state;
        const states = {
            cover: ['fa-play', 'Load live preview'],
            loading: ['fa-stop', 'Cancel loading'],
            live: ['fa-image', 'Show project cover']
        };
        const [icon, label] = states[state];
        load.innerHTML = `<i class="fas ${icon}" aria-hidden="true"></i> ${label}`;
    }

    function showCover(message) {
        clearTimeout(timeout);
        frame.removeAttribute('src');
        frame.hidden = true;
        image.hidden = !image.getAttribute('src');
        dialog.classList.remove('preview-live', 'preview-loading');
        sizeFrame();
        load.disabled = false;
        setLoadState('cover');
        if (message) status.textContent = message;
    }

    function preconnect(url) {
        if (!url || preconnectedOrigins.has(url.origin)) return;
        const link = document.createElement('link');
        link.rel = 'preconnect';
        link.href = url.origin;
        link.crossOrigin = 'anonymous';
        document.head.append(link);
        preconnectedOrigins.add(url.origin);
    }

    function safeUrl(value) {
        if (!value) return null;
        const url = new URL(value, location.href);
        if (url.protocol === 'http:' && url.hostname.endsWith('.netlify.app')) url.protocol = 'https:';
        return url.protocol === 'https:' ? url : null;
    }

    function openPreview(button, source, certificate = false) {
        opener = button;
        const heading = certificate ? source.querySelector('summary strong') : source.querySelector('.project-title');
        title.textContent = heading.dataset.original || heading.textContent;
        description.textContent = certificate
            ? source.querySelector('summary small').textContent
            : source.querySelector('.project-description').dataset.revealOriginal || source.querySelector('.project-description').textContent;
        const sourceLink = certificate ? source.querySelector('a.section-link') : Array.from(source.querySelectorAll('.work-actions a')).find(link => new URL(link.href).hostname !== 'github.com');
        targetUrl = safeUrl(sourceLink?.href);
        const cover = certificate ? null : source.querySelector('.project-preview img');
        fitFrame = !certificate && source.dataset.previewViewport === 'desktop';
        image.hidden = !cover;
        if (cover) {
            image.src = cover.src;
            image.alt = cover.alt || `${title.textContent.trim()} project illustration`;
        } else image.removeAttribute('src');
        tags.replaceChildren();
        source.querySelectorAll(certificate ? '.credential-skills li' : '.project-tags .tag').forEach(tag => {
            const item = document.createElement('li');
            item.textContent = tag.textContent;
            tags.append(item);
        });
        external.hidden = !targetUrl;
        load.hidden = !targetUrl;
        load.disabled = false;
        setLoadState('cover');
        if (targetUrl) {
            external.href = targetUrl.href;
            preconnect(targetUrl);
        }
        else external.removeAttribute('href');
        frame.hidden = true;
        frame.removeAttribute('src');
        frame.title = `${title.textContent.trim()} live preview`;
        status.textContent = targetUrl
            ? 'External content loads only when requested. Some sites require opening in a new tab.'
            : 'A public live demo is not available for this project.';
        dialog.classList.toggle('preview-certificate', certificate);
        dialog.classList.toggle('preview-desktop-fit', fitFrame);
        dialog.classList.remove('preview-live');
        document.body.classList.add('portfolio-preview-open');
        document.dispatchEvent(new CustomEvent('portfolio:previewopen'));
        dialog.showModal();
        sizeFrame();
        dialog.querySelector('.preview-close').focus();
    }

    document.querySelectorAll('#projects .project-card').forEach(card => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'work-preview-button';
        button.innerHTML = '<i class="fas fa-eye" aria-hidden="true"></i> Preview';
        button.setAttribute('aria-label', `Preview ${card.querySelector('.project-title').textContent.trim()}`);
        button.addEventListener('click', () => openPreview(button, card));
        card.querySelector('.work-actions').prepend(button);
    });
    document.querySelectorAll('.credential-entry').forEach(certificate => {
        if (!certificate.querySelector('a.section-link')) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'certificate-preview-button';
        button.innerHTML = '<i class="fas fa-eye" aria-hidden="true"></i> Preview certificate';
        button.addEventListener('click', () => openPreview(button, certificate, true));
        certificate.querySelector('.credential-body').append(button);
    });

    load.addEventListener('click', () => {
        if (!targetUrl) return;
        if (load.dataset.previewState === 'loading') {
            showCover('Live preview loading cancelled. The original page is available in a new tab.');
            return;
        }
        if (load.dataset.previewState === 'live') {
            showCover('Project cover. Load the live preview again or open the original page in a new tab.');
            return;
        }
        const url = new URL(targetUrl);
        if (url.hostname === 'drive.google.com' && url.pathname.startsWith('/file/d/')) {
            url.pathname = url.pathname.replace(/\/view$/, '/preview');
            url.search = '';
        }
        setLoadState('loading');
        image.hidden = false;
        frame.hidden = false;
        dialog.classList.add('preview-loading');
        sizeFrame();
        frame.src = url.href;
        status.textContent = fitFrame
            ? 'Loading this legacy desktop demo in a scaled preview while the project cover remains visible.'
            : 'Loading the live preview while the project cover remains visible.';
        timeout = setTimeout(() => {
            showCover('The live preview took too long to respond. Try again or open the original page in a new tab.');
        }, 5000);
    });
    frame.addEventListener('load', () => {
        if (!frame.getAttribute('src') || load.dataset.previewState !== 'loading') return;
        clearTimeout(timeout);
        image.hidden = true;
        frame.hidden = false;
        dialog.classList.remove('preview-loading');
        dialog.classList.add('preview-live');
        sizeFrame();
        setLoadState('live');
        status.textContent = fitFrame
            ? 'Legacy desktop preview scaled to fit. Scroll inside the preview, or open the original page in a new tab.'
            : 'External preview. If it is blank or blocked, open the original page in a new tab.';
        load.disabled = false;
    });
    dialog.querySelector('.preview-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const bounds = dialog.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
    });
    dialog.addEventListener('close', () => {
        showCover('');
        document.body.classList.remove('portfolio-preview-open');
        document.dispatchEvent(new CustomEvent('portfolio:previewclose'));
        if (opener?.isConnected) opener.focus({ preventScroll: true });
    });
    const frameObserver = new ResizeObserver(() => requestAnimationFrame(sizeFrame));
    frameObserver.observe(media);
    window.addEventListener('portfolio:beforemodechange', () => { if (dialog.open) dialog.close(); });
})();