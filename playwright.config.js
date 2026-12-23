const { defineConfig } = require('@playwright/test');
const PORT = Number(process.env.PORT || 4173);
module.exports = defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.js',
  fullyParallel: true,
  workers: 4,
  retries: 0,
  timeout: 30000,
  reporter: 'line',
  use: { baseURL: `http://127.0.0.1:${PORT}`, timezoneId: 'America/New_York' },
  webServer: {
    command: `python3 -m http.server ${PORT} --bind 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/index.html`,
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'ignore',
  },
});
