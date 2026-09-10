const { test, expect } = require('@playwright/test');

test.use({ colorScheme: 'dark', deviceScaleFactor: 1 });

test.beforeEach(async ({ page }) => {
    await page.route(/google-analytics\.com|googletagmanager\.com/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await page.addInitScript(() => localStorage.setItem('theme', 'light'));
});

test('white and blue palette stays light with a dark browser preference', async ({ page }, testInfo) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('html')).toHaveAttribute('data-portfolio-mode', 'light');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light only');
    await expect(page.locator('.hero')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator('.navbar')).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.76)');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(251, 252, 255)');
    await expect(page.locator('.hero-title')).toHaveCSS('font-family', 'Geist, Manrope, sans-serif');
    await expect(page.locator('.hero-title')).toHaveCSS('color', 'rgb(23, 33, 47)');
    await expect(page.locator('.intro-summary')).toHaveCSS('color', 'rgb(75, 85, 99)');
    await expect(page.locator('.project-description').first()).toHaveCSS('color', 'rgb(75, 85, 99)');
    await expect(page.locator('.project-kind').first()).toHaveCSS('color', 'rgb(14, 116, 144)');
    await expect(page.locator('.navbar .logo-monogram')).toHaveCSS('background-color', 'rgb(37, 99, 235)');
    await expect(page.locator('.navbar .logo-monogram img')).toHaveAttribute('src', 'images/loader-logo.png');
    await expect(page.locator('.navbar .logo-monogram')).toHaveText('');
    await expect(page.locator('.hero .btn-primary')).toHaveCSS('background-color', 'rgb(37, 99, 235)');
    await expect(page.locator('.work-filters [aria-pressed="true"]')).toHaveCSS('background-color', 'rgb(234, 241, 255)');
    await page.locator('.hero .btn-primary').hover();
    await expect(page.locator('.hero .btn-primary')).toHaveCSS('background-color', 'rgb(29, 78, 216)');
    await page.mouse.move(1400, 100);
    await page.screenshot({ path: testInfo.outputPath('white-blue-desktop.png'), animations: 'disabled', scale: 'css' });
});

test('automatic darkening cannot repaint the professional light canvas', async ({ page }, testInfo) => {
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setAutoDarkModeOverride', { enabled: true });
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('#professionalIntro')).toBeHidden();
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light only');
    const button = await page.locator('.hero .btn-primary').boundingBox();
    const screenshot = await page.screenshot({ path: testInfo.outputPath('white-blue-auto-dark.png'), animations: 'disabled', scale: 'css' });
    const pixels = await page.evaluate(async ({ encoded, buttonPoint }) => {
        const response = await fetch(`data:image/png;base64,${encoded}`);
        const bitmap = await createImageBitmap(await response.blob());
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const background = Array.from(context.getImageData(20, 100, 1, 1).data);
        const action = Array.from(context.getImageData(buttonPoint.x, buttonPoint.y, 1, 1).data);
        bitmap.close();
        return { background, action };
    }, {
        encoded: screenshot.toString('base64'),
        buttonPoint: { x: Math.round(button.x + 5), y: Math.round(button.y + button.height / 2) }
    });
    expect(pixels.background[3]).toBe(255);
    expect(pixels.background.slice(0, 3).every(channel => channel > 215)).toBe(true);
    expect(pixels.background[2]).toBeGreaterThanOrEqual(pixels.background[0]);
    expect(pixels.action[3]).toBe(255);
    expect(pixels.action[2]).toBeGreaterThan(180);
    expect(pixels.action[1]).toBeLessThan(130);
    expect(pixels.action[0]).toBeLessThan(70);
    await session.detach();
});

test('detected browser recoloring gets readable text and an honest notice', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('#browserAppearanceNotice')).toBeHidden();
    const override = await page.addStyleTag({ content: 'body, body.light-theme .hero, body.light-theme .navbar { background-color: #181818 !important; }' });
    await expect(page.locator('html')).toHaveAttribute('data-browser-palette', 'dark');
    await expect(page.locator('.hero-title')).toHaveCSS('color', 'rgb(244, 246, 251)');
    await expect(page.locator('.intro-summary')).toHaveCSS('color', 'rgb(196, 204, 216)');
    await expect(page.locator('#browserAppearanceNotice')).toBeVisible();
    await expect(page.locator('#browserAppearanceMessage')).toContainText('browser is applying dark colors');
    await override.evaluate(element => element.remove());
    await expect(page.locator('html')).not.toHaveAttribute('data-browser-palette');
    await expect(page.locator('#browserAppearanceNotice')).toBeHidden();
    await expect(page.locator('.hero-title')).toHaveCSS('color', 'rgb(23, 33, 47)');
});

test('system contrast preferences remain respected and are not called dark mode', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('#browserAppearanceNotice')).toBeHidden();
    await expect(page.locator('body')).toHaveCSS('forced-color-adjust', 'auto');
    await expect(page.locator('html')).not.toHaveAttribute('data-browser-palette');
});