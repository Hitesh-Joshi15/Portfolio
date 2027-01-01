const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

// tests/leaderboard/offline-test.html runs the real highscore-manager.js against the generated
// 50-player test data through a fake Firestore; this spec only reads its verdict.
test('leaderboard ranks, names and displays the 50-player test data correctly', async ({ page }) => {
    test.skip(!fs.existsSync(path.join(__dirname, 'leaderboard', 'records.json')), 'Run node tests/leaderboard/generate-test-data.mjs first');
    await page.goto('/tests/leaderboard/offline-test.html');
    await page.waitForFunction(() => window.__lbResult, null, { timeout: 30000 });
    const result = await page.evaluate(() => window.__lbResult);
    expect(result.failures).toEqual([]);
    expect(result.checks).toBeGreaterThan(300);
});
