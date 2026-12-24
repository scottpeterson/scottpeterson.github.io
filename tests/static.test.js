const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const {
  ROOT,
  config,
  pageKeys,
  sportKeys,
  tablePages,
  reports,
  data,
} = require('./helpers');
const KEY = 'D3StatLab2025';
const decode = f => {
  const b = Buffer.from(
    JSON.parse(fs.readFileSync(f, 'utf8'))._encoded,
    'base64'
  );
  return JSON.parse(
    Buffer.from(b.map((x, i) => x ^ KEY.charCodeAt(i % KEY.length))).toString()
  );
};
// Prettier wraps a long date or a long script value onto more lines than a short
// one and then adds a comma at the end, so ignore whitespace and that comma.
const plain = s =>
  s
    .replace(
      /Updated\s+\w+\s+\d+,\s+\d{4},\s+\d+:\d\d\s+[AP]M\s+ET/g,
      'Updated'
    )
    .replace(/\s+/g, '')
    .replace(/,(?=[}\]])/g, '');

test('committed pages match a fresh build', t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'site-build-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  for (const f of [
    'build.js',
    'wrap-reports.js',
    'package.json',
    '.prettierrc',
    'config',
    'templates',
    'data',
    'reports',
    'lib',
    'js',
    'css',
    'styles.css',
    '.prettierignore',
  ]) {
    fs.cpSync(path.join(ROOT, f), path.join(tmp, f), {
      recursive: true,
      preserveTimestamps: true,
    });
  }
  fs.symlinkSync(
    path.join(ROOT, 'node_modules'),
    path.join(tmp, 'node_modules')
  );
  for (const args of [['wrap-reports.js'], ['build.js', 'build']]) {
    execFileSync(process.execPath, args, { cwd: tmp, stdio: 'pipe' });
  }
  const stale = [];
  for (const f of [
    ...pageKeys.map(k => `${k}.html`),
    ...reports.map(r => `reports/${r}`),
  ]) {
    if (
      plain(fs.readFileSync(path.join(ROOT, f), 'utf8')) !==
      plain(fs.readFileSync(path.join(tmp, f), 'utf8'))
    ) {
      stale.push(f);
    }
  }
  const encoded = root =>
    fs
      .readdirSync(path.join(root, 'data-encoded'), { recursive: true })
      .filter(f => f.endsWith('.json'))
      .sort();
  for (const f of encoded(tmp)) {
    if (
      JSON.stringify(decode(path.join(ROOT, 'data-encoded', f))) !==
      JSON.stringify(decode(path.join(tmp, 'data-encoded', f)))
    ) {
      stale.push(`data-encoded/${f}`);
    }
  }
  assert.deepEqual(stale, []);
});

for (const key of tablePages) {
  test(`${key}: every column reads a field that the data has`, () => {
    const p = config[key],
      rows = data(p.dataSource),
      bad = [];
    assert.ok(rows.length > 0);
    for (const c of p.columns) {
      const name = typeof c === 'string' ? c : c.name;
      const field = p.columnMappings[name];
      if (!field) {
        bad.push(`no mapping: ${name}`);
      } else {
        const n = rows.filter(r => !(field in r)).length;
        if (n) {
          bad.push(`${name} -> ${field}: absent in ${n} rows`);
        }
      }
    }
    assert.deepEqual(bad, []);
  });
}

// These pages are not about one sport.
const NO_SPORT = [
  'index',
  'distances',
  'contact',
  'reference',
  'success',
  'cancel',
  'odac',
  'preview',
];
test('a page about one sport names it first in its title and heading', () => {
  const bad = [];
  const names = data('sports').flatMap(g => g.sports.map(s => s.name));
  for (const key of [...pageKeys, 'reports/index']) {
    const html = fs
      .readFileSync(path.join(ROOT, `${key}.html`), 'utf8')
      .replace(/\s+/g, ' ');
    const text = tag =>
      (html.match(new RegExp(`<${tag}\\b[^>]*>(.*?)</${tag}>`)) || ['', ''])[1]
        .replace(/<[^>]+>/g, '')
        .trim();
    const [title, heading] = [text('title'), text('h1')];
    const sport = /^(Women's|Men's) [A-Z]\w+ (?!-)\S/;
    const named = [title, heading]
      .map(x => x.replace(/&#39;|&#x27;/g, '\u0027'))
      .map(
        x =>
          sport.test(x) ||
          names.some(
            n => x.startsWith(`${n} `) && /^\w/.test(x.slice(n.length + 1))
          )
      );
    if (
      !title.endsWith(' - The D3 Stat Lab') ||
      named.some(n => n === NO_SPORT.includes(key))
    ) {
      bad.push(`${key}: ${title} | ${heading}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('the Reports menu names the sport once, above the reports', () => {
  for (const f of ['npi.html', 'reports/index.html', `reports/${reports[0]}`]) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const menu = html
      .split('<li class="dropdown-divider"></li>')[1]
      .split('</ul>')[0];
    const items = [...menu.matchAll(/<li\b[^>]*>(.*?)<\/li>/gs)].map(m =>
      m[1].replace(/<[^>]+>/g, '').trim()
    );
    assert.equal(items[0], 'Women\u0027s Basketball', f);
    // The heading is in the menu, and index.html is not.
    assert.equal(items.length, reports.length, f);
    assert.deepEqual(
      items.slice(1).filter(i => /^(D3 )?Women's Basketball/.test(i)),
      [],
      f
    );
  }
});

test('internal links and files resolve', () => {
  const bad = new Set();
  for (const f of [
    ...pageKeys.map(k => `${k}.html`),
    ...reports.map(r => `reports/${r}`),
  ]) {
    const html = fs
      .readFileSync(path.join(ROOT, f), 'utf8')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, m =>
        m.slice(0, m.indexOf('>') + 1)
      );
    for (const [, url] of html.matchAll(/\s(?:href|src)="([^"#?]+)[^"]*"/g)) {
      if (/^([a-z]+:|\/\/)/i.test(url)) {
        continue;
      }
      let p = url.startsWith('/')
        ? path.join(ROOT, url)
        : path.join(ROOT, path.dirname(f), url);
      if (p.endsWith('/')) {
        p += 'index.html';
      }
      if (!fs.existsSync(p)) {
        bad.add(`${f} -> ${url}`);
      }
    }
  }
  // Scott decided on 2026-12-23 to leave this link broken.
  bad.delete('premium.html -> data/FDU_Florham_OffseasonOutlook_2026.pdf');
  assert.deepEqual([...bad], []);
});

test('data files that other sites read keep their fields', () => {
  const want = {
    gameLeverages: ['generated', 'defense', 'games'],
    newcomers: ['players'],
    regulars: ['players'],
  };
  for (const [f, keys] of Object.entries(want)) {
    for (const k of keys) {
      assert.ok(k in data(f), `${f}.${k}`);
    }
  }
  for (const k of [
    'date',
    'home',
    'away',
    'neutral',
    'home_rank',
    'away_rank',
    'pregame_margin',
    'pregame_wp',
    'home_lev',
    'away_lev',
  ]) {
    assert.ok(
      data('gameLeverages').games.every(g => k in g),
      k
    );
  }
  for (const k of ['Team', 'Conf', 'Tourn%']) {
    assert.ok(
      data('seasonSimulations').every(r => k in r),
      k
    );
  }
});

test('the preview page is hidden: no page or menu names it, and search engines skip it', () => {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const others = [
    ...pageKeys.filter(k => k !== 'preview').map(k => `${k}.html`),
    'reports/index.html',
    ...reports.map(r => `reports/${r}`),
  ];
  const noIndex = /<meta name="robots" content="[^"]*noindex/;
  // A report can have a name such as season_preview.html, or class="preview".
  const link =
    /href(=|: ?)["'](https:\/\/thed3statlab\.com)?(\.\.)?\/?preview(\.html)?["'#?]/;
  assert.deepEqual(
    others.filter(f => link.test(read(f))),
    []
  );
  assert.deepEqual(
    others.filter(
      f => !config[f.replace('.html', '')]?.noIndex && noIndex.test(read(f))
    ),
    []
  );
  assert.doesNotMatch(read('robots.txt'), /\/preview/i);
  assert.match(read('preview.html'), noIndex);
});

test('each sport with simulations has a hidden page with its own name and data', () => {
  const sports = data('sports')
    .flatMap(g => g.sports)
    .filter(s => s.code !== 'wbb');
  for (const { code, name } of sports) {
    assert.ok(
      fs.existsSync(path.join(ROOT, `data/${code}/seasonSimulations.json`)),
      code
    );
    const html = fs
      .readFileSync(path.join(ROOT, code, 'season_simulations.html'), 'utf8')
      .replace(/\s+/g, ' ');
    assert.ok(
      html.includes(
        `<title>${name} Season Simulations - The D3 Stat Lab</title>`
      ),
      code
    );
    assert.ok(html.includes(`each D3 ${name.toLowerCase()} team makes`), code);
    assert.ok(
      html.includes('<meta name="robots" content="noindex, nofollow" />'),
      code
    );
    assert.ok(
      html.includes(
        `dataSource: '${code}/seasonSimulations', sportCode: '${code}',`
      ),
      code
    );
    const file = `${code}/seasonSimulations.json`;
    const read = dir =>
      JSON.parse(fs.readFileSync(path.join(ROOT, dir, file), 'utf8'));
    assert.deepEqual(
      decode(path.join(ROOT, 'data-encoded', file))[0],
      read('data')[0],
      code
    );
    // The premium report is about women's basketball.
    assert.ok(!html.includes('premium-cta-banner'), code);
  }
  const open = [
    ...pageKeys.filter(k => !sportKeys.includes(k)).map(k => `${k}.html`),
    'reports/index.html',
    ...reports.map(r => `reports/${r}`),
    'robots.txt',
  ];
  assert.deepEqual(
    open.filter(f =>
      sportKeys.some(k =>
        fs.readFileSync(path.join(ROOT, f), 'utf8').includes(k)
      )
    ),
    []
  );
});
