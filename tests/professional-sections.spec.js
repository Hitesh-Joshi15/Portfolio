const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
    await page.route(/google-analytics\.com|googletagmanager\.com/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await page.addInitScript(() => localStorage.setItem('theme', 'light'));
});

test('career separates employment and internship from education using the shared records', async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('#professionalCareer .career-entry')).toHaveCount(2);
    await expect(page.locator('[data-record-type="work"]')).toContainText('Full-time role');
    await expect(page.locator('[data-record-type="internship"]')).toContainText('Software Engineering Intern');
    await expect(page.locator('#professionalCareer')).not.toContainText('M.Tech');
    await expect(page.locator('#experience .timeline-container')).toBeHidden();
    await expect(page.locator('#professionalEducation .education-entry')).toHaveCount(2);
    await expect(page.locator('#professionalEducation')).toContainText('alongside full-time work');
    await page.locator('#education summary').click();
    await expect(page.locator('#earlierEducation article')).toHaveCount(2);
    expect(await page.evaluate(() => window.PROFILE_EXPERIENCE.length)).toBe(6);
    await page.locator('[data-record-type="work"] summary').click();
    await expect(page.locator('[data-record-type="work"] details')).toHaveAttribute('open');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#professionalCareer')).toHaveCSS('display', 'block');
    expect(await page.locator('.career-content').first().evaluate(element => element.getBoundingClientRect().right <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
});

test('the dark spiral keeps all original records and returns after a light switch', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('.timeline-card')).toHaveCount(0);
    await page.evaluate(() => window.portfolioMode.setMode('dark'));
    await expect(page.locator('.timeline-card')).toHaveCount(6);
    await expect(page.locator('#education')).toBeHidden();
    await expect(page.locator('#experience .section-title')).toHaveText('My Journey');
    await page.evaluate(() => window.portfolioMode.setMode('light'));
    await expect(page.locator('#experience .section-title')).toHaveText('Career experience');
    await expect(page.locator('#professionalCareer')).toBeVisible();
    await page.evaluate(() => window.portfolioMode.setMode('dark'));
    await expect(page.locator('.timeline-card')).toHaveCount(6);
    await expect(page.locator('#experience .section-title')).toHaveText('My Journey');
});

test('expertise and toolkit use professional views with combined search and category filtering', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('.capability')).toHaveCount(4);
    await expect(page.locator('.capability').first()).toContainText('Feature development');
    await expect(page.locator('.capability').first()).toContainText('established Patient Financial Manager');
    await expect(page.locator('.capability').nth(2)).toContainText('Bug fixes & production support');
    await expect(page.locator('#professionalCapabilities')).not.toContainText('Revenue systems & integrations');
    await expect(page.locator('#professionalCareer')).toContainText('enhance and maintain the existing application');
    await expect(page.locator('#professionalCareer')).toContainText('revenue-management system');
    await expect(page.locator('#professionalCareer')).toContainText('patient registration, advance slot booking, and final billing');
    await expect(page.locator('#skills .skills-content')).toBeHidden();
    await expect(page.locator('#techstack .techstack-content')).toBeHidden();
    const total = await page.evaluate(() => window.getAllSkills().length);
    expect(total).toBe(37);
    await expect(page.locator('.toolkit-item:visible')).toHaveCount(total);
    await page.locator('[data-toolkit-filter="ai"]').click();
    await expect(page.locator('.toolkit-item:visible')).toHaveCount(4);
    await expect(page.locator('#professionalToolkit')).not.toContainText(/NumPy|Pandas/);
    await expect(page.locator('.toolkit-item').filter({ hasText: 'Scikit-learn' })).toContainText('Current use');
    await expect(page.locator('.toolkit-item').filter({ hasText: 'Jupyter Notebook' })).toContainText('Current use');
    await expect(page.locator('.toolkit-item').filter({ hasText: 'Anaconda' })).toContainText('Current use');
    await expect(page.locator('.toolkit-item').filter({ hasText: 'Google Colab' })).toContainText('Current use');
    await expect(page.locator('.toolkit-item').filter({ hasText: 'Ubuntu Linux' })).toContainText('Occasional use');
    await expect(page.locator('.toolkit-item').filter({ hasText: 'Kali Linux' })).toContainText('Exploring');
    const bigData = page.locator('.toolkit-item').filter({ hasText: 'Big Data Fundamentals' });
    await expect(bigData).toContainText('Exploring');
    await page.getByRole('searchbox', { name: 'Search toolkit' }).fill('llm');
    await expect(page.locator('.toolkit-item:visible')).toHaveCount(1);
    await page.getByRole('searchbox', { name: 'Search toolkit' }).fill('nonexistent');
    await expect(page.locator('#toolkitEmpty')).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search toolkit' }).fill('');
    await page.locator('[data-toolkit-filter="all"]').click();
    await expect(page.locator('.toolkit-item:visible')).toHaveCount(total);
    await bigData.locator('summary').click();
    await expect(bigData).toContainText('not a current specialization');
    await expect(page.locator('#professionalToolkit')).not.toContainText('%');
});

test('recognition and certificates retain genuine links without progress scores', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await expect(page.locator('.recognition-entry')).toHaveCount(3);
    await expect(page.locator('.credential-entry')).toHaveCount(7);
    await expect(page.locator('#credentialCount')).toHaveText('6 completed / 1 in progress');
    await expect(page.locator('#certifications .certifications-content')).toBeHidden();
    await page.locator('.credential-entry summary').first().click();
    await expect(page.locator('.credential-entry').first().getByRole('link', { name: 'View certificate' })).toBeVisible();
    await expect(page.locator('#professionalCredentials a[href="#"]')).toHaveCount(0);
    await expect(page.locator('#professionalCredentials')).not.toContainText('100%');
    await page.setViewportSize({ width: 320, height: 740 });
    const overflow = await page.locator('.capability, .credential-entry, .toolkit-item').evaluateAll(elements => elements
        .filter(element => element.getClientRects().length)
        .filter(element => element.getBoundingClientRect().right > innerWidth + 1).length);
    expect(overflow).toBe(0);
});

for (const width of [1440, 768, 390, 320]) {
    test(`complete professional page is readable at ${width}px`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
        await page.goto('/index.html', { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator('#about .terminal-output').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        await expect(page.locator('#openGames i').first()).toHaveCSS('color', 'rgb(37, 99, 235)');
        for (const id of ['experience', 'skills', 'techstack', 'certifications', 'about', 'education', 'contact', 'meet']) {
            const section = page.locator(`#${id}`);
            await section.scrollIntoViewIfNeeded();
            const defects = await section.evaluate(root => Array.from(root.querySelectorAll('h2,h3,p,a,button,input,summary,li'))
                .filter(element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden' && getComputedStyle(element).clipPath === 'none')
                .filter(element => {
                    const rect = element.getBoundingClientRect();
                    return rect.right > innerWidth + 1 || rect.left < -1 || getComputedStyle(element).opacity === '0';
                }).map(element => ({ tag: element.tagName, text: element.textContent.trim().slice(0, 70) })));
            expect(defects, id).toEqual([]);
        }
        const brokenNames = await page.locator('.toolkit-item strong').evaluateAll(names => names.flatMap(element => {
            const text = element.firstChild;
            return Array.from(text.textContent.matchAll(/\S+/g)).filter(match => {
                const range = document.createRange();
                range.setStart(text, match.index);
                range.setEnd(text, match.index + match[0].length);
                return range.getClientRects().length > 1;
            }).map(match => match[0]);
        }));
        expect(brokenNames, 'Toolkit names should wrap between words, not inside them').toEqual([]);
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
        await page.screenshot({ path: testInfo.outputPath(`professional-full-${width}.png`), fullPage: true, animations: 'disabled', scale: 'css' });
    });
}