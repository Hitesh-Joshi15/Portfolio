const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
    await page.route(/google-analytics\.com|googletagmanager\.com/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await page.addInitScript(() => localStorage.setItem('theme', 'light'));
});

test('projects share consistent card and media dimensions in every filter', async ({ page }, testInfo) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('#projects .project-preview')).toHaveCount(6);
    await expect(page.locator('.project-preview figcaption')).toHaveCount(5);
    for (const filter of ['all', 'web', 'ai', 'immersive']) {
        await page.locator(`[data-work-filter="${filter}"]`).click();
        const boxes = await page.locator('#projects .project-card:visible').evaluateAll(cards => cards.map(card => {
            const rect = card.getBoundingClientRect();
            const media = card.querySelector('.project-preview').getBoundingClientRect();
            return { width: rect.width, height: rect.height, top: rect.top, mediaWidth: media.width, mediaHeight: media.height };
        }));
        for (const box of boxes) {
            expect(Math.abs(box.width - boxes[0].width)).toBeLessThan(1);
            expect(Math.abs(box.mediaWidth / box.mediaHeight - 1.6)).toBeLessThan(0.01);
        }
        for (let index = 1; index < boxes.length; index++) {
            if (Math.abs(boxes[index].top - boxes[index - 1].top) < 1) {
                expect(Math.abs(boxes[index].height - boxes[index - 1].height)).toBeLessThan(1);
            }
        }
    }
    await page.locator('[data-work-filter="all"]').click();
    await page.locator('#projects').screenshot({ path: testInfo.outputPath('consistent-projects.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#projects .project-card:visible')).toHaveCount(6);
    expect(await page.locator('#projects .project-card').first().evaluate(card => card.getBoundingClientRect().right <= innerWidth)).toBe(true);
});

test('view control, brief intro, mouse cursor and conditional notice match the selected experience', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('#professionalIntro')).toBeHidden({ timeout: 1500 });
    await expect(page.locator('#themeToggle')).toHaveAccessibleName('Switch to Creative view');
    await expect(page.locator('#themeToggle .fa-palette')).toHaveCount(1);
    await expect(page.locator('#themeToggle')).toHaveText('');
    await expect(page.locator('#themeToggle')).toHaveAttribute('title', 'Switch to Creative view');
    await expect(page.locator('#browserAppearanceNotice')).toBeHidden();
    await expect(page.locator('.appearance-help')).toHaveCount(0);
    await page.mouse.move(350, 220);
    await expect(page.locator('body')).toHaveClass(/custom-cursor-ready/);
    await expect(page.locator('.cursor')).toBeVisible();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('body')).not.toHaveClass(/custom-cursor-ready/);
    await expect(page.locator('.cursor')).toBeHidden();
    await page.evaluate(() => window.portfolioMode.setMode('dark'));
    await expect(page.locator('#themeToggle')).toHaveAccessibleName('Switch to Formal view');
    await expect(page.locator('#themeToggle .fa-briefcase')).toHaveCount(1);
    await expect(page.locator('#themeToggle')).toHaveText('');
    await expect(page.locator('.professional-only:visible')).toHaveCount(0);
    await expect(page.locator('.work-overview')).toBeHidden();
    await page.evaluate(() => window.portfolioMode.setMode('light'));
    await expect(page.locator('.work-overview')).toBeVisible();
});

test('project and certificate previews load third-party frames only on request and clean up on close', async ({ page }) => {
    const externalRequests = [];
    await page.route('https://hitesh-joshi.netlify.app/**', route => {
        externalRequests.push(route.request().url());
        return route.fulfill({ body: '<html><body><button>Live test preview</button></body></html>', contentType: 'text/html' });
    });
    await page.route('https://drive.google.com/**', route => {
        externalRequests.push(route.request().url());
        return route.fulfill({ body: '<html><body>Mock certificate</body></html>', contentType: 'text/html' });
    });
    await page.goto('/index.html', { waitUntil: 'load' });
    expect(externalRequests).toEqual([]);
    const opener = page.locator('[data-project="portfolio"] .work-preview-button');
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Interactive Portfolio Website' });
    await expect(dialog).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/portfolio-preview-open/);
    await expect(page.locator('body')).not.toHaveClass(/custom-cursor-ready/);
    await expect(dialog).toHaveCSS('cursor', 'auto');
    await expect(dialog.locator('iframe')).not.toHaveAttribute('src');
    await dialog.getByRole('button', { name: 'Load live preview' }).click();
    await expect(dialog.frameLocator('iframe').getByRole('button', { name: 'Live test preview' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Show project cover' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close preview' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.locator('body')).not.toHaveClass(/portfolio-preview-open/);
    await expect(page.locator('#portfolioPreview iframe')).not.toHaveAttribute('src');
    await expect(opener).toBeFocused();
    await page.locator('[data-project="digit-recognition"] .work-preview-button').click();
    await expect(page.locator('#portfolioPreview .preview-load')).toBeHidden();
    await expect(page.locator('#portfolioPreview .preview-external')).toBeHidden();
    await expect(page.locator('.preview-status')).toContainText('not available');
    await page.keyboard.press('Escape');
    await page.locator('.credential-entry summary').first().click();
    await page.locator('.certificate-preview-button').first().click();
    await page.getByRole('button', { name: 'Load live preview' }).click();
    await expect(page.locator('.preview-frame')).toHaveAttribute('src', /drive\.google\.com\/file\/d\/.+\/preview$/);
    await expect(page.locator('.preview-external')).toHaveAttribute('target', '_blank');
    await page.keyboard.press('Escape');
    expect(externalRequests).toHaveLength(2);
});

test('slow live previews keep the local cover and return control after five seconds', async ({ page }) => {
    await page.route('https://slow-preview.example.test/**', async route => {
        await new Promise(resolve => setTimeout(resolve, 6500));
        await route.fulfill({ body: '<html><body>Late preview</body></html>', contentType: 'text/html' });
    });
    await page.goto('/index.html', { waitUntil: 'load' });
    const card = page.locator('[data-project="portfolio"]');
    await card.locator('.work-actions a').filter({ hasText: 'Live project' }).evaluate(link => { link.href = 'https://slow-preview.example.test/'; });
    await card.locator('.work-preview-button').click();
    const dialog = page.getByRole('dialog', { name: 'Interactive Portfolio Website' });
    await expect(dialog.locator('.preview-image')).toBeVisible();
    await dialog.getByRole('button', { name: 'Load live preview' }).click();
    await expect(dialog.locator('.preview-image')).toBeVisible();
    await expect(dialog.locator('.preview-frame')).toBeHidden();
    await expect(dialog.locator('.preview-status')).toContainText('took too long', { timeout: 7000 });
    await expect(dialog.getByRole('button', { name: 'Load live preview' })).toBeEnabled();
    await expect(dialog.locator('.preview-frame')).not.toHaveAttribute('src');
});

test('legacy desktop previews fit without a second dialog scrollbar', async ({ page }) => {
    await page.setViewportSize({ width: 1351, height: 768 });
    await page.route('https://parkspot.netlify.app/**', route => route.fulfill({
        body: '<html><body style="margin:0;width:1994px;height:4000px"><h1>ParkSpot legacy desktop</h1></body></html>',
        contentType: 'text/html'
    }));
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.locator('[data-project="parkspot"] .work-preview-button').click();
    const dialog = page.getByRole('dialog', { name: 'ParkSpot (Parking Booking System)' });
    await expect(dialog).toHaveClass(/preview-desktop-fit/);
    await dialog.getByRole('button', { name: 'Load live preview' }).click();
    await expect(dialog.locator('.preview-frame')).toBeVisible();
    const geometry = await dialog.evaluate(element => {
        const frame = element.querySelector('.preview-frame');
        const media = element.querySelector('.preview-media');
        const frameBounds = frame.getBoundingClientRect();
        const mediaBounds = media.getBoundingClientRect();
        return {
            dialogOverflow: getComputedStyle(element).overflow,
            dialogScroll: element.scrollHeight - element.clientHeight,
            frameWidth: frame.style.width,
            scale: Number(frame.dataset.previewScale),
            mediaWidth: mediaBounds.width,
            renderedFrameWidth: frameBounds.width
        };
    });
    expect(geometry.dialogOverflow).toBe('hidden');
    expect(geometry.dialogScroll).toBeLessThanOrEqual(1);
    expect(geometry.frameWidth).toBe('1920px');
    expect(geometry.scale).toBeGreaterThan(0);
    expect(geometry.scale).toBeLessThan(1);
    expect(Math.abs(geometry.renderedFrameWidth - geometry.mediaWidth)).toBeLessThan(2);
    await expect(dialog.locator('.preview-status')).toContainText('scaled to fit');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => dialog.evaluate(element => {
        const frameBounds = element.querySelector('.preview-frame').getBoundingClientRect();
        const mediaBounds = element.querySelector('.preview-media').getBoundingClientRect();
        return Math.abs(frameBounds.width - mediaBounds.width);
    })).toBeLessThan(2);
    const mobileGeometry = await dialog.evaluate(element => {
        const frameBounds = element.querySelector('.preview-frame').getBoundingClientRect();
        const mediaBounds = element.querySelector('.preview-media').getBoundingClientRect();
        const layout = element.querySelector('.preview-layout');
        return {
            dialogRight: element.getBoundingClientRect().right,
            layoutOverflow: layout.scrollWidth - layout.clientWidth,
            mediaRight: mediaBounds.right,
            renderedFrameWidth: frameBounds.width,
            mediaWidth: mediaBounds.width
        };
    });
    expect(mobileGeometry.dialogRight).toBeLessThanOrEqual(390);
    expect(mobileGeometry.layoutOverflow).toBeLessThanOrEqual(1);
    expect(mobileGeometry.mediaRight).toBeLessThanOrEqual(390);
    expect(Math.abs(mobileGeometry.renderedFrameWidth - mobileGeometry.mediaWidth)).toBeLessThan(2);
});

test('touch devices keep a native cursor and the short intro never blocks content', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.route(/google-analytics\.com|googletagmanager\.com/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#professionalIntro')).toHaveCSS('pointer-events', 'none');
    await expect(page.locator('#professionalIntro')).toBeHidden({ timeout: 1500 });
    await expect(page.locator('.cursor')).toBeHidden();
    expect(await page.evaluate(() => portfolioMode.cursorEnabled)).toBe(false);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#professionalIntro')).toBeHidden();
    await context.close();
});

test('hero workspace stays consistent without breakpoint-only status content', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('.hero-system-panel')).toHaveCount(0);
    await expect(page.locator('.intro-visual')).toBeVisible();
    await expect(page.locator('.intro-focus')).toHaveCSS('backdrop-filter', 'blur(20px) saturate(1.45)');
    await page.setViewportSize({ width: 768, height: 1024 });
    expect(await page.locator('#home').evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThan(984);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.locator('#home').evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThan(804);
});

test('portfolio dashboard index derives its metrics from the rendered content', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    const overview = page.locator('.work-overview');
    await expect(overview).toBeVisible();
    await expect(overview.locator('dt')).toHaveText(['06', '04', '37']);
    await expect(overview.locator('dd')).toHaveText(['Selected builds', 'Applied areas', 'Toolkit items']);
    await expect(overview.getByRole('link', { name: 'GitHub profile' })).toHaveAttribute('href', 'https://github.com/Hitesh-Joshi15');
    await expect(overview).toHaveCSS('backdrop-filter', 'blur(20px) saturate(1.45)');
    await expect(page.locator('#contact .contact-form')).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.72)');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await overview.evaluate(element => element.getBoundingClientRect().right)).toBeLessThanOrEqual(390);
});

test('dashboard filters use native view transitions only when motion is allowed', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.evaluate(() => {
        window.dashboardTransitionCalls = 0;
        document.startViewTransition = update => {
            window.dashboardTransitionCalls++;
            update();
            return { finished: Promise.resolve(), ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), skipTransition() {} };
        };
    });
    await page.locator('[data-work-filter="ai"]').click();
    await expect(page.locator('#projects .project-card:visible')).toHaveCount(1);
    expect(await page.evaluate(() => window.dashboardTransitionCalls)).toBe(1);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('[data-toolkit-filter="ai"]').click();
    await expect(page.locator('.toolkit-item:visible')).toHaveCount(4);
    expect(await page.evaluate(() => window.dashboardTransitionCalls)).toBe(1);
});

test('continuous page surface preserves frosted glass and bento depth without section color breaks', async ({ page }, testInfo) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    const shell = await page.locator('body').evaluate(element => ({
        background: getComputedStyle(element).backgroundImage,
        grid: getComputedStyle(element, '::before').backgroundImage,
        gridSize: getComputedStyle(element, '::before').backgroundSize
    }));
    expect(shell.background.match(/linear-gradient/g)).toHaveLength(3);
    expect(shell.grid.match(/linear-gradient/g)).toHaveLength(2);
    // One size for both grid layers; newer Chromium no longer repeats it per layer.
    expect(shell.gridSize).toMatch(/^48px 48px(, 48px 48px)?$/);
    for (const selector of ['#home', '#projects', '#experience', '#skills', '#techstack', '#certifications', '#about', '#education', '#contact', '.footer']) {
        await expect(page.locator(selector)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        await expect(page.locator(selector)).toHaveCSS('background-image', 'none');
        await expect(page.locator(selector)).toHaveCSS('border-top-width', '0px');
        await expect(page.locator(selector)).toHaveCSS('border-bottom-width', '0px');
    }
    expect(await page.locator('#skills').evaluate(element => getComputedStyle(element, '::before').content)).toBe('none');
    await expect(page.locator('.capability').first()).toHaveCSS('backdrop-filter', 'blur(22px) saturate(1.45)');
    await expect(page.locator('.capability').first()).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.72)');
    await expect(page.locator('#professionalCredentials')).toHaveCSS('display', 'grid');
    const grid = await page.locator('#professionalCapabilities .capability').evaluateAll(cards => cards.map(card => ({ width: card.getBoundingClientRect().width, top: card.getBoundingClientRect().top })));
    expect(grid[0].width).toBeGreaterThan(grid[1].width);
    expect(grid[2].width).toBeLessThan(grid[3].width);
    expect(grid[2].top).toBeGreaterThan(grid[0].top);
    await page.locator('#skills').screenshot({ path: testInfo.outputPath('aurora-glass-expertise.png'), animations: 'disabled' });
    await page.locator('#certifications').screenshot({ path: testInfo.outputPath('bento-credentials.png'), animations: 'disabled' });
});

test('career disclosures, toolkit usage filters and credential states support focused browsing', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('[data-record-type="work"] .career-focus')).toContainText('Bug fixes');
    await page.locator('[data-record-type="work"] summary').click();
    await expect(page.locator('[data-record-type="work"] details')).toHaveAttribute('open');
    await page.getByLabel('Usage', { exact: true }).selectOption('past');
    const visibleTools = page.locator('.toolkit-item:visible');
    await expect(visibleTools.first()).toContainText('Past experience');
    const total = await visibleTools.count();
    expect(total).toBeGreaterThan(0);
    for (const item of await visibleTools.all()) await expect(item).toContainText('Past experience');
    await page.getByLabel('Usage', { exact: true }).selectOption('current');
    await page.getByRole('searchbox', { name: 'Search toolkit' }).fill('Python');
    await expect(visibleTools).toHaveCount(1);
    await visibleTools.locator('summary').click();
    await expect(visibleTools.locator('.toolkit-context')).toContainText('Since 2018');
    await page.getByRole('button', { name: 'Clear toolkit search' }).click();
    await expect(page.getByRole('searchbox', { name: 'Search toolkit' })).toBeFocused();
    await expect(page.getByRole('searchbox', { name: 'Search toolkit' })).toHaveValue('');
    await page.getByRole('button', { name: 'Completed', exact: true }).click();
    await expect(page.locator('.credential-entry:visible')).toHaveCount(6);
    await page.getByRole('button', { name: 'In progress', exact: true }).click();
    await expect(page.locator('.credential-entry:visible')).toHaveCount(1);
    await expect(page.locator('.credential-entry:visible')).toContainText('Artificial Intelligence');
    await page.locator('[data-credential-filter="all"]').click();
    await expect(page.locator('.credential-entry:visible')).toHaveCount(7);
});

test('moderate card tilt is pointer-driven and resets for reduced motion and view changes', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    const card = page.locator('.capability').first();
    await card.hover({ position: { x: 35, y: 35 } });
    await expect(card).toHaveClass(/is-depth-active/);
    const rotation = await card.evaluate(element => element.style.getPropertyValue('--professional-transform'));
    expect(rotation).toContain('perspective(1100px)');
    const angles = Array.from(rotation.matchAll(/rotate[XY]\((-?[\d.]+)deg\)/g), match => Number(match[1]));
    expect(angles).toHaveLength(2);
    expect(angles.every(angle => Math.abs(angle) <= 2.2)).toBe(true);
    await page.mouse.move(1, 1);
    await expect(card).not.toHaveClass(/is-depth-active/);
    await expect(card).toHaveCSS('transform', 'none');
    await card.hover();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(card).toHaveCSS('transform', 'none');
    await expect(card).not.toHaveClass(/is-depth-active/);
    await card.locator('a').focus();
    await expect(card.locator('a')).toBeFocused();
    await page.evaluate(() => window.portfolioMode.setMode('dark'));
    expect(await card.evaluate(element => element.style.getPropertyValue('--professional-transform'))).toBe('');
    await page.evaluate(() => window.portfolioMode.setMode('light'));
    await expect(card).toHaveCSS('transform', 'none');
});

test('command buttons use bounded magnetic feedback and reset without pointer support', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    const button = page.locator('.hero .btn-primary');
    await button.hover({ position: { x: 8, y: 8 } });
    await expect.poll(() => button.evaluate(element => element.style.getPropertyValue('--magnetic-x'))).not.toBe('');
    const offset = await button.evaluate(element => ({
        x: parseFloat(element.style.getPropertyValue('--magnetic-x')),
        y: parseFloat(element.style.getPropertyValue('--magnetic-y'))
    }));
    expect(Math.abs(offset.x)).toBeLessThanOrEqual(3);
    expect(Math.abs(offset.y)).toBeLessThanOrEqual(2);
    await page.mouse.move(1, 1);
    expect(await button.evaluate(element => element.style.getPropertyValue('--magnetic-x'))).toBe('');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await button.hover({ position: { x: 8, y: 8 } });
    expect(await button.evaluate(element => element.style.getPropertyValue('--magnetic-x'))).toBe('');
    await expect(button).toHaveCSS('transform', 'none');
});