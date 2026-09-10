const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
    testDir: './tests',
    testMatch: '**/*.spec.js',
    fullyParallel: false,
    workers: 1,
    timeout: 45000,
    expect: { timeout: 10000 },
    use: {
        baseURL: 'http://127.0.0.1:4173',
        viewport: { width: 1440, height: 900 },
        ignoreHTTPSErrors: true,
        screenshot: 'only-on-failure',
        trace: 'retain-on-failure',
        launchOptions: { args: ['--enable-unsafe-swiftshader'] }
    },
    webServer: {
        command: 'node node_modules/http-server/bin/http-server . -p 4173 -c-1 --silent',
        url: 'http://127.0.0.1:4173/index.html',
        reuseExistingServer: false
    }
});