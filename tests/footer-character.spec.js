const { test, expect } = require('@playwright/test');

test('footer character shares the original footer content without an extra section or copy', async ({ page }, testInfo) => {
    test.setTimeout(120000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/google-analytics\.com|googletagmanager\.com/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await page.addInitScript(() => localStorage.setItem('theme', 'light'));
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('section#meet, .footer-story, .footer-signoff, .footer-flow-lines, .footer-character-flow, .character-controls')).toHaveCount(0);
    const stage = page.locator('.footer-content#professionalCharacterStage');
    const originalCopy = await stage.locator('.footer-section').allTextContents();
    await stage.scrollIntoViewIfNeeded();
    await expect(stage).toHaveClass(/character-ready/, { timeout: 60000 });
    const canvas = stage.locator('canvas');
    await expect(canvas).toBeVisible();
    const initialPlacement = await stage.evaluate(element => {
        const character = window.professionalCharacter;
        character.resize();
        const stageBounds = element.getBoundingClientRect();
        const sections = element.querySelectorAll('.footer-section');
        const quickLinks = sections[1].getBoundingClientRect();
        const connect = sections[2].getBoundingClientRect();
        const obstacleCenter = stageBounds.left + (character.obstacle.left + character.obstacle.right) / 2;
        const gapCenter = (quickLinks.right + connect.left) / 2;
        const linkLefts = Array.from(sections[1].querySelectorAll('a'), link => link.getBoundingClientRect().left);
        return { obstacleCenter, gapCenter, linkLefts };
    });
    expect(Math.abs(initialPlacement.obstacleCenter - initialPlacement.gapCenter)).toBeLessThan(12);
    expect(Math.max(...initialPlacement.linkLefts) - Math.min(...initialPlacement.linkLefts)).toBeLessThan(2);
    await page.evaluate(() => window.professionalCharacter.walkTo(-1000));
    await expect.poll(() => page.evaluate(() => window.professionalCharacter.state), { timeout: 20000 }).toBe('idle');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await stage.scrollIntoViewIfNeeded();
        await page.evaluate(() => window.professionalCharacter.resize());
        const canvasBounds = await canvas.boundingBox();
        expect(canvasBounds.x).toBeCloseTo(0, 0);
        expect(canvasBounds.width).toBe(width);
        for (const edge of ['left', 'right']) {
            await page.evaluate(side => {
                const character = window.professionalCharacter;
                character.walkTo(side === 'left' ? -1000 : 1000);
            }, edge);
            await expect.poll(() => page.evaluate(() => window.professionalCharacter.state), { timeout: 20000 }).toBe('idle');
            expect(await page.evaluate(() => {
                const character = window.professionalCharacter;
                return Math.abs(character.actor.position.x - character.targetX);
            })).toBeLessThan(0.001);
            const bounds = await page.evaluate(() => {
                const character = window.professionalCharacter;
                character.render();
                const sample = document.createElement('canvas');
                sample.width = character.stageWidth;
                sample.height = character.stageHeight;
                const context = sample.getContext('2d');
                context.drawImage(character.canvas, 0, 0, sample.width, sample.height);
                const data = context.getImageData(0, 0, sample.width, sample.height).data;
                let left = sample.width, right = 0, top = sample.height, bottom = 0;
                for (let offset = 0; offset < data.length; offset += 4) {
                    if (data[offset + 3] < 200) continue;
                    const column = offset / 4 % sample.width;
                    const row = Math.floor(offset / 4 / sample.width);
                    left = Math.min(left, column);
                    right = Math.max(right, column);
                    top = Math.min(top, row);
                    bottom = Math.max(bottom, row);
                }
                return { left, right, top, bottom, width: sample.width };
            });
            expect(bounds.bottom - bounds.top).toBeGreaterThan(width > 768 ? 180 : 135);
            expect(bounds.left).toBeGreaterThanOrEqual(2);
            expect(bounds.right).toBeLessThan(bounds.width - 2);
            expect(edge === 'left' ? bounds.left : bounds.width - bounds.right).toBeLessThan(45);
        }
    }
    for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await stage.scrollIntoViewIfNeeded();
        for (const fraction of [-0.7, 0, 0.7]) {
            await page.evaluate(value => {
                const character = window.professionalCharacter;
                character.resize();
                character.walkTo(character.limit * value);
            }, fraction);
            await expect.poll(() => page.evaluate(() => window.professionalCharacter.state), { timeout: 12000 }).toBe('idle');
            await expect.poll(() => stage.evaluate(element => {
                const base = element.getBoundingClientRect();
                const obstacle = window.professionalCharacter.obstacle;
                const nodes = Array.from(element.querySelectorAll('.footer-section h3, .footer-section p, .footer-section a'));
                return nodes.flatMap(node => {
                    if (!node.getClientRects().length) return [];
                    const range = document.createRange();
                    range.selectNodeContents(node);
                    const boxes = node.closest('.footer-social') ? [node.getBoundingClientRect()] : Array.from(range.getClientRects());
                    return boxes.filter(rect => {
                        const left = rect.left - base.left;
                        const top = rect.top - base.top;
                        return rect.right > innerWidth + 1 || rect.left < 0 || (left < obstacle.right && left + rect.width > obstacle.left && top < obstacle.bottom && top + rect.height > obstacle.top);
                    }).map(() => node.textContent.trim() || node.getAttribute('aria-label'));
                });
            }), { message: `Footer text clearance at ${width}px, position ${fraction}` }).toEqual([]);
            expect(await stage.locator('.footer-section').allTextContents()).toEqual(originalCopy);
            expect(await stage.evaluate(element => element.clientHeight)).toBeLessThan(width > 768 ? 370 : 650);
        }
        const pixels = await page.evaluate(() => {
            const character = window.professionalCharacter;
            character.render();
            const sample = document.createElement('canvas');
            sample.width = sample.height = 128;
            const context = sample.getContext('2d');
            context.drawImage(character.canvas, 0, 0, 128, 128);
            const data = context.getImageData(0, 0, 128, 128).data;
            let painted = 0;
            let left = 128, right = 0, top = 128, bottom = 0;
            for (let offset = 0; offset < data.length; offset += 4) {
                if (data[offset + 3] < 200) continue;
                painted++;
                const column = offset / 4 % 128;
                const row = Math.floor(offset / 4 / 128);
                left = Math.min(left, column);
                right = Math.max(right, column);
                top = Math.min(top, row);
                bottom = Math.max(bottom, row);
            }
            return { painted, left, right, top, bottom };
        });
        expect(pixels.painted).toBeGreaterThan(70);
        expect(pixels.left).toBeGreaterThan(0);
        expect(pixels.right).toBeLessThan(127);
        expect(pixels.top).toBeGreaterThan(0);
        expect(pixels.bottom).toBeLessThan(127);
        await stage.screenshot({ path: testInfo.outputPath(`original-footer-${width}.png`), animations: 'disabled' });
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => {
        const character = window.professionalCharacter;
        const play = character.play.bind(character);
        window.footerActions = [];
        character.play = name => {
            play(name);
            window.footerActions.push({ name, state: character.state });
        };
    });
    await canvas.focus();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.footerActions.at(-1))).toEqual({ name: 'wave', state: 'wave' });
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.footerActions.at(-1))).toEqual({ name: 'bow', state: 'bow' });
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.professionalCharacter.frame)).toBeNull();
    await stage.getByRole('link', { name: 'Home', exact: true }).click();
    await expect(page.locator('#home .hero-title')).toBeInViewport();
    await page.evaluate(() => window.portfolioMode.setMode('dark'));
    await expect(canvas).toBeHidden();
    expect(await page.locator('.footer-character-exclusion').evaluateAll(elements => elements.every(element => getComputedStyle(element).display === 'none'))).toBe(true);
    expect(errors).toEqual([]);
});