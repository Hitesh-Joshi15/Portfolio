const { test, expect } = require('@playwright/test');

const NETLIFY = 'https://hitesh-joshi.netlify.app';

async function fillMessage(page) {
    await page.locator('#name').fill('Preview Test');
    await page.locator('#email').fill('preview@example.test');
    await page.locator('#subject').fill('Form verification');
    await page.locator('#message').fill('A local automated test, never delivered.');
    // The form rejects messages sent within 3 seconds of typing (bot trap).
    await page.clock.fastForward(3500);
}

// Serves the local files as the live Netlify origin, the only host where the form posts with fetch.
async function serveAsNetlify(page, baseURL) {
    await page.route(`${NETLIFY}/**`, async route => {
        const { pathname, search } = new URL(route.request().url());
        await route.fulfill({ response: await route.fetch({ url: new URL(pathname + search, baseURL).href }) });
    });
}

test.beforeEach(async ({ page }) => {
    await page.route(/google-analytics\.com|googletagmanager\.com/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await page.addInitScript(() => localStorage.setItem('theme', 'light'));
    await page.clock.install();
});

test('contact confirms only an accepted URL-encoded submission', async ({ page, baseURL }) => {
    const submissions = [];
    await serveAsNetlify(page, baseURL);
    await page.route('**/contact-success.html', route => {
        submissions.push({ method: route.request().method(), body: route.request().postData() });
        return route.fulfill({ status: 200, body: 'Accepted' });
    });
    await page.goto(`${NETLIFY}/index.html`, { waitUntil: 'load' });
    await fillMessage(page);
    await page.getByRole('button', { name: 'Send Message', exact: true }).click();
    await expect(page.locator('#contactStatus')).toContainText('Message received');
    expect(submissions).toHaveLength(1);
    expect(submissions[0].method).toBe('POST');
    expect(new URLSearchParams(submissions[0].body).get('form-name')).toBe('contact');
    expect(new URLSearchParams(submissions[0].body).get('message')).toBe('A local automated test, never delivered.');
    await expect(page.locator('#message')).toHaveValue('');
});

test('contact retains drafts on HTTP and network errors and permits retry', async ({ page, baseURL }) => {
    let attempts = 0;
    await serveAsNetlify(page, baseURL);
    await page.route('**/contact-success.html', route => {
        attempts++;
        if (attempts === 1) return route.fulfill({ status: 503 });
        if (attempts === 2) return route.abort('failed');
        return route.fulfill({ status: 200 });
    });
    await page.goto(`${NETLIFY}/index.html`, { waitUntil: 'load' });
    await fillMessage(page);
    for (let attempt = 0; attempt < 2; attempt++) {
        await page.locator('#contactSubmit').click();
        await expect(page.locator('#contactStatus')).toContainText('could not be sent');
        await expect(page.locator('#message')).toHaveValue('A local automated test, never delivered.');
        await expect(page.locator('#contactSubmit')).toBeEnabled();
    }
    await page.locator('#contactSubmit').click();
    await expect(page.locator('#contactStatus')).toContainText('Message received');
});

test('contact validates inputs and blocks duplicate pending submissions', async ({ page, baseURL }) => {
    let release;
    let requests = 0;
    const pending = new Promise(resolve => { release = resolve; });
    await serveAsNetlify(page, baseURL);
    await page.route('**/contact-success.html', async route => {
        requests++;
        await pending;
        await route.fulfill({ status: 200 });
    });
    await page.goto(`${NETLIFY}/index.html`, { waitUntil: 'load' });
    await page.locator('#contactSubmit').click();
    expect(requests).toBe(0);
    await fillMessage(page);
    await page.locator('#contactSubmit').click();
    await expect(page.locator('#contactSubmit')).toBeDisabled();
    await page.locator('form[name="contact"]').evaluate(form => form.requestSubmit());
    await expect.poll(() => requests).toBe(1);
    release();
    await expect(page.locator('#contactStatus')).toContainText('Message received');
});

test('a local static preview cannot report a message as delivered', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await fillMessage(page);
    await page.locator('#contactSubmit').click();
    await expect(page.locator('#contactStatus')).toContainText('nothing was sent');
    await expect(page.locator('#message')).toHaveValue('A local automated test, never delivered.');
});

test('a mirror submits natively to Netlify without cross-origin AJAX', async ({ page, baseURL }) => {
    const submissions = [];
    await page.route('https://portfolio-mirror.example.test/Portfolio/**', async route => {
        const original = new URL(route.request().url());
        const path = original.pathname.replace(/^\/Portfolio/, '');
        const response = await route.fetch({ url: new URL(path + original.search, baseURL).href });
        await route.fulfill({ response });
    });
    await page.route('https://hitesh-joshi.netlify.app/contact-success.html', route => {
        const request = route.request();
        submissions.push({ method: request.method(), body: request.postData(), navigation: request.isNavigationRequest() });
        return route.fulfill({ contentType: 'text/html', body: '<html><head><title>Mock receipt</title></head><body>Accepted by test</body></html>' });
    });
    await page.goto('https://portfolio-mirror.example.test/Portfolio/index.html', { waitUntil: 'load' });
    await fillMessage(page);
    await page.locator('#contactSubmit').click();
    await expect(page).toHaveURL('https://hitesh-joshi.netlify.app/contact-success.html');
    expect(submissions).toHaveLength(1);
    expect(submissions[0].navigation).toBe(true);
    expect(submissions[0].method).toBe('POST');
    expect(new URLSearchParams(submissions[0].body).get('form-name')).toBe('contact');
});

test('the honeypot prevents a submission without claiming success', async ({ page }) => {
    let requests = 0;
    await page.route('**/contact-success.html', route => { requests++; return route.fulfill({ status: 200 }); });
    await page.goto('/index.html', { waitUntil: 'load' });
    await fillMessage(page);
    await page.locator('[name="company-website"]').evaluate(input => { input.value = 'unexpected'; });
    await page.locator('#contactSubmit').click();
    await expect(page.locator('#contactStatus')).toContainText('could not be submitted');
    expect(requests).toBe(0);
    await expect(page.locator('#message')).not.toHaveValue('');
});