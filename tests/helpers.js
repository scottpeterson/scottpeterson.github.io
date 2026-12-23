const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const config = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'config/pages.json'), 'utf8')
);
const pageKeys = Object.keys(config).filter(k => !k.startsWith('_'));
const tablePages = pageKeys.filter(k => config[k].dataSource);
const reports = fs
  .readdirSync(path.join(ROOT, 'reports'))
  .filter(f => f.endsWith('.html'))
  .sort();
const data = name =>
  JSON.parse(fs.readFileSync(path.join(ROOT, 'data', `${name}.json`), 'utf8'));
// No test may reach another server: analytics, forms, or payments.
async function isolate(page) {
  const problems = [];
  await page.route(
    u => u.hostname !== '127.0.0.1',
    r => r.fulfill({ status: 200, contentType: 'text/css', body: '' })
  );
  page.on('pageerror', e => problems.push(`page error: ${e.message}`));
  page.on('console', m => {
    if (m.type() === 'error') {
      problems.push(`console: ${m.text()}`);
    }
  });
  page.on('response', r => {
    if (r.status() >= 400) {
      problems.push(`${r.status()} ${r.url()}`);
    }
  });
  return problems;
}
module.exports = { ROOT, config, pageKeys, tablePages, reports, data, isolate };
