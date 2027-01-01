const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
    await page.route(/google-analytics\.com|googletagmanager\.com/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await page.addInitScript(() => {
        try {
            if (localStorage.getItem('theme') === null) localStorage.setItem('theme', 'light');
        } catch {}
    });
});

// Game pages run without Firebase in tests: scores stay local, nothing is submitted, and reCAPTCHA/App Check
// (which rejects the unregistered test host) never starts.
async function stubFirebase(page) {
    await page.route(/gstatic\.com\/firebasejs|firebase-config\.js/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
}

test('creative loader stays inactive in light and safely stops after a mode switch', async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/index.html', { waitUntil: 'load' });
    const cold = await page.evaluate(() => ({
        loader: !!window.loaderAnimation,
        blocking: document.body.classList.contains('loading-active'),
        active: window.portfolioMode.effects.some(effect => effect.active && effect.name !== 'cursor')
    }));
    expect(cold).toEqual({ loader: false, blocking: false, active: false });
    await page.evaluate(async () => {
        window.portfolioMode.setMode('dark');
        await window.portfolioMode.loadGroup('dark');
        window.portfolioMode.setMode('light');
    });
    await expect.poll(() => page.evaluate(() => ({
        done: window.loaderAnimation?.done,
        blocking: document.body.classList.contains('loading-active'),
        active: window.portfolioMode.effects.some(effect => effect.active && effect.name !== 'cursor')
    }))).toEqual({ done: true, blocking: false, active: false });
    await expect(page.locator('#home')).toBeVisible();
    expect(errors).toEqual([]);
});

test('light preview exposes readable selected work and working project filters', async ({ page }, testInfo) => {
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-portfolio-mode', 'light');
    await expect(page.locator('#home + #projects')).toHaveCount(1);
    await expect(page.locator('#projects .section-header')).toHaveCSS('opacity', '1');
    await page.getByRole('button', { name: 'AI & ML', exact: true }).click();
    await expect(page.locator('#projects .project-card:visible')).toHaveCount(1);
    await expect(page.locator('.work-count')).toHaveText('1 project');
    await page.getByRole('button', { name: 'Web', exact: true }).click();
    await expect(page.locator('#projects .project-card:visible')).toHaveCount(3);
    await page.getByRole('button', { name: 'Immersive', exact: true }).click();
    await expect(page.locator('#projects .project-card:visible')).toHaveCount(2);
    await page.getByRole('button', { name: 'All work', exact: true }).click();
    await expect(page.locator('#projects .project-card:visible')).toHaveCount(6);
    await expect(page.locator('.work-actions a[href="#"]')).toHaveCount(0);
    await expect(page.locator('.work-actions a[href="https://github.com/Hitesh-Joshi15"]')).toHaveCount(0);
    for (const card of await page.locator('#projects .project-card').all()) {
        await card.scrollIntoViewIfNeeded();
        await expect(card).toHaveClass(/fade-in/);
        await expect(card).toHaveCSS('opacity', '1');
        await expect(card.locator('.project-title')).toBeVisible();
    }
    await page.locator('[data-project="portfolio"]').screenshot({ path: testInfo.outputPath('selected-project.png'), animations: 'disabled', scale: 'css' });
});

test('footer games link opens the Tools games list without loading games on the portfolio', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    const link = page.getByRole('link', { name: 'Developer games', exact: true });
    await expect(link).toHaveAttribute('href', 'tools/games.html');
    expect(await page.evaluate(() => typeof window.GameHub)).toBe('undefined');
    await expect(page.locator('#typingGame, script[data-portfolio-group="games"]')).toHaveCount(0);
    await link.click();
    await expect(page).toHaveURL(/\/tools\/games\.html$/);
});

test('the play page returns to the games list without a valid game', async ({ page }) => {
    await stubFirebase(page);
    for (const query of ['', '?game=nope']) {
        await page.goto(`/tools/play.html${query}`);
        await expect(page).toHaveURL(/\/tools\/games\.html$/);
    }
});

test('cold light startup does not download visual, chart, avatar, or game dependencies', async ({ page }) => {
    const requests = [];
    page.on('request', request => requests.push(request.url()));
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('#home .hero-title')).toBeVisible();
    const optional = requests.filter(url => /three(?:\.min)?\.js|GLTFLoader|FBXLoader|chart\.min\.js|firebase|typing-game|word-tetris|philosophy-section|loader-animation|shader-background|particles\.js|pretext@/i.test(url));
    expect(optional).toEqual([]);
    expect(await page.evaluate(() => ({
        three: typeof window.THREE,
        chart: typeof window.Chart,
        avatar: typeof window.philosophySection,
        games: typeof window.GameHub,
        cursor: getComputedStyle(document.body).cursor
    }))).toEqual({ three: 'undefined', chart: 'undefined', avatar: 'undefined', games: 'undefined', cursor: 'auto' });
});

for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 320, height: 740 }
]) {
    test(`light preview fits ${viewport.width}px with visible work and usable navigation`, async ({ page }, testInfo) => {
        await page.setViewportSize(viewport);
        await page.goto('/index.html', { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        const geometry = await page.evaluate(() => {
            const rect = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
            return { width: innerWidth, viewportHeight: innerHeight, hero: rect('#home'), title: rect('.hero-title'), logo: rect('.logo'), controls: rect('.nav-controls') };
        });
        expect(geometry.width).toBe(viewport.width);
        expect(geometry.hero.bottom).toBeLessThan(viewport.height - 40);
        expect(geometry.title.left).toBeGreaterThanOrEqual(0);
        expect(geometry.title.right).toBeLessThanOrEqual(viewport.width);
        expect(geometry.logo.right).toBeLessThanOrEqual(geometry.controls.left);
        expect(geometry.controls.right).toBeLessThanOrEqual(viewport.width);
        const portrait = page.locator('.intro-portrait img');
        await expect(portrait).toBeVisible();
        expect(await portrait.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
        const portraitBounds = await portrait.boundingBox();
        expect(portraitBounds.width).toBeGreaterThanOrEqual(viewport.width > 860 ? 260 : viewport.width > 600 ? 180 : 90);
        expect(portraitBounds.x + portraitBounds.width).toBeLessThanOrEqual(viewport.width);
        expect(await page.locator('.hero-title').evaluate(element => [
            getComputedStyle(element, '::before').display,
            getComputedStyle(element, '::after').display
        ])).toEqual(['none', 'none']);
        await expect(page.locator('#projects .section-header')).toHaveCSS('opacity', '1');
        if (viewport.width <= 860) {
            const menu = page.locator('button.hamburger');
            await expect(menu).toHaveAccessibleName('Open navigation');
            await expect(menu).toBeInViewport();
            expect(await page.locator('#primaryNav').evaluate(element => element.inert)).toBe(true);
            await menu.focus();
            await page.keyboard.press('Space');
            await expect(menu).toHaveAttribute('aria-expanded', 'true');
            await expect(menu).toHaveAccessibleName('Close navigation');
            await expect(page.locator('#primaryNav a:visible')).toHaveCount(4);
            await page.keyboard.press('Escape');
            await expect(menu).toHaveAttribute('aria-expanded', 'false');
            await expect(menu).toHaveAccessibleName('Open navigation');
            await expect(menu).toBeFocused();
        } else {
            await expect(page.locator('#primaryNav a:visible')).toHaveCount(4);
        }
        await page.screenshot({ path: testInfo.outputPath(`light-${viewport.width}.png`), animations: 'disabled', scale: 'css' });
    });
}

test('saved dark restores the original layout and survives repeated mode switches', async ({ page }, testInfo) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.evaluate(() => localStorage.setItem('theme', 'dark'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => Promise.all([portfolioMode.loadGroup('dark'), portfolioMode.loadGroup('charts')]));
    await expect(page.locator('#loader')).toHaveClass(/hidden/, { timeout: 30000 });
    await expect(page.locator('#primaryNav a:visible')).toHaveCount(9);
    await expect(page.locator('.hero-title')).toHaveCSS('font-family', 'Orbitron, sans-serif');
    expect(await page.locator('body > section:not(.professional-only)').evaluateAll(sections => sections.map(section => section.id)))
        .toEqual(['home', 'about', 'experience', 'projects', 'skills', 'certifications', 'techstack', 'philosophy', 'contact']);
    await expect(page.locator('.professional-only:visible')).toHaveCount(0);
    await expect(page.locator('.sound-toggle')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Developer games', exact: true })).toBeVisible();
    await expect(page.locator('#threeScene canvas')).toHaveCount(1);
    const sampleCanvas = () => page.evaluate(() => new Promise(resolve => {
        requestAnimationFrame(() => {
            const source = document.querySelector('#threeScene canvas');
            const sample = document.createElement('canvas');
            sample.width = 96;
            sample.height = 64;
            const context = sample.getContext('2d');
            context.drawImage(source, 0, 0, 96, 64);
            const pixels = context.getImageData(0, 0, 96, 64).data;
            let painted = 0;
            let checksum = 0;
            for (let offset = 0; offset < pixels.length; offset += 4) {
                if (pixels[offset + 3] > 0) painted++;
                checksum += (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) * (offset + 1);
            }
            resolve({ painted, checksum });
        });
    }));
    await expect.poll(async () => (await sampleCanvas()).painted).toBeGreaterThan(20);
    const initialPixels = await sampleCanvas();
    await page.mouse.move(1000, 350);
    await expect.poll(async () => (await sampleCanvas()).checksum).not.toBe(initialPixels.checksum);
    await page.screenshot({ path: testInfo.outputPath('dark-desktop.png'), animations: 'disabled', scale: 'css' });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.hamburger')).toBeInViewport();
    await expect.poll(async () => (await sampleCanvas()).painted).toBeGreaterThan(20);
    await page.screenshot({ path: testInfo.outputPath('dark-mobile.png'), animations: 'disabled', scale: 'css' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('#name').fill('Preserved draft');
    for (let round = 0; round < 10; round++) {
        await page.evaluate(() => { portfolioMode.setMode('light'); portfolioMode.setMode('dark'); });
    }
    await expect(page.locator('#threeScene canvas')).toHaveCount(1);
    expect(await page.evaluate(() => portfolioMode.effects.filter(effect => effect.failed))).toEqual([]);
    await page.evaluate(() => portfolioMode.setMode('light'));
    await expect(page.locator('#name')).toHaveValue('Preserved draft');
    expect(await page.evaluate(() => portfolioMode.effects.every(effect => !effect.active || effect.name === 'cursor'))).toBe(true);
    expect(errors).toEqual([]);
});

test('late dark downloads stay inactive after returning to light', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.evaluate(async () => {
        portfolioMode.setMode('dark');
        portfolioMode.setMode('light');
        await portfolioMode.loadGroup('dark');
    });
    expect(await page.evaluate(() => portfolioMode.effects.every(effect => !effect.active || effect.name === 'cursor'))).toBe(true);
    await expect(page.locator('#threeScene canvas')).toHaveCount(0);
    expect(await page.evaluate(() => window.loaderAnimation)).toBeUndefined();
    await page.evaluate(() => portfolioMode.setMode('dark'));
    await expect(page.locator('#openGames')).toBeVisible();
    await page.evaluate(() => portfolioMode.setMode('light'));
});

test('a failed game script can be retried without duplicate instances', async ({ page }) => {
    let attempts = 0;
    await stubFirebase(page);
    await page.route('**/typing-game.js*', route => {
        attempts++;
        return attempts === 1 ? route.fulfill({ status: 503, body: '', contentType: 'text/javascript' }) : route.continue();
    });
    await page.goto('/tools/play.html?game=typing', { waitUntil: 'load' });
    await expect(page.locator('#playError')).toBeVisible();
    await page.getByRole('link', { name: 'Try again' }).click();
    await expect(page.getByRole('dialog', { name: 'Developer games' })).toBeVisible();
    expect(attempts).toBe(2);
    expect(await page.evaluate(() => window.initializeGameHub() === window.initializeGameHub())).toBe(true);
    await expect(page.getByRole('dialog', { name: 'Developer games' })).toHaveCount(1);
});

test('all eighteen games load on demand and their start and back paths work', async ({ page }) => {
    test.setTimeout(120000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await stubFirebase(page);
    await page.addInitScript(() => {
        try { localStorage.setItem('playerName', 'Tester'); } catch {}
    });
    await page.goto('/tools/games.html', { waitUntil: 'load' });
    const games = await page.locator('a[href^="play.html?game="]').evaluateAll(links => links.map(link => new URL(link.href).searchParams.get('game')));
    expect(new Set(games).size).toBe(18);
    for (const game of games) {
        await test.step(game, async () => {
            await page.goto(`/tools/play.html?game=${game}`, { waitUntil: 'load' });
            const dialog = page.getByRole('dialog', { name: 'Developer games' });
            await expect(dialog.locator('.highscore-preview')).toBeVisible();
            expect(await page.evaluate(id => Object.keys(window.initializeGameHub().games), game)).toEqual([game]);
            await page.evaluate(() => window.initializeGameHub().backToMenu());
            await expect(page).toHaveURL(/\/tools\/games\.html$/);
        });
    }
    expect(errors).toEqual([]);
});

test('a first-time player names themselves once before any game starts', async ({ page }) => {
    await stubFirebase(page);
    await page.goto('/tools/play.html?game=snake', { waitUntil: 'load' });
    const name = page.getByLabel('Player name');
    await expect(name).toBeFocused();
    await page.getByRole('button', { name: 'Start' }).click();
    await expect(page.locator('.game-name-error')).toContainText('needed');
    await name.fill('Anonymous');
    await name.press('Enter');
    await expect(page.locator('.game-name-error')).toContainText('Anonymous');
    await name.fill('Neo');
    await name.press('Enter');
    await expect(page.locator('#typingGame [data-gk="name-label"]')).toHaveText('Neo');
    expect(await page.evaluate(() => localStorage.getItem('playerName'))).toBe('Neo');
    await page.goto('/tools/play.html?game=memory', { waitUntil: 'load' });
    await expect(page.locator('#typingGame .highscore-preview')).toBeVisible();
    await expect(page.locator('.game-name-gate')).toHaveCount(0);
});

test('games still start when browser storage is blocked', async ({ page }) => {
    await stubFirebase(page);
    await page.addInitScript(() => {
        for (const name of ['localStorage', 'sessionStorage']) {
            Object.defineProperty(window, name, { get() { throw new DOMException('Storage unavailable', 'SecurityError'); } });
        }
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/tools/play.html?game=snake', { waitUntil: 'load' });
    const name = page.getByLabel('Player name');
    await name.fill('Neo');
    await name.press('Enter');
    await expect(page.locator('#typingGame .highscore-preview')).toBeVisible();
    await expect(page.locator('#typingGame [data-gk="name-label"]')).toHaveText('Neo');
    expect(errors).toEqual([]);
});

test('reduced motion leaves decorative systems inactive in dark mode', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.evaluate(async () => {
        portfolioMode.setMode('dark');
        await portfolioMode.loadGroup('dark');
    });
    const active = await page.evaluate(() => portfolioMode.effects.filter(effect => effect.active).map(effect => effect.name));
    expect(active.every(name => ['skills-radar', 'spiral-timeline'].includes(name))).toBe(true);
    await expect(page.locator('#loader')).toBeHidden();
    await expect(page.locator('body')).toHaveCSS('cursor', 'auto');
    await expect(page.locator('#threeScene canvas')).toHaveCount(0);
    await expect(page.locator('.typed-text')).toHaveText('Software Engineer');
});

test('section context and legacy philosophy links remain meaningful in light mode', async ({ page }) => {
    await page.goto('/index.html#philosophy', { waitUntil: 'load' });
    await expect.poll(() => page.locator('#about').evaluate(element => Math.abs(element.getBoundingClientRect().top - 90))).toBeLessThan(2);
    await page.evaluate(() => document.getElementById('projects').scrollIntoView({ behavior: 'instant' }));
    await page.evaluate(() => portfolioMode.setMode('dark'));
    expect(await page.locator('#projects').evaluate(element => Math.abs(element.getBoundingClientRect().top))).toBeLessThan(2);
    await page.evaluate(() => portfolioMode.setMode('light'));
    await expect.poll(() => page.locator('#projects').evaluate(element => Math.abs(element.getBoundingClientRect().top - 90))).toBeLessThan(2);
});

test('keyboard focus and Escape follow a leaderboard above the game', async ({ page }) => {
    await stubFirebase(page);
    await page.addInitScript(() => {
        try { localStorage.setItem('playerName', 'Tester'); } catch {}
    });
    await page.goto('/tools/play.html?game=typing', { waitUntil: 'load' });
    await expect(page.locator('#typingGame')).toHaveClass(/active/);
    await expect(page.locator('#typingGame .highscore-preview')).toBeVisible();
    await page.evaluate(() => window.currentScoreManager.showLeaderboard());
    await expect(page.locator('#leaderboardModal')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.locator('#leaderboardModal .btn-close-leaderboard')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#leaderboardModal')).toHaveCount(0);
    await expect(page.locator('#typingGame')).toHaveClass(/active/);
    await expect(page.locator('#typingGame .btn-view-leaderboard')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/tools\/games\.html$/);
});

test('light mode remains usable with unavailable browser storage', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Storage unavailable', 'SecurityError'); } });
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('html')).toHaveAttribute('data-portfolio-mode', 'light');
    await expect(page.locator('#home .hero-title')).toBeVisible();
    await page.getByRole('button', { name: 'Web', exact: true }).click();
    await expect(page.locator('.work-count')).toHaveText('3 projects');
    expect(errors).toEqual([]);
});

test('light controls meet contrast thresholds and remain usable at 200 percent zoom', async ({ page }, testInfo) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    const contrast = await page.evaluate(() => {
        function luminance(color) {
            const channels = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(channel => {
                const normalized = channel / 255;
                return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
            });
            return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
        }
        function visibleBackground(element) {
            for (let current = element; current; current = current.parentElement) {
                const color = getComputedStyle(current).backgroundColor;
                const channels = color.match(/[\d.]+/g)?.map(Number) || [];
                if (channels.length === 3 || channels[3] > 0) return color;
            }
            return 'rgb(255, 255, 255)';
        }
        return [
            ['.hero-title', '#home'],
            ['.intro-summary', '#home'],
            ['.hero .btn-primary', '.hero .btn-primary'],
            ['.nav-link', '.navbar'],
            ['.work-filters button[aria-pressed="true"]', '.work-filters button[aria-pressed="true"]'],
            ['.project-description', '.project-card']
        ].map(([foreground, background]) => {
            const text = luminance(getComputedStyle(document.querySelector(foreground)).color);
            const surface = luminance(visibleBackground(document.querySelector(background)));
            return { selector: foreground, ratio: (Math.max(text, surface) + 0.05) / (Math.min(text, surface) + 0.05) };
        });
    });
    for (const pair of contrast) expect(pair.ratio, pair.selector).toBeGreaterThanOrEqual(4.5);
    await page.setViewportSize({ width: 720, height: 450 });
    await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
    await page.screenshot({ path: testInfo.outputPath('light-zoom-200.png'), animations: 'disabled', scale: 'css' });
    const overflow = await page.evaluate(() => Array.from(document.querySelectorAll('.navbar .logo, .navbar .nav-controls, .navbar .hamburger, .hero .hero-title, .hero .btn, .work-filters button'))
        .filter(element => element.getClientRects().length)
        .filter(element => { const rect = element.getBoundingClientRect(); return rect.left < 0 || rect.right > innerWidth; })
        .map(element => element.className));
    expect(overflow).toEqual([]);
});

test('the unchanged 3D room entry and exit restore the selected portfolio mode', async ({ page }) => {
    test.setTimeout(90000);
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.locator('#enterWorld').click();
    await expect(page).toHaveURL(/world\.html$/);
    await expect(page.locator('.world-exit')).toBeVisible({ timeout: 60000 });
    await page.locator('.world-exit').click();
    await expect(page).toHaveURL(/index\.html$/);
    await expect(page.locator('html')).toHaveAttribute('data-portfolio-mode', 'light');
    await expect(page.locator('#home + #projects')).toHaveCount(1);
});

test('one loader click skips directly to the settled Creative experience', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.evaluate(() => window.portfolioMode.setMode('dark'));
    await expect(page.locator('#loader')).toBeVisible({ timeout: 30000 });
    await page.locator('#loader').click({ position: { x: 20, y: 20 } });
    await expect(page.locator('#loader')).toBeHidden({ timeout: 3000 });
    await expect(page.locator('.professional-only:visible')).toHaveCount(0);
    await page.locator('#projects').scrollIntoViewIfNeeded();
    await expect(page.locator('#projects .project-card:visible')).toHaveCount(6);
});