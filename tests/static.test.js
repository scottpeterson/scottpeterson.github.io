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
const { sportPages } = require('../lib/sport-pages');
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

// The unit of each sport's rating, and true if the page also has the "For" and "Against"
// columns. Men's basketball has the columns of women's basketball.
const RATING_UNITS = {
  bsb: ['Run', true],
  sb: ['Run', true],
  fb: ['Point', true],
  fh: ['Goal', true],
  mih: ['Goal', true],
  wih: ['Goal', true],
  mlax: ['Goal', true],
  wlax: ['Goal', true],
  msoc: ['Goal', false],
  wsoc: ['Goal', false],
  mvb: ['Set', false],
  wvb: ['Set', false],
  mten: ['Point', false],
  wten: ['Point', false],
};
test('Team Ratings: a hidden page for each sport, with the columns of its rating', () => {
  const read = f =>
    fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\s+/g, ' ');
  const columns = html =>
    [...html.matchAll(/<th\b[^>]*>(.*?)<\/th>/g)].map(m =>
      m[1].replace(/<[^>]+>/g, '').trim()
    );
  const womens = columns(read('efficiency_margin.html'));
  assert.equal(womens.length, 18);
  const sports = data('sports')
    .flatMap(g => g.sports)
    .filter(s => s.teamRatings && s.code !== 'wbb')
    .filter(
      ({ code }) =>
        !fs.existsSync(path.join(ROOT, `data/${code}/teamRatings.json`)) ||
        data(`${code}/teamRatings`).length > 0
    );
  // The page of an earlier build stays in the folder, so look at this build.
  assert.deepEqual(
    sports
      .map(s => `${s.code}/team_ratings`)
      .filter(k => !sportKeys.includes(k)),
    []
  );
  for (const { code, name } of [
    { code: '', name: 'Women\u0027s Basketball' },
    ...sports,
  ]) {
    const html = read(path.join(code, 'team_ratings.html'));
    assert.ok(
      html.includes(`<title>${name} Team Ratings - The D3 Stat Lab</title>`),
      name
    );
    assert.ok(
      html.includes('<meta name="robots" content="noindex, nofollow" />'),
      name
    );
    assert.match(
      html,
      /location\.replace\(.\/efficiency_margin\.html.\)/,
      name
    );
    assert.ok(
      html.includes(
        `dataSource: '${code ? `${code}/teamRatings` : 'efficiencyMargin'}'`
      ),
      name
    );
    let want = womens;
    if (code in RATING_UNITS) {
      const [unit, hasBoth] = RATING_UNITS[code];
      want = [
        'Team',
        'Conf',
        'Record',
        `${unit} Rating`,
        `${unit} Rating Rank`,
      ];
      if (hasBoth) {
        want.push(
          ...['For', 'For Rank', 'Against', 'Against Rank'].map(
            end => `${unit}s ${end}`
          )
        );
      }
    }
    assert.deepEqual(columns(html), want, name);
    const legend = html.split('Column Legend')[1];
    assert.doesNotMatch(legend, /[{}]|undefined/, name);
    assert.equal(/For|Against/.test(legend), /For/.test(want.join()), name);
  }
  // No released page has the new name yet.
  assert.deepEqual(
    [
      ...pageKeys.filter(k => !sportKeys.includes(k)).map(k => `${k}.html`),
      'reports/index.html',
      ...reports.map(r => `reports/${r}`),
    ].filter(f => read(f).includes('Team Ratings')),
    []
  );
});

// A folder with the data of some sports
const trialSite = (t, sports, files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'site-data-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  files['data/sports.json'] = [{ season: 'Fall', sports }];
  for (const [file, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), JSON.stringify(value));
  }
  return root;
};

test('Team Ratings: a file from an earlier season, or with no teams, makes no page', t => {
  const row = { Team: 'A', Record: '1-0', 'Goal Rating': 1, 'Goals For': 2 };
  const root = trialSite(
    t,
    [
      { code: 'fb', name: 'Football', teamRatings: true },
      // The list has no ratings for field hockey, but its old file is still there.
      { code: 'fh', name: 'Field Hockey' },
      { code: 'msoc', name: 'Men\u0027s Soccer', teamRatings: true },
    ],
    {
      'data/fb/teamRatings.json': [row],
      'data/fh/teamRatings.json': [row],
      'data/msoc/teamRatings.json': [],
    }
  );
  const { efficiency_margin: page } = config;
  assert.deepEqual(Object.keys(sportPages({ efficiency_margin: page }, root)), [
    'team_ratings',
    'fb/team_ratings',
  ]);
});

test('Team Ratings: the text of five sports', t => {
  const score = (unit, record) => ({
    Team: 'A',
    Conf: 'B',
    Record: record,
    [`${unit} Rating`]: 1.5,
    [`${unit} Rating Rank`]: 1,
    [`${unit}s For`]: 3,
    [`${unit}s For Rank`]: 1,
    [`${unit}s Against`]: 2,
    [`${unit}s Against Rank`]: 1,
  });
  const root = trialSite(
    t,
    [
      { code: 'mbb', name: 'Men\u0027s Basketball', teamRatings: true },
      { code: 'mih', name: 'Men\u0027s Ice Hockey', teamRatings: true },
      { code: 'msoc', name: 'Men\u0027s Soccer', teamRatings: true },
      { code: 'wvb', name: 'Women\u0027s Volleyball', teamRatings: true },
      { code: 'wten', name: 'Women\u0027s Tennis', teamRatings: true },
    ],
    {
      'data/mbb/teamRatings.json': data('efficiencyMargin').slice(0, 1),
      'data/mih/teamRatings.json': [
        score('Goal', '9-0'),
        score('Goal', '5-3-1'),
      ],
      'data/msoc/teamRatings.json': [score('Goal', '5-3-1')],
      'data/wvb/teamRatings.json': [score('Set', '9-0')],
      'data/wten/teamRatings.json': [score('Point', '9-0')],
    }
  );
  const pages = sportPages(
    { efficiency_margin: config.efficiency_margin },
    root
  );
  const textOf = code => {
    const { description, legend } = pages[`${code}/team_ratings`];
    return { description, ...legend };
  };
  assert.equal(
    textOf('mbb').description,
    'The D3 Stat Lab rates each D3 men\u0027s basketball team from its box scores every day. Until a team has 8 rated games, its ratings blend the preseason projection with this season\u0027s box scores.'
  );
  assert.deepEqual(textOf('mih'), {
    description:
      'The D3 Stat Lab rates each D3 men\u0027s ice hockey team from its scores, adjusted for opponents and home advantage. Last season\u0027s rating counts less after each new result.',
    Record:
      'Record is the team\u0027s wins, losses, and ties against Division III opponents.',
    'Goal Rating':
      'Goal Rating is about how many goals per game the team is better than an average D3 team at a neutral site.',
    'Goals For':
      'Goals For is about how many goals the team scores per game against an average D3 team at a neutral site.',
    'Goals Against':
      'Goals Against is about how many goals the team allows per game against an average D3 team at a neutral site. The lowest possible value is 0. A lower value is better, so Goals Against Rank #1 is the lowest. Goal Rating has its own formula, so it can differ from Goals For minus Goals Against.',
  });
  assert.deepEqual(textOf('msoc'), {
    description:
      'The D3 Stat Lab rates each D3 men\u0027s soccer team from its scores, adjusted for opponents and home advantage. Last season\u0027s rating counts less after each new result.',
    Record:
      'Record is the team\u0027s wins, losses, and ties against Division III opponents.',
    'Goal Rating':
      'Goal Rating is about how many goals per match the team is better than an average D3 team at a neutral site.',
  });
  assert.deepEqual(textOf('wvb'), {
    description:
      'The D3 Stat Lab rates each D3 women\u0027s volleyball team from its scores, adjusted for opponents and home advantage. Last season\u0027s rating counts less after each new result.',
    Record:
      'Record is the team\u0027s wins and losses against Division III opponents.',
    'Set Rating':
      'Set Rating is about how many sets per match the team is better than an average D3 team at a neutral site. A team wins at most 3 sets in a match, but the rating has no limit, so a team can be above 3.',
  });
  assert.deepEqual(textOf('wten'), {
    description:
      'The D3 Stat Lab rates each D3 women\u0027s tennis team from its scores, adjusted for opponents and home advantage. Last season\u0027s rating counts less after each new result.',
    Record:
      'Record is the team\u0027s wins and losses against Division III opponents.',
    'Point Rating':
      'Point Rating is about how many points per match the team is better than an average D3 team at a neutral site. A team wins at most 7 points in a match, but the rating has no limit, so a team can be above 7.',
  });
});
