const fs = require('node:fs');
const path = require('node:path');
const { dropPagesWithNoSource, sportPages } = require('../lib/sport-pages');
const { withLastSeasons } = require('../lib/sports');
const ROOT = path.join(__dirname, '..');
const config = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'config/pages.json'), 'utf8')
);
// The pages in the folders of the other sports, for example 'mbb/season_simulations'
const sportKeys = Object.keys(sportPages(config, ROOT));
Object.assign(config, sportPages(config, ROOT));
dropPagesWithNoSource(config, ROOT);
const pageKeys = Object.keys(config).filter(k => !k.startsWith('_'));
const tablePages = pageKeys.filter(k => config[k].dataSource);
const reports = fs
  .readdirSync(path.join(ROOT, 'reports'))
  .filter(f => f.endsWith('.html'))
  .sort();
const data = name =>
  JSON.parse(fs.readFileSync(path.join(ROOT, 'data', `${name}.json`), 'utf8'));
// Each sport of the dropdowns, also the last season of a sport, such as mten-last
const allSports = () => data('sports').flatMap(g => withLastSeasons(g.sports));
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
module.exports = {
  ROOT,
  config,
  pageKeys,
  sportKeys,
  tablePages,
  reports,
  data,
  allSports,
  isolate,
};
