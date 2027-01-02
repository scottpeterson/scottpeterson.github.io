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
  allSports,
} = require('./helpers');
const { dropPagesWithNoSource, sportPages } = require('../lib/sport-pages');
const { baseCode } = require('../lib/sports');
const {
  TABLES,
  seasonYear,
  seasonNote,
  seasonDescription,
  reportNote,
} = require('../lib/season-year');
const hometown = require('../js/hometown-production.js');
const membership = require('../js/membership.js');
const coaching = require('../js/coaching-changes.js');
const HOMETOWN = 'hometown_production';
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

// A temporary folder with the files that the build reads
const copyOfSite = t => {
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
    'reportData',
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
  return tmp;
};

test('committed pages match a fresh build', t => {
  const tmp = copyOfSite(t);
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
  if (
    fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8') !==
    fs.readFileSync(path.join(tmp, 'sitemap.xml'), 'utf8')
  ) {
    stale.push('sitemap.xml');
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

test('the menu has Transfers just before Distances', () => {
  const items =
    /<li>\s*<a href="\/?transfers\.html">Transfers<\/a>\s*<\/li>\s*<li>\s*<a href="\/?distances\.html"/g;
  const bad = [
    ...pageKeys.filter(k => !config[k].redirectTo),
    ...reports.map(r => `reports/${r.slice(0, -5)}`),
  ]
    .map(key => [
      key,
      fs.readFileSync(path.join(ROOT, `${key}.html`), 'utf8').match(items),
    ])
    .filter(([, found]) => found?.length !== 1)
    .map(([key]) => key);
  assert.deepEqual(bad, []);
});

// These pages are not about one sport.
const NO_SPORT = [
  'index',
  'distances',
  'contact',
  'reference',
  'privacy',
  'success',
  'cancel',
  'odac',
  'reports/index',
  'membership',
  'coaching_changes',
  'premium',
  'app',
];
test('a page about one sport names it first in its title and heading', () => {
  const bad = [];
  const names = data('sports').flatMap(g => g.sports.map(s => s.name));
  for (const key of [
    ...pageKeys.filter(k => !config[k].redirectTo),
    'reports/index',
  ]) {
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
    // The heading is in the menu. index.html is not, and the daily schedule is
    // below All Sports.
    assert.equal(items.length, reports.length - 1, f);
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

test('no page links to the old address of Team Ratings or has its old name', () => {
  const files = [
    ...pageKeys.filter(k => k !== 'efficiency_margin').map(k => `${k}.html`),
    'reports/index.html',
    ...reports.map(r => `reports/${r}`),
  ];
  assert.deepEqual(
    files.filter(f =>
      /efficiency_margin\.html|Efficiency Margin (page|<)|>Efficiency Margin/.test(
        fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\s+/g, ' ')
      )
    ),
    []
  );
});

test('the sitemap has each page of the menu and of each sport, and no other page', () => {
  const xml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const found = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(m =>
    m[1].replace('https://thed3statlab.com/', '')
  );
  const menu = [
    '',
    'npi.html',
    'season_simulations.html',
    'current_season_rankings.html',
    'conference_rankings.html',
    'composite_rankings.html',
    'team_ratings.html',
    'strength_of_schedule.html',
    'transfers.html',
    'distances.html',
    'bracket_builder.html',
    'reports/',
    'preseason_rankings.html',
    'returners.html',
    'publishing_tracker.html',
    'premium.html',
    'contact.html',
    'reference.html',
    ...(config._featureFlags.appPage ? ['app.html'] : []),
    ...(HOMETOWN in config ? [`${HOMETOWN}.html`] : []),
    ...('membership' in config ? ['membership.html'] : []),
    ...('coaching_changes' in config ? ['coaching_changes.html'] : []),
  ];
  assert.deepEqual(
    [...found].sort(),
    [...menu, ...sportKeys.map(k => `${k}.html`)].sort()
  );
  assert.match(
    fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8'),
    /^Sitemap: https:\/\/thed3statlab\.com\/sitemap\.xml$/m
  );
});

test('each page has the icon and preview tags one time', () => {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const exists = address =>
    fs.existsSync(path.join(ROOT, new URL(address, 'https://x.test').pathname));
  const files = [
    ...pageKeys.filter(k => !config[k].redirectTo).map(k => `${k}.html`),
    ...reports.map(r => `reports/${r}`),
    'reports/index.html',
  ];
  assert.ok(pageKeys.length > 0 && reports.length > 0);
  for (const f of files) {
    const page = read(f);
    const counts = [
      'href="/favicon.svg"',
      'href="/apple-touch-icon.png"',
      'property="og:title"',
      'src="/images/mark.svg"',
      'href="/favicon.png"',
    ].map(part => page.split(part).length - 1);
    assert.deepEqual(counts, [1, 1, 1, 1, 0], f);
  }
  const value = (f, name) =>
    read(f).match(new RegExp(`property="${name}"\\s+content="([^"]*)"`))[1];
  assert.equal(value('index.html', 'og:title'), 'The D3 Stat Lab');
  assert.equal(
    value('npi.html', 'og:url'),
    'https://thed3statlab.com/npi.html'
  );
  assert.ok(exists(value('npi.html', 'og:image')));
  const { icons } = JSON.parse(read('site.webmanifest'));
  assert.equal(icons.length, 2);
  assert.ok(icons.every(icon => exists(icon.src)));
});

test('the flag appPage puts The App into the menu, the palette, and the sitemap', t => {
  const read = (root, f) => fs.readFileSync(path.join(root, f), 'utf8');
  const count = (text, part) => text.split(part).length - 1;
  const store = 'href="https://apps.apple.com/app/id6852625419"';
  const notYet = 'class="app-yet"';
  if (!config._featureFlags.appPage) {
    const files = [
      ...pageKeys.filter(k => k !== 'app').map(k => `${k}.html`),
      'reports/index.html',
      ...reports.map(r => `reports/${r}`),
      'sitemap.xml',
    ];
    assert.deepEqual(
      files.filter(f =>
        /(href="\/?|href: '\/?|thed3statlab\.com\/)app\.html/.test(
          read(ROOT, f)
        )
      ),
      []
    );
    for (const k of pageKeys) {
      const html = read(ROOT, `${k}.html`);
      assert.equal(count(html, 'class="home-app"'), 0, k);
      assert.equal(count(html, 'apple-itunes-app'), 0, k);
    }
    for (const f of ['index.html', ...reports]) {
      assert.equal(count(read(ROOT, `reports/${f}`), 'apple-itunes-app'), 0, f);
    }
    const page = read(ROOT, 'app.html');
    // The canonical address, and the same address in the link preview
    assert.equal(count(page, 'app.html'), 2);
    assert.equal(count(page, 'content="noindex, noai, noimageai"'), 2);
    assert.equal(count(read(ROOT, 'npi.html'), 'noindex'), 0);
    if (!Object.values(config.app.stores).includes(true)) {
      assert.equal(count(page, notYet), 1);
      assert.equal(count(page, 'class="app-stores"'), 0);
    }
  }

  const tmp = copyOfSite(t);
  const pages = JSON.parse(read(tmp, 'config/pages.json'));
  pages._featureFlags.appPage = true;
  pages.app.stores = { appStore: true, googlePlay: false };
  fs.writeFileSync(path.join(tmp, 'config/pages.json'), JSON.stringify(pages));
  execFileSync(process.execPath, ['build.js', 'build'], {
    cwd: tmp,
    stdio: 'pipe',
  });
  for (const f of ['npi.html', 'reports/index.html']) {
    assert.match(
      read(tmp, f),
      /<li>\s*<a href="\/?app\.html">The App<\/a>\s*<\/li>\s*<li>\s*<a href="\/?premium\.html"/,
      f
    );
  }
  const palette = [
    ...read(tmp, 'npi.html')
      .match(/__NAV_ITEMS__ = (\[.*?\]);/s)[1]
      .matchAll(/href: '([^']+)'/g),
  ].map(m => m[1]);
  assert.equal(palette[palette.indexOf('premium.html') - 1], 'app.html');
  assert.ok(
    read(tmp, 'sitemap.xml').includes(
      '<loc>https://thed3statlab.com/app.html</loc>'
    )
  );
  const home = read(tmp, 'index.html');
  assert.equal(count(home, 'class="home-app"'), 1);
  assert.ok(
    home.replace(/\s+/g, ' ').includes('III sports, on iPhone and iPad.')
  );
  for (const f of ['index.html', 'npi.html', 'reports/index.html']) {
    assert.equal(count(read(tmp, f), 'apple-itunes-app'), 1, f);
  }
  const page = read(tmp, 'app.html');
  const [hero, main] = page.split('<main');
  assert.equal(count(hero, store), 1);
  assert.equal(count(main, store), 1);
  assert.equal(count(page, 'play.google.com'), 0);
  assert.equal(count(page, notYet), 0);
  assert.equal(count(page, 'noindex'), 0);
});

test('the pages about every sport say which texts are only about women\u0027s basketball', () => {
  const text = f =>
    fs
      .readFileSync(path.join(ROOT, f), 'utf8')
      .replace(/<!--.*?-->/gs, '')
      .split('<main')[1]
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
  const home = text('index.html');
  for (const card of [
    'The women\u0027s basketball reports include',
    'ranks women\u0027s basketball teams before',
    'For each women\u0027s basketball team with a published roster',
    'women\u0027s basketball schedule and roster',
    'Women\u0027s basketball recruiting website',
  ]) {
    assert.ok(home.includes(card), card);
  }
  // The label of Home is for every sport, so its first sentence cannot name only one.
  const label = 'Division III Sports';
  const sentence = 'This site houses Division III Women\u0027s Basketball data';
  const hero = fs
    .readFileSync(path.join(ROOT, 'index.html'), 'utf8')
    .replace(/<!--.*?-->/gs, '')
    .split('<main')[0]
    .replace(/\s+/g, ' ');
  assert.ok(!hero.includes(label) || !hero.includes(sentence), sentence);
});

// Prettier puts a long title on its own line.
const hasTitle = (html, title) =>
  html.replace(/<title>\s+/, '<title>').includes(`<title>${title}`);
// A page of an unknown season has no year in its title.
const withYear = (title, code, table) => {
  const { years } = allSports().find(s => s.code === code);
  return years?.[table] ? `${title} ${years[table]}` : `${title} - `;
};

const pageOf = (code, table) =>
  code === 'wbb'
    ? { dataSource: table }
    : { dataSource: `${code}/${table}`, sportCode: code };
// One sport with its years, its ratings, and the games and chances that are left
const seasonSite = (
  t,
  code,
  years,
  ratings = [],
  left = [1],
  chance = '5%'
) => {
  const folder = code === 'wbb' ? '' : `${code}/`;
  const file = code === 'wbb' ? 'efficiencyMargin' : 'teamRatings';
  return trialSite(t, [{ code, name: code, years }], {
    [`data/${folder}${file}.json`]: ratings,
    [`data/${folder}strengthOfSchedule.json`]: left.map(n => ({
      'Games Left': n,
    })),
    [`data/${folder}seasonSimulations.json`]: [
      { 'Tourn%': '100.0%' },
      { 'Tourn%': chance },
    ],
  });
};
// The years of a note, in the order of the note. A test compares them and not the words.
const yearsIn = note =>
  note && (note.match(/\d{4}(?:-\d{2})?/g) || []).join(' ');
// A note names its own table, and not one of the other two tables.
const NOTE_WORD = {
  teamRatings: 'ratings',
  seasonSimulations: 'simulat',
  strengthOfSchedule: 'opponents',
};
const namesTable = (table, note) =>
  note.includes(NOTE_WORD[table]) &&
  !['simulat', 'opponents'].some(
    word => word !== NOTE_WORD[table] && note.includes(word)
  );
const statedOn = (code, root) =>
  ['teamRatings', 'seasonSimulations', 'strengthOfSchedule'].map(table => {
    const page = pageOf(
      code,
      code === 'wbb' && table === 'teamRatings' ? 'efficiencyMargin' : table
    );
    const note = seasonNote(page, root);
    assert.ok(!note || namesTable(table, note), `${table}: ${note}`);
    return [seasonYear(page, root), yearsIn(note)];
  });
const sameYear = year => ({
  teamRatings: year,
  seasonSimulations: year,
  strengthOfSchedule: year,
});

test('season: before the first result, the ratings have the year of last season', t => {
  const rated = [{ 'Run Rating': 1 }];
  const years = { ...sameYear('2027'), teamRatings: '2026' };
  assert.deepEqual(statedOn('bsb', seasonSite(t, 'bsb', years, rated)), [
    ['2026', '2027 2026'],
    ['2027', '2027 2026'],
    ['2027', '2027 2027 2026 2026'],
  ]);
  const tennis = { ...sameYear('2027-28'), teamRatings: '2026-27' };
  assert.deepEqual(statedOn('mten', seasonSite(t, 'mten', tennis, rated))[0], [
    '2026-27',
    '2027-28 2026-27',
  ]);
  // A new list with last season's simulations: the ratings are the newer table.
  const newer = { ...sameYear('2026'), teamRatings: '2027' };
  assert.deepEqual(statedOn('fb', seasonSite(t, 'fb', newer, rated))[0], [
    '2027',
    undefined,
  ]);
});

test('season: after a result, there is only the year', t => {
  for (const records of [
    ['0-0', '1-0'],
    ['0-1', '0-0'],
    ['0-0-0', '0-0-1'],
    ['12-4', '9-7'],
  ]) {
    const rated = records.map(Record => ({ Record, AdjEM: 1 }));
    for (const code of ['wbb', 'mbb', 'bsb']) {
      assert.deepEqual(
        statedOn(code, seasonSite(t, code, sameYear('2027'), rated)),
        [
          ['2027', undefined],
          ['2027', undefined],
          ['2027', undefined],
        ],
        records.join()
      );
    }
  }
});

test('season: the projection of basketball before the first game is a preseason one', t => {
  const rated = [{ Record: '0-0', AdjEM: 1 }];
  for (const code of ['wbb', 'mbb']) {
    const root = seasonSite(t, code, sameYear('2027-28'), rated);
    assert.deepEqual(statedOn(code, root), [
      ['2027-28 Preseason', '2027-28'],
      ['2027-28', '2027-28'],
      ['2027-28', '2027-28'],
    ]);
  }
});

test('season: results of last season say so until this season has some', t => {
  const old = {
    npi: '2026-27',
    currentSeasonRankings: '2026-27',
    conferenceRankings: '2026-27',
    compositeRankings: '2026-27',
  };
  const read = (code, root) =>
    Object.keys(old).map(table => {
      const page = pageOf(code, table);
      return [seasonYear(page, root), yearsIn(seasonNote(page, root))];
    });
  const four = pair => Object.keys(old).map(() => pair);
  const none = four(['2026-27', '2027-28 2026-27']);
  const site = (code, years, Record) =>
    seasonSite(t, code, years, [{ Record, AdjEM: 1 }]);
  const next = sameYear('2027-28');
  assert.deepEqual(read('wbb', site('wbb', { ...old, ...next }, '0-0')), none);
  const last = { ...old, ...next, teamRatings: '2026-27' };
  assert.deepEqual(read('mten', site('mten', last, '9-1')), none);
  // The season has results, but the table does not have them.
  assert.deepEqual(
    read('wbb', site('wbb', { ...old, ...next }, '1-0')),
    four(['2026-27', '2026-27 2027-28'])
  );
  const now = { ...old, ...sameYear('2026-27') };
  assert.deepEqual(
    read('wbb', site('wbb', now, '9-1')),
    four(['2026-27', undefined])
  );
  assert.deepEqual(
    read('wbb', site('wbb', next, '1-0')),
    four([undefined, undefined])
  );
});

test('season: the final ratings of last season do not say that they change', t => {
  const page = config['bsb/team_ratings'];
  const rated = [{ 'Run Rating': 1 }];
  const last = { ...sameYear('2027'), teamRatings: '2026' };
  // The final ratings have the description without its last sentence.
  const shown = seasonDescription(page, seasonSite(t, 'bsb', last, rated));
  assert.ok(page.description.startsWith(`${shown} `), shown);
  const carry = page.description.slice(shown.length + 1);
  assert.match(carry, /^[^.]+\.$/);
  for (const years of [sameYear('2027'), undefined]) {
    assert.equal(
      seasonDescription(page, seasonSite(t, 'bsb', years, rated)),
      page.description
    );
  }
  for (const code of Object.keys(sportNames)) {
    const file = code === 'wbb' ? 'team_ratings' : `${code}/team_ratings`;
    const text = headerOf(readPage(`${file}.html`));
    assert.ok(
      !(text.includes('These are the final') && text.includes(carry)),
      code
    );
  }
});

test('season: last season of tennis has its own page with its own facts', t => {
  const years = {
    npi: '2025-26',
    teamRatings: '2025-26',
    currentSeasonRankings: '2025-26',
  };
  const row = { Team: 'Hope', 'Point Rating': 1 };
  const site = last =>
    trialSite(
      t,
      [
        {
          code: 'mten',
          name: 'Men\u0027s Tennis',
          npi: true,
          years: { npi: '2026-27' },
          lastSeason: {
            code: 'mten-last',
            npi: true,
            teamRatings: true,
            years: last,
          },
        },
      ],
      {
        'data/mten-last/npi.json': [row],
        'data/mten-last/teamRatings.json': [row],
        'data/mten/npi.json': [row],
      }
    );
  const root = site(years);
  const noteOf = (code, table, from = root) =>
    seasonNote(pageOf(code, table), from);
  assert.equal(yearsIn(noteOf('mten-last', 'npi')), '2025-26 2025-26 2026-27');
  assert.equal(noteOf('mten-last', 'currentSeasonRankings'), undefined);
  assert.equal(noteOf('mten', 'npi'), undefined);
  // The NCAA uses the NPI from 2026-27.
  assert.equal(
    noteOf('mten-last', 'npi', site({ ...years, npi: '2026-27' })),
    undefined
  );
  const { npi, team_ratings } = config;
  const pages = sportPages({ npi, team_ratings }, root);
  const ratings = pages['mten-last/team_ratings'];
  const shown = seasonDescription(ratings, root);
  assert.ok(ratings.description.startsWith(`${shown} `), shown);
  // The dials of tennis, not the ones of an unknown sport
  assert.match(pages['mten-last/npi'].legend.QWB, /above 53\.00 earns/);
});

test('season: before the first result, tennis has its ratings in last season only', t => {
  const site = extra =>
    trialSite(
      t,
      [
        {
          code: 'mten',
          name: 'Men\u0027s Tennis',
          years: {
            seasonSimulations: '2027-28',
            strengthOfSchedule: '2027-28',
            ...extra,
          },
          lastSeason: {
            code: 'mten-last',
            years: { teamRatings: '2026-27', npi: '2026-27' },
          },
        },
      ],
      {
        'data/mten/teamRatings.json': [{ 'Point Rating': 1 }],
        'data/mten/strengthOfSchedule.json': [{ 'Games Left': 1 }],
        'data/mten/seasonSimulations.json': [{ 'Tourn%': '5%' }],
      }
    );
  const notes = root =>
    ['strengthOfSchedule', 'seasonSimulations'].map(table =>
      yearsIn(seasonNote(pageOf('mten', table), root))
    );
  assert.deepEqual(notes(site({})), [
    '2027-28 2027-28 2026-27 2026-27',
    '2027-28 2026-27',
  ]);
  // After the first result, the season has ratings of its own.
  assert.deepEqual(notes(site({ npi: '2027-28', teamRatings: '2027-28' })), [
    undefined,
    undefined,
  ]);
});

test('season: finished simulations say that no game is left', t => {
  const rated = [{ Record: '9-1', 'Point Rating': 1 }];
  const site = (left, chance) =>
    seasonSite(t, 'fb', sameYear('2026'), rated, left, chance);
  assert.deepEqual(statedOn('fb', site([0, 0], '0.0%')), [
    ['2026', undefined],
    ['2026', '2026'],
    ['2026', undefined],
  ]);
  assert.equal(statedOn('fb', site([0, 1], '0.0%'))[1][1], undefined);
  // A conference tournament that has no games on the schedule yet
  assert.equal(statedOn('fb', site([0, 0], '40.0%'))[1][1], undefined);
});

test('season: a table that is not updated does not say that the season has no results', t => {
  const old = { teamRatings: '2026', currentSeasonRankings: '2026' };
  const years = { ...sameYear('2027'), ...old, npi: '2027' };
  const root = seasonSite(t, 'mvb', years, [{ 'Set Rating': 1 }]);
  assert.deepEqual(statedOn('mvb', root), [
    ['2026', '2026 2027'],
    ['2027', undefined],
    ['2027', undefined],
  ]);
  assert.equal(
    yearsIn(seasonNote(pageOf('mvb', 'currentSeasonRankings'), root)),
    '2026 2027'
  );
});

test('season: a table with no year in the list has none', t => {
  for (const years of [undefined, {}]) {
    assert.deepEqual(statedOn('fb', seasonSite(t, 'fb', years)), [
      [undefined, undefined],
      [undefined, undefined],
      [undefined, undefined],
    ]);
  }
  const root = seasonSite(t, 'wbb', sameYear('2026-27'));
  assert.equal(seasonYear({ dataSource: 'returners' }, root), undefined);
  assert.equal(seasonYear({ dataSource: null }, root), undefined);
});

test('season: each table page has the year of its numbers in its title and heading', () => {
  const pages = tablePages.filter(
    k => config[k].dataSource.split('/').pop() in TABLES
  );
  assert.ok(pages.length > 7);
  for (const key of pages) {
    const page = config[key];
    const year = seasonYear(page, ROOT);
    // A table of an unknown season has no year. The export exits 3 and prints its name.
    // It must not stop the publish of the other sports.
    if (year) {
      assert.match(year, /^20\d\d(-\d\d)?( Preseason)?$/, key);
    }
    const named = name => [name, year].filter(Boolean).join(' ');
    const html = readPage(`${key}.html`)
      .replace(/\s+/g, ' ')
      .replaceAll(/&#39;|&#x27;/g, '\u0027');
    assert.equal(
      html.match(/<title> ?(.*?) ?<\/title>/)[1],
      `${named(`${page.sport} ${page.title}`)} - The D3 Stat Lab`
    );
    const h1 = html.match(/<h1>(.*?)<\/h1>/)[1];
    assert.equal(
      h1
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
      named(`${page.sport} ${page.heading}`)
    );
    const note = seasonNote(page, ROOT);
    assert.ok(!note || headerOf(html).includes(note), key);
    assert.equal(
      /no Division III results yet|left to simulate|is not available yet|did not use the NPI/.test(
        headerOf(html)
      ),
      Boolean(note),
      key
    );
  }
});

test('each sport with simulations has a page with its own name and data', () => {
  // The last season of a sport has no simulations.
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
      hasTitle(
        html,
        withYear(`${name} Season Simulations`, code, 'seasonSimulations')
      ),
      code
    );
    assert.ok(html.includes(`each D3 ${name.toLowerCase()} team makes`), code);
    assertOpen(html, `${code}/season_simulations`, name);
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
  }
});

// ESLint wants single quotes, and Prettier changes an escaped apostrophe back to double quotes
const APOSTROPHE = '\u0027';

// The banner of the Single Team Report, or undefined
const banner = f =>
  fs
    .readFileSync(path.join(ROOT, f), 'utf8')
    .match(/<aside class="premium-cta-banner"[\s\S]*?<\/aside>/)?.[0]
    .replace(/\s+/g, ' ');
test('the report banner names the sport of the page, and only the four sports on sale have one', () => {
  const sold = {
    mbb: `men${APOSTROPHE}s basketball`,
    mih: `men${APOSTROPHE}s ice hockey`,
    wih: `women${APOSTROPHE}s ice hockey`,
  };
  const codes = allSports()
    .map(s => s.code)
    .filter(code => code !== 'wbb');
  assert.ok(codes.length > 3);
  for (const code of codes) {
    const found = banner(`${code}/npi.html`);
    if (code in sold) {
      assert.ok(
        found?.includes(`report on your ${sold[code]} team gives`),
        code
      );
      assert.ok(found.includes('href="/premium.html"'), code);
    } else {
      assert.equal(found, undefined, code);
    }
  }
  for (const [page, team] of [
    ['npi.html', `women${APOSTROPHE}s basketball`],
    ['contact.html', 'basketball or ice hockey'],
  ]) {
    assert.ok(banner(page).includes(`report on your ${team} team gives`), page);
    assert.ok(banner(page).includes('href="premium.html"'), page);
  }
});

test('the Premium page has one sample report for each sport on sale', () => {
  const html = fs.readFileSync(path.join(ROOT, 'premium.html'), 'utf8');
  const buttons = [
    ...html.matchAll(/<a\s([^>]*class="sample-button"[^>]*)>([^<]*)<\/a\s*>/g),
  ].map(([, attributes, text]) => [
    text.replace(/\s+/g, ' ').trim(),
    attributes.match(/href="([^"]*)"/)[1],
  ]);
  const team = html.indexOf('id="product-single-team-report"');
  assert.ok(team > 0 && team < html.indexOf('class="sample-buttons"'));
  assert.deepEqual(buttons.slice(0, 4), [
    [
      `Women${APOSTROPHE}s Basketball: Clark`,
      'data/Clark_wbb_2026-12-28_sample.pdf',
    ],
    [
      `Men${APOSTROPHE}s Basketball: Hope`,
      'data/Hope_mbb_2026-12-28_sample.pdf',
    ],
    [
      `Men${APOSTROPHE}s Ice Hockey: Adrian`,
      'data/Adrian_mih_2026-12-28_sample.pdf',
    ],
    [
      `Women${APOSTROPHE}s Ice Hockey: Plattsburgh St.`,
      'data/Plattsburgh_St_wih_2026-12-28_sample.pdf',
    ],
  ]);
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
test('Team Ratings: a page for each sport, with the columns of its rating', () => {
  const read = f =>
    fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\s+/g, ' ');
  const columns = html =>
    [...html.matchAll(/<th\b[^>]*>(.*?)<\/th>/g)].map(m =>
      m[1].replace(/<[^>]+>/g, '').trim()
    );
  const womens = columns(read('team_ratings.html'));
  assert.equal(womens.length, 18);
  const sports = allSports()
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
  for (const { code, name, sport } of [
    { code: '', name: 'Women\u0027s Basketball' },
    ...sports,
  ]) {
    const base = sport || code;
    const html = read(path.join(code, 'team_ratings.html'));
    assert.ok(
      hasTitle(
        html,
        withYear(`${name} Team Ratings`, code || 'wbb', 'teamRatings')
      ),
      name
    );
    assertOpen(html, path.join(code, 'team_ratings'), name);
    assert.ok(
      html.includes(
        `dataSource: '${code ? `${code}/teamRatings` : 'efficiencyMargin'}'`
      ),
      name
    );
    let want = womens;
    if (base in RATING_UNITS) {
      const [unit, hasBoth] = RATING_UNITS[base];
      want = [
        'Team',
        'Conf',
        // The ratings of last season have no record.
        ...('Record' in data(`${code}/teamRatings`)[0] ? ['Record'] : []),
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
  const { team_ratings: page } = config;
  assert.deepEqual(Object.keys(sportPages({ team_ratings: page }, root)), [
    'fb/team_ratings',
  ]);
});

test('Team Ratings: the text of four sports', t => {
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
      { code: 'mih', name: 'Men\u0027s Ice Hockey', teamRatings: true },
      { code: 'msoc', name: 'Men\u0027s Soccer', teamRatings: true },
      { code: 'wvb', name: 'Women\u0027s Volleyball', teamRatings: true },
      { code: 'wten', name: 'Women\u0027s Tennis', teamRatings: true },
    ],
    {
      'data/mih/teamRatings.json': [
        score('Goal', '9-0'),
        score('Goal', '5-3-1'),
      ],
      'data/msoc/teamRatings.json': [score('Goal', '5-3-1')],
      'data/wvb/teamRatings.json': [score('Set', '9-0')],
      'data/wten/teamRatings.json': [score('Point', '9-0')],
    }
  );
  const pages = sportPages({ team_ratings: config.team_ratings }, root);
  const textOf = code => {
    const { description, legend } = pages[`${code}/team_ratings`];
    return { description, ...legend };
  };
  // The build fills in the unit, the kind of contest, the parts of a record, and the limit.
  const filled = {
    mih: [
      ['Goal Rating', 'Goals For', 'Goals Against'],
      'goals per game',
      'wins, losses, and ties',
    ],
    msoc: [['Goal Rating'], 'goals per match', 'wins, losses, and ties'],
    wvb: [
      ['Set Rating'],
      'sets per match',
      'wins and losses',
      'at most 3 sets',
    ],
    wten: [
      ['Point Rating'],
      'points per match',
      'wins and losses',
      'at most 7 points',
    ],
  };
  for (const [code, [columns, rate, record, limit]] of Object.entries(filled)) {
    const text = textOf(code);
    assert.deepEqual(Object.keys(text), ['description', 'Record', ...columns]);
    assert.doesNotMatch(Object.values(text).join(' '), /[{}]|undefined/, code);
    for (const column of columns) {
      assert.ok(text[column].startsWith(`${column} is`), `${code} ${column}`);
    }
    assert.ok(text[columns[0]].includes(rate), code);
    assert.ok(text.Record.includes(record), code);
    assert.equal(/at most \d/.test(text[columns[0]]), Boolean(limit), code);
    assert.ok(!limit || text[columns[0]].includes(limit), code);
  }
});

// The words of a page, with no tags
const words = html =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&#39;', '\u0027')
    .replace(/\s+/g, ' ')
    .trim();
const tableColumns = html =>
  [...html.matchAll(/<th\b[^>]*>(.*?)<\/th>/gs)].map(m => words(m[1]));
// The text of each entry in the legend, by its name
const legendOf = html =>
  Object.fromEntries(
    [
      ...html.matchAll(
        /legend-column"\s*>(.*?)<\/strong\s*>\s*<span class="legend-description"\s*>(.*?)<\/span/gs
      ),
    ].map(m => [words(m[1]), words(m[2])])
  );
const headerOf = html => words(html.match(/<main>.*?<\/header>/s)[0]);
const sportsWith = field =>
  allSports().filter(s => s[field] && s.code !== 'wbb');
// Each sport of the list has a page in this build. The page of an earlier build stays
// in the folder. A file with no teams makes no page.
const assertBuilt = (field, page) => {
  const sports = sportsWith(field).filter(
    ({ code }) =>
      !fs.existsSync(path.join(ROOT, `data/${code}/${field}.json`)) ||
      data(`${code}/${field}`).length > 0
  );
  assert.deepEqual(
    sports.map(s => `${s.code}/${page}`).filter(k => !sportKeys.includes(k)),
    []
  );
  return sports;
};
const SELECTION_DAY = ['fb', 'fh', 'msoc', 'wsoc', 'wvb', 'mten', 'wten'];
const readPage = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const assertOpen = (html, key, name) => {
  assert.ok(hasTitle(html, `${name} `), name);
  assert.doesNotMatch(html, /noindex|location\.replace/, name);
  const address = `https://thed3statlab.com/${key}.html`;
  const canonical = html.match(/<link\s+rel="canonical"\s+href="(.*?)"/)[1];
  assert.equal(canonical, address);
  assert.ok(readPage('sitemap.xml').includes(`<loc>${address}</loc>`), name);
};

// For each sport: the at-large bids of the 2026-27 NCAA Tournament, the NPI where the
// quality win bonus starts, and the bonus for a win over a 60.00 team, from the NCAA's list
// of dials.
const NPI_FACTS = {
  mbb: [22, '53.00', '4.67'],
  mih: [4, '53.00', '3.50'],
  wih: [4, '53.00', '3.50'],
  bsb: [23, '53.50', '4.55'],
  sb: [22, '54.00', '3.00'],
  mlax: [14, '52.00', '4.00'],
  wlax: [17, '57.00', '1.50'],
  mvb: [5, '54.00', '3.00'],
  mten: [9, '53.00', '3.50'],
  wten: [12, '54.00', '3.00'],
  fh: [10, '52.50', '3.75'],
  fb: [11, '54.00', '1.50'],
  msoc: [22, '54.00', '4.50'],
  wsoc: [21, '54.00', '3.00'],
  wvb: [21, '55.50', '2.70'],
};
const NEXT_GAME = [
  'Next Game Win NPI',
  'Potential Increase',
  'Next Game Loss NPI',
  'Rem Games < 50.00 NPI',
];
// The final 2026 NPI of a spring sport stops at selection day. It has no projected bids.
const assertNpiText = (code, name, text, legend, bids, isFinal = false) => {
  const [, start, bonus] = NPI_FACTS[code];
  // The description is the same for each sport. The heading names the sport.
  assert.equal(
    /through selection day/.test(text),
    SELECTION_DAY.includes(code) || isFinal,
    name
  );
  assert.doesNotMatch(
    text + JSON.stringify(legend),
    /[{}][A-Za-z]|undefined|NaN|WBB/,
    name
  );
  const last = `AL-${String(bids).padStart(2, '0')}`;
  if (isFinal) {
    assert.doesNotMatch(JSON.stringify(legend), /bid is green|at-large/, name);
  } else {
    assert.ok(
      legend.Team.includes(
        `has ${bids} at-large bids, so the names of AL-01 through ${last} are blue.`
      ),
      `${name}: ${legend.Team}`
    );
  }
  assert.ok(legend.QWB.includes(`above ${start} earns`), name);
  assert.ok(legend.QWB.includes(`a 60.00 team earns ${bonus}.`), name);
  const isHockey = ['mih', 'wih'].includes(code);
  const hasShootout = isHockey || ['msoc', 'wsoc'].includes(code);
  const lowest = legend['Lowest Counting Win'];
  assert.equal(/A shootout is a tie/.test(lowest), hasShootout, name);
  assert.equal(/An overtime win counts/.test(lowest), hasShootout, name);
  assert.equal(/overtime loss/.test(lowest), isHockey, name);
  assert.equal(/one third/.test(legend.QWB), isHockey, name);
  const weights = legend['Qual Games'].match(/\d\.\d/g) || [];
  let want = [];
  if (code === 'mbb') {
    want = ['1.2', '0.8', '1.1', '0.9'];
  } else if (['mih', 'wih', 'mvb', 'fh', 'fb'].includes(code)) {
    want = ['1.1', '0.9'];
  }
  assert.deepEqual(weights, want, name);
};

test('NPI: a page for each sport with a result, with its own bids and rules', () => {
  const womens = tableColumns(readPage('npi.html'));
  assert.equal(womens.length, 17);
  for (const entry of assertBuilt('npi', 'npi')) {
    const { code, name, years, sport } = entry;
    const html = readPage(`${code}/npi.html`);
    assertOpen(html, `${code}/npi`, name);
    assert.ok(html.includes(`dataSource: '${code}/npi'`), name);
    const legend = legendOf(html);
    // A finished season has no simulations and no projected bids.
    const bids = Math.round(
      (sport ? [] : data(`${code}/seasonSimulations`))
        .map(r => parseFloat(r['At-Large%']) / 100)
        .reduce((a, b) => a + b, 0)
    );
    const isFinal =
      Boolean(sport) ||
      (years.npi === '2026' &&
        ['bsb', 'sb', 'mlax', 'wlax', 'mvb'].includes(code));
    assert.ok(headerOf(html).includes(name), name);
    assertNpiText(baseCode(entry), name, headerOf(html), legend, bids, isFinal);
    // The columns for the next game go away when the season is over.
    const rows = data(`${code}/npi`);
    const columns = womens.filter(
      c => ![...NEXT_GAME, 'Bid Type'].includes(c) || rows.some(r => r[c])
    );
    assert.deepEqual(tableColumns(html), columns, name);
    assert.deepEqual(
      Object.keys(legend),
      [
        ...(isFinal ? [] : ['Team']),
        ...columns.filter(c => !['Team', 'Conf'].includes(c)),
      ],
      name
    );
  }
});

const sportNames = Object.fromEntries(allSports().map(s => [s.code, s.name]));
// The number of bids of each sport is the sum of its rounded chances.
const chances = bids => [
  { 'At-Large%': '99.6%' },
  { 'At-Large%': `${(bids - 1) * 100 + 0.1}%` },
];
test('NPI: the page of each sport is right before its first result, too', t => {
  const codes = Object.keys(NPI_FACTS);
  const row = {
    ...data('npi')[0],
    'Next Game Win NPI': null,
    'Potential Increase': 0,
    'Next Game Loss NPI': 41.5,
    'Rem Games < 50.00 NPI': 3,
  };
  const root = trialSite(
    t,
    codes.map(code => ({ code, name: sportNames[code], npi: true })),
    Object.fromEntries(
      codes.flatMap(code => [
        [`data/${code}/npi.json`, [row]],
        [`data/${code}/seasonSimulations.json`, chances(NPI_FACTS[code][0])],
      ])
    )
  );
  const pages = sportPages({ npi: config.npi }, root);
  assert.equal(Object.keys(pages).length, 15);
  for (const code of codes) {
    const page = pages[`${code}/npi`];
    const [bids] = NPI_FACTS[code];
    assertNpiText(code, sportNames[code], page.description, page.legend, bids);
    assert.doesNotMatch(JSON.stringify(page.legend), /matchs/, code);
    assert.equal(page.atLargeBids, bids, code);
    assert.equal(
      /\bA tie\b/.test(page.legend['Qual Games']),
      [
        ...['bsb', 'sb', 'wlax', 'mten', 'wten'],
        ...['mih', 'wih', 'msoc', 'wsoc'],
      ].includes(code),
      code
    );
    assert.deepEqual(
      NEXT_GAME.filter(c => page.columns.includes(c)),
      ['Next Game Loss NPI', 'Rem Games < 50.00 NPI'],
      code
    );
  }
  // With no simulations, the page does not say or color anything about at-large bids.
  fs.rmSync(path.join(root, 'data/mih/seasonSimulations.json'));
  const page = sportPages({ npi: config.npi }, root)['mih/npi'];
  assert.equal(page.atLargeBids, undefined);
  assert.doesNotMatch(page.legend.Team, /at-large|blue/);
});

test('NPI: the final table of last season has no bids and stops at selection day', t => {
  const row = { ...data('npi')[0], 'Bid Type': null };
  for (const column of NEXT_GAME) {
    row[column] = null;
  }
  const page = (code, npi, next = '2027') => {
    const years = { npi, teamRatings: npi, seasonSimulations: next };
    const root = trialSite(
      t,
      [{ code, name: sportNames[code], npi: true, years }],
      {
        [`data/${code}/npi.json`]: [row],
        [`data/${code}/seasonSimulations.json`]: chances(23),
      }
    );
    return sportPages({ npi: config.npi }, root)[`${code}/npi`];
  };
  for (const code of ['bsb', 'sb', 'mlax', 'wlax', 'mvb']) {
    const last = page(code, '2026');
    assert.match(last.description, /through selection day/, code);
    assert.equal(last.atLargeBids, undefined, code);
    assert.ok(!last.columns.includes('Bid Type'), code);
    assert.equal(last.legend.Team, undefined, code);
    // The 2027 NPI has every game, also when it is the table of last season.
    for (const next of ['2027', '2028']) {
      const { description } = page(code, '2027', next);
      assert.doesNotMatch(description, /selection day/, code);
    }
  }
});

test('NPI and Strength of Schedule: the text of four sports each', t => {
  const npiRow = Object.fromEntries(config.npi.columns.map(c => [c, 1]));
  const schedule = parts => ({
    ...Object.fromEntries(
      config.strength_of_schedule.columns
        .filter(c => !/^Opp /.test(c))
        .map(c => [c, 1])
    ),
    Record: parts.record,
    [parts.for]: 1,
    [parts.against]: 1,
  });
  const score = (unit, record) =>
    schedule({
      for: `Opp ${unit}s For`,
      against: `Opp ${unit}s Against`,
      record,
    });
  const root = trialSite(
    t,
    ['mbb', 'mih', 'msoc', 'wvb', 'fb', 'wih'].map(code => ({
      code,
      name: sportNames[code],
      npi: true,
      strengthOfSchedule: true,
    })),
    {
      ...Object.fromEntries(
        ['mbb', 'mih', 'msoc', 'fb'].flatMap(code => [
          [`data/${code}/npi.json`, [npiRow]],
          [`data/${code}/seasonSimulations.json`, chances(NPI_FACTS[code][0])],
        ])
      ),
      'data/mbb/strengthOfSchedule.json': [
        schedule({ for: 'Opp AdjO', against: 'Opp AdjD', record: '9-0' }),
      ],
      'data/wih/strengthOfSchedule.json': [score('Goal', '5-3-1')],
      'data/wvb/strengthOfSchedule.json': [score('Set', '9-0')],
      'data/fb/strengthOfSchedule.json': [score('Point', '9-0')],
    }
  );
  const { npi, strength_of_schedule } = config;
  const pages = sportPages({ npi, strength_of_schedule }, root);
  // The values that the build fills in: the bids, the weights, the dials, and the rating.
  const filled = {
    'mbb/npi': {
      Team: ['22 at-large', 'AL-22'],
      'Qual Games': ['1.2', '0.8', '1.1', '0.9'],
      QWB: ['53.00', '4.67'],
    },
    'mih/npi': {
      Team: ['4 at-large', 'AL-04'],
      'Qual Games': ['1.1', '0.9', 'overtime'],
      QWB: ['53.00', '50%', '3.50', 'overtime'],
    },
    'msoc/npi': {
      description: ['matches', 'selection day'],
      Team: ['22 at-large', 'AL-22'],
      'Qual Games': ['matches', 'shootout'],
      QWB: ['54.00', '75%', '4.50'],
    },
    'fb/npi': {
      description: ['games', 'selection day'],
      Team: ['11 at-large', 'AL-11'],
      'Qual Games': ['1.1', '0.9'],
      QWB: ['54.00', '25%', '1.50'],
    },
    'mbb/strength_of_schedule': {
      description: ['AdjEM', 'men\u0027s basketball'],
      Record: ['wins and losses'],
      'Opp AdjD': ['AdjD'],
    },
    'wih/strength_of_schedule': {
      description: ['Goal Rating', 'women\u0027s ice hockey'],
      Record: ['wins, losses, and ties'],
      'Opp Goals Against': ['Goals Against'],
    },
    'wvb/strength_of_schedule': {
      description: ['Set Rating', 'women\u0027s volleyball', 'selection day'],
      Record: ['wins and losses'],
    },
    'fb/strength_of_schedule': {
      description: ['Point Rating', 'football', 'selection day'],
      Record: ['wins and losses'],
      'Opp Points For': ['Points For'],
    },
  };
  assert.deepEqual(Object.keys(pages).sort(), Object.keys(filled).sort());
  for (const [key, parts] of Object.entries(filled)) {
    const text = { description: pages[key].description, ...pages[key].legend };
    assert.doesNotMatch(Object.values(text).join(' '), /[{}]|undefined/, key);
    for (const [name, values] of Object.entries(parts)) {
      for (const value of values) {
        assert.ok(text[name].includes(value), `${key} ${name}: ${value}`);
      }
    }
  }
  // Before selection day, the page of a winter sport has no sentence about it.
  for (const key of ['mbb/npi', 'mih/npi', 'mbb/strength_of_schedule']) {
    assert.doesNotMatch(pages[key].description, /selection day/, key);
  }
});

test('Strength of Schedule: a page for each sport, with its own rating', () => {
  for (const { code, name, sport } of assertBuilt(
    'strengthOfSchedule',
    'strength_of_schedule'
  )) {
    const base = sport || code;
    const html = readPage(`${code}/strength_of_schedule.html`);
    assertOpen(html, `${code}/strength_of_schedule`, name);
    assert.ok(html.includes(`dataSource: '${code}/strengthOfSchedule'`), name);
    const [unit, hasBoth] = RATING_UNITS[base] || [];
    const rating = unit ? `${unit} Rating` : 'AdjEM';
    const text = headerOf(html);
    assert.ok(
      text.includes(
        `is the average ${rating} of a D3 ${name.toLowerCase()} team\u0027s opponents, from the Team Ratings page.`
      ),
      `${name}: ${text}`
    );
    assert.equal(
      /through selection day/.test(text),
      SELECTION_DAY.includes(base),
      name
    );
    const parts = unit
      ? [`Opp ${unit}s For`, `Opp ${unit}s Against`]
      : ['Opp AdjO', 'Opp AdjD'];
    const rows = data(`${code}/strengthOfSchedule`);
    const columns = [
      'SOS',
      'SOS Rank',
      ...(unit && !hasBoth ? [] : parts),
      'NC SOS',
      'NC SOS Rank',
      'Conf SOS',
      'Conf SOS Rank',
      'Future SOS',
      'Future SOS Rank',
      'Games Left',
    ].filter(c => rows.some(r => r[c]));
    assert.deepEqual(
      tableColumns(html),
      [
        ...['Team', 'Conf', 'Record'],
        ...columns,
        ...['Season SOS', 'Season SOS Rank'],
      ],
      name
    );
    const legend = legendOf(html);
    assert.deepEqual(
      Object.keys(legend),
      ['Record', ...columns, 'Season SOS'].filter(c => !c.endsWith(' Rank')),
      name
    );
    const all = Object.values(legend).join(' ');
    assert.doesNotMatch(all, /[{}]|undefined/, name);
    assert.ok(legend['Season SOS'].includes(`average ${rating} of`), name);
    assert.equal(
      /\bmatch/.test(all),
      ['mvb', 'wvb', 'mten', 'wten', 'msoc', 'wsoc'].includes(base),
      name
    );
  }
  assert.match(
    headerOf(readPage('strength_of_schedule.html')),
    /from the Team Ratings page\./
  );
});

const RANKINGS = {
  currentSeasonRankings: 'current_season_rankings',
  conferenceRankings: 'conference_rankings',
  compositeRankings: 'composite_rankings',
};
for (const [field, page] of Object.entries(RANKINGS)) {
  test(`${config[page].title}: a page for each sport, with the columns of its data`, () => {
    for (const { code, name, sport } of assertBuilt(field, page)) {
      const html = readPage(`${code}/${page}.html`);
      assertOpen(html, `${code}/${page}`, name);
      assert.ok(html.includes(`dataSource: '${code}/${field}'`), name);
      const columns = tableColumns(html);
      assert.deepEqual(
        columns.map(c => c.replace(/TOP \d+/, 'TOP')),
        Object.keys(data(`${code}/${field}`)[0]).map(c =>
          c.replace(/TOP \d+/, 'TOP')
        ),
        name
      );
      const legend = legendOf(html);
      assert.deepEqual(
        Object.keys(legend),
        columns.filter(c => !(c === 'Team' || c === 'Conf')),
        name
      );
      const text = headerOf(html);
      assert.match(
        text,
        new RegExp(
          `(ranks|orders) D3 ${name.toLowerCase()} (teams|conferences)`
        )
      );
      assert.equal(
        /through selection day/.test(text),
        SELECTION_DAY.includes(sport || code),
        name
      );
      assert.doesNotMatch(
        [text, ...columns, ...Object.values(legend)].join(' '),
        /[{}][A-Za-z]|undefined|NaN|WBB/,
        name
      );
      // Only men\u0027s basketball has a Massey ranking.
      assert.equal(
        /Massey/.test(text + JSON.stringify(legend)),
        code === 'mbb',
        name
      );
    }
  });
}

// The places of 1 to N teams on the scale of 411 teams, from the exporter in d3-bball-npi
test('Current Season Rankings: the two top groups fit the number of teams', t => {
  const groups = {
    mbb: [402, 50, 30],
    mih: [92, 11, 7],
    wih: [82, 10, 6],
    mten: [299, 36, 22],
    wten: [329, 40, 24],
    fh: [163, 20, 12],
    fb: [242, 30, 18],
    msoc: [402, 49, 29],
    wsoc: [411, 50, 30],
    wvb: [411, 50, 30],
    mvb: [139, 17, 10],
    sb: [389, 47, 28],
  };
  const codes = Object.keys(groups);
  const row = { ...data('currentSeasonRankings')[0] };
  const root = trialSite(
    t,
    codes.map(code => ({
      code,
      name: sportNames[code],
      currentSeasonRankings: true,
    })),
    Object.fromEntries(
      codes.flatMap(code => [
        [`data/${code}/currentSeasonRankings.json`, [row]],
        [
          `data/${code}/teamRatings.json`,
          Array(groups[code][0]).fill({ 'Goals For': 1 }),
        ],
      ])
    )
  );
  const { current_season_rankings } = config;
  const pages = sportPages({ current_season_rankings }, root);
  for (const [code, [, win, loss]] of Object.entries(groups)) {
    const { columns, columnMappings, legend } =
      pages[`${code}/current_season_rankings`];
    assert.deepEqual(
      columns.filter(c => c.includes('TOP')),
      [`TOP ${win} W`, `OUT OF TOP ${loss} L`],
      code
    );
    assert.equal(columnMappings[`TOP ${win} W`], 'TOP 50 W');
    assert.equal(columnMappings[`OUT OF TOP ${loss} L`], 'OUT OF TOP 30 L');
    assert.ok(legend[`TOP ${win} W`].includes(` of ${win} or better.`), code);
    assert.ok(
      legend[`OUT OF TOP ${loss} L`].includes(` worse than ${loss}.`),
      code
    );
    assert.ok(legend.STAT.includes(`TOP ${win} W counts 5.`), code);
  }
});

test('Rankings: the text of three or four sports each', t => {
  const fill = names => Object.fromEntries(names.map(name => [name, 1]));
  const current = (wins, rating) =>
    fill([
      ...['Team', 'Conf', 'Rank', 'Value of Results', 'TOP 50 W'],
      ...['OUT OF TOP 30 L', wins, rating, 'STAT', 'STDEV'],
    ]);
  const conference = ties =>
    fill([
      ...['Conf', 'Rank', 'Region', 'Win', 'Loss', ...ties],
      ...['Win%', 'Wins', 'STAT'],
    ]);
  const composite = ranks =>
    fill([
      ...['Team', 'Conf', 'Region', ...ranks],
      ...['MEDIAN', 'OVR_RANK', 'Stdev'],
    ]);
  const own = ['NPI Rank', 'Curr Season Results Rank'];
  const files = {
    mbb: [
      { AdjEM: 1 },
      402,
      current('Overall Wins Massey', 'Eff'),
      conference([]),
      composite(['Massey Rank', 'Eff Rank', ...own, 'Preseason Rank']),
    ],
    wih: [
      { 'Goals For': 1 },
      82,
      current('Overall Wins Goal Rating Rank', 'Goal Rating'),
      conference(['Tie']),
      composite(['Goal Rating Rank', ...own]),
    ],
    fb: [
      { 'Points For': 1 },
      242,
      current('Overall Wins Point Rating Rank', 'Point Rating'),
      conference([]),
      composite(['Point Rating Rank', ...own, 'Preseason Rank']),
    ],
    // Tennis has no composite table yet.
    wten: [
      { 'Points For': 1 },
      329,
      current('Overall Wins Point Rating Rank', 'Point Rating'),
      conference(['Tie']),
    ],
  };
  const root = trialSite(
    t,
    Object.entries(files).map(([code, tables]) => ({
      code,
      name: sportNames[code],
      ...Object.fromEntries(
        Object.keys(RANKINGS)
          .slice(0, tables.length - 2)
          .map(field => [field, true])
      ),
    })),
    Object.fromEntries(
      Object.entries(files).flatMap(([code, [rating, size, ...tables]]) => [
        [`data/${code}/teamRatings.json`, Array(size).fill(rating)],
        ...tables.map((row, i) => [
          `data/${code}/${Object.keys(RANKINGS)[i]}.json`,
          [row],
        ]),
      ])
    )
  );
  const pages = Object.fromEntries(
    Object.values(RANKINGS).map(page => [page, config[page]])
  );
  const got = sportPages(pages, root);
  // The legend of each page has the columns of its sport, with the rating and the top groups.
  const columns = {
    'mbb/current_season_rankings': [
      'Rank',
      'Value of Results',
      'TOP 50 W',
      'OUT OF TOP 30 L',
      'Overall Wins Massey',
      'Eff',
      'STAT',
      'STDEV',
    ],
    'wih/current_season_rankings': [
      'Rank',
      'Value of Results',
      'TOP 10 W',
      'OUT OF TOP 6 L',
      'Overall Wins Goal Rating Rank',
      'Goal Rating',
      'STAT',
      'STDEV',
    ],
    'fb/current_season_rankings': [
      'Rank',
      'Value of Results',
      'TOP 30 W',
      'OUT OF TOP 18 L',
      'Overall Wins Point Rating Rank',
      'Point Rating',
      'STAT',
      'STDEV',
    ],
    'wten/current_season_rankings': [
      'Rank',
      'Value of Results',
      'TOP 40 W',
      'OUT OF TOP 24 L',
      'Overall Wins Point Rating Rank',
      'Point Rating',
      'STAT',
      'STDEV',
    ],
    'mbb/conference_rankings': [
      'Rank',
      'Region',
      'Win',
      'Loss',
      'Win%',
      'Wins',
      'STAT',
    ],
    'wih/conference_rankings': [
      'Rank',
      'Region',
      'Win',
      'Loss',
      'Tie',
      'Win%',
      'Wins',
      'STAT',
    ],
    'fb/conference_rankings': [
      'Rank',
      'Region',
      'Win',
      'Loss',
      'Win%',
      'Wins',
      'STAT',
    ],
    'wten/conference_rankings': [
      'Rank',
      'Region',
      'Win',
      'Loss',
      'Tie',
      'Win%',
      'Wins',
      'STAT',
    ],
    'mbb/composite_rankings': [
      'Region',
      'Massey Rank',
      'Eff Rank',
      'NPI Rank',
      'Curr Season Results Rank',
      'Preseason Rank',
      'MEDIAN',
      'OVR_RANK',
      'Stdev',
    ],
    'wih/composite_rankings': [
      'Region',
      'Goal Rating Rank',
      'NPI Rank',
      'Curr Season Results Rank',
      'MEDIAN',
      'OVR_RANK',
      'Stdev',
    ],
    'fb/composite_rankings': [
      'Region',
      'Point Rating Rank',
      'NPI Rank',
      'Curr Season Results Rank',
      'Preseason Rank',
      'MEDIAN',
      'OVR_RANK',
      'Stdev',
    ],
  };
  // The values that the build puts into the description and into three legend entries
  const parts = {
    mbb: [
      'men\u0027s basketball',
      'Massey, Eff, NPI, and Curr Season Results',
      'games',
    ],
    wih: [
      'women\u0027s ice hockey',
      'Goal Rating, NPI, and Curr Season Results',
      'games',
    ],
    fb: ['football', 'Point Rating, NPI, and Curr Season Results', 'games'],
    wten: ['women\u0027s tennis', undefined, 'matches'],
  };
  assert.deepEqual(Object.keys(got).sort(), Object.keys(columns).sort());
  for (const [key, names] of Object.entries(columns)) {
    const { description, legend } = got[key];
    const [code, table] = key.split('/');
    const [sport, ranks, contest] = parts[code];
    assert.deepEqual(Object.keys(legend), names, key);
    assert.doesNotMatch(
      [description, ...Object.values(legend)].join(' '),
      /[{}]|undefined/,
      key
    );
    // Each entry explains its own column.
    for (const name of names) {
      assert.ok(legend[name].includes(name), `${key} ${name}`);
    }
    assert.ok(description.includes(sport), key);
    assert.equal(
      /selection day/.test(description),
      ['fb', 'wten'].includes(code),
      key
    );
    if (table === 'current_season_rankings') {
      // The two top groups use the rank of the sport, and a tie has a value where ties exist.
      const rank = code === 'mbb' ? 'Massey rank' : `${names[5]} Rank`;
      assert.ok(legend[names[2]].includes(rank), `${key} ${rank}`);
      assert.ok(legend[names[3]].includes(rank), `${key} ${rank}`);
      assert.equal(
        /\btie\b/i.test(legend['Value of Results']),
        ['wih', 'wten'].includes(code),
        key
      );
      // The weights name the rating, the two top groups, and the wins column of the sport.
      for (const name of names.slice(2, 6)) {
        assert.ok(legend.STAT.includes(name), `${key} STAT ${name}`);
      }
    }
    if (table === 'conference_rankings') {
      assert.ok(legend['Win%'].includes(contest), key);
    }
    if (table === 'composite_rankings') {
      assert.ok(description.includes(ranks), key);
      assert.ok(legend.MEDIAN.includes(ranks), key);
    }
  }
});

test('projected field: both pages have its time and season, and the same teams', () => {
  const field = data('bracket_builder');
  const nearby = data('tournament_proximity');
  assert.equal(field.teams.length, 64);
  assert.deepEqual(
    field.teams.map(t => [t.team, t.overall_seed]),
    Object.entries(nearby).map(([team, t]) => [team, t.overall_seed])
  );
  // Data without the time gives a page without an "Updated" line.
  const lines = [];
  if (field.field_updated) {
    const time = new Date(field.field_updated)
      .toLocaleString('en-US', {
        timeZone: 'America/New_York',
        dateStyle: 'long',
        timeStyle: 'short',
      })
      .replace(' at ', ', ')
      .replace(/\s/g, ' ');
    lines.push(`Updated ${time} ET`);
  }
  for (const page of ['bracket_builder', 'ryan']) {
    const html = fs
      .readFileSync(path.join(ROOT, `${page}.html`), 'utf8')
      .replace(/\s+/g, ' ');
    const shown = html.match(/class="last-updated">.*?<\/p>/g) || [];
    assert.deepEqual(
      shown.map(p => p.replace(/^[^>]*>|<[^>]*>/g, '').trim()),
      lines,
      page
    );
    assert.ok(
      html.includes(
        `class="page-year">${field.season - 1}-${field.season.slice(-2)}</span>`
      ),
      page
    );
  }
});

test('Bracket Builder: each sport has its own season and final site', () => {
  const sites = {
    bracket_builder: [
      'Alliant Energy PowerHouse',
      'Cedar Rapids, Iowa',
      'March 18-20, 2027',
    ],
    'mbb/bracket_builder': [
      'UPMC Cooper Fieldhouse',
      'Pittsburgh, Pennsylvania',
      'March 19-21, 2027',
    ],
  };
  for (const [page, site] of Object.entries(sites)) {
    const { season } = data(page);
    const html = fs
      .readFileSync(path.join(ROOT, `${page}.html`), 'utf8')
      .replace(/\s+/g, ' ');
    // A new field does not have the site of last season's final.
    for (const part of site) {
      assert.equal(html.includes(part), season === '2027', `${page} ${part}`);
    }
    assert.ok(html.includes(`>${season - 1}-${season.slice(-2)}</span>`), page);
  }
});

test('Bracket Builder: each sport of the dropdown has a page with the size and byes of its field', () => {
  const { sportPages } = require('../lib/sport-pages');
  const pages = sportPages(config, ROOT);
  const sports = data('sports').flatMap(({ sports: list }) => list);
  const listed = sports.filter(s => s.bracketTeams && s.code !== 'wbb');
  assert.ok(listed.length >= 5);
  // The format, the slots of the bracket, the slots of a site, and the number of best
  // seeds that the checks list names
  const formats = {
    mbb: [undefined, undefined, undefined, undefined],
    mih: ['games', undefined, undefined, 4],
    wih: ['games', undefined, undefined, 4],
    mten: ['sites', undefined, undefined, 8],
    wten: ['sites', undefined, undefined, 8],
    bsb: ['sites', undefined, 4, 16],
    sb: ['sites', undefined, 4, 16],
    msoc: ['sites', undefined, 4, 16],
    wsoc: ['sites', undefined, 4, 16],
    wlax: ['sites', undefined, 4, 16],
    wvb: ['sites', undefined, undefined, 8],
    mvb: ['sites', 32, undefined, 4],
    mlax: ['games', 64, undefined, 16],
    fb: ['games', 64, undefined, 16],
    fh: ['games', 32, undefined, 8],
  };
  // Whether two teams of one conference cannot meet in the first round. The source is
  // the NCAA manual of each sport.
  const rules = {
    mbb: true,
    mih: false,
    wih: true,
    mten: true,
    wten: true,
    bsb: false,
    sb: true,
    mlax: false,
    wlax: true,
    mvb: false,
    fb: false,
    fh: true,
    msoc: false,
    wsoc: false,
    wvb: false,
  };
  for (const { code, bracketTeams, years } of listed) {
    const page = pages[`${code}/bracket_builder`];
    const [format, slots, siteSize, topSeeds] = formats[code];
    assert.deepEqual(
      [page.bracketFormat, page.bracketSlots, page.siteSize],
      [format, slots, siteSize],
      code
    );
    const html = fs
      .readFileSync(path.join(ROOT, `${code}/bracket_builder.html`), 'utf8')
      .replace(/\s+/g, ' ');
    // A finished season has the teams of its NCAA Tournament, with the year.
    const field = data(`${code}/bracket_builder`);
    assert.ok(
      html.includes(
        field.final
          ? `the ${bracketTeams} teams of the ${years.bracketTeams} NCAA Tournament`
          : `field of ${bracketTeams}`
      ),
      code
    );
    assert.ok(html.includes(`>${years.bracketTeams}</span>`), code);
    assert.equal(
      /season has no Division III results yet/.test(html),
      field.final === true && years.seasonSimulations > years.bracketTeams,
      code
    );
    assert.ok(html.includes(`<h3>Field of ${bracketTeams}</h3>`), code);
    if (topSeeds) {
      assert.ok(html.includes(`Two top-${topSeeds} seeds`), code);
    }
    if (format === 'sites') {
      // Tennis and volleyball play matches.
      const contest = ['mten', 'wten', 'mvb', 'wvb'].includes(code)
        ? 'match'
        : 'game';
      assert.ok(html.includes(`each ${contest} and site`), code);
    }
    assert.doesNotMatch(html, /{{|{size}|{contest}|undefined/, code);
    assert.equal(field.no_conference_first_game !== false, rules[code], code);
    assert.equal(
      /opponents can.t meet in the first round/.test(html),
      rules[code],
      code
    );
    assert.equal(html.includes('Sweet 16'), code === 'mbb', code);
  }
});

test('Bracket Builder: the sentence about byes', () => {
  const { byeNote } = require('../lib/sport-pages');
  // The seed lines, the counts, and the singular or plural nouns of the sentence, in its order
  const numbers = text =>
    (text.match(/\d+|\b(?:one|two|three|seeds?|teams?|byes?)\b/g) || []).join(
      ' '
    );
  const notes = [
    ['games', 13, 'three seeds byes'],
    ['games', 14, 'two seeds byes'],
    ['games', 15, 'seed bye'],
    ['games', 16, undefined],
    ['sites', 44, '12 16 byes'],
    ['sites', 49, '14 16 byes 13 one team three byes'],
    ['sites', 59, '16 bye 15 three teams one bye'],
    ['sites', 64, undefined],
    ['games', 40, '11 16 byes', 64],
    ['sites', 47, '13 16 byes 12 three teams one bye', 64],
    ['games', 28, '8 bye', 32],
    ['sites', 21, '7 8 byes 6 one team three byes', 32],
    ['sites', 32, undefined, 32],
  ];
  for (const [format, size, expected, slots] of notes) {
    const text = byeNote(format, size, slots);
    assert.equal(
      text ? numbers(text) : undefined,
      expected,
      `${format} ${size}`
    );
  }
});

test('Bracket Builder is a menu item of every page, and no page links to ryan.html', () => {
  const bad = [];
  const item =
    /<li>\s*<a href="\/?bracket_builder\.html">Bracket Builder<\/a>\s*<\/li>/;
  for (const f of [
    ...pageKeys.filter(k => !config[k].redirectTo).map(k => `${k}.html`),
    ...reports.map(r => `reports/${r}`),
  ]) {
    // The address of a page in its own head is not a link that a visitor sees.
    const html = fs
      .readFileSync(path.join(ROOT, f), 'utf8')
      .replace(/<link\s+rel="canonical"[^>]*>/, '')
      .replace(/<meta\s+property="og:url"[^>]*>/, '');
    if (!item.test(html)) {
      bad.push(`${f}: no menu item`);
    }
    const links = [
      ...html.matchAll(/<li[^>]*>\s*<a href="\/?([a-z_]+)\.html/g),
    ];
    const names = links.map(m => m[1]);
    if (names[names.indexOf('bracket_builder') - 1] !== 'distances') {
      bad.push(`${f}: Bracket Builder is not after Distances`);
    }
    if (/\bryan(\.html|["'#?])/.test(html)) {
      bad.push(`${f}: a link to ryan.html`);
    }
  }
  assert.deepEqual(bad, []);
});

// The daily scripts run these tests before each push. Without the file of the page, the
// site has no such page.
const noHometown =
  ![HOMETOWN, 'membership', 'coaching_changes'].every(key => key in config) &&
  'a source file is absent';

test('Hometown Production: a build without its file has no page and no link', t => {
  const page = {
    title: 'Hometown Production',
    reportSource: 'reportData/hometownProduction.json',
  };
  const absent = { npi: {}, [HOMETOWN]: page };
  dropPagesWithNoSource(absent, trialSite(t, [], {}));
  assert.deepEqual(Object.keys(absent), ['npi']);
  const present = { npi: {}, [HOMETOWN]: page };
  dropPagesWithNoSource(
    present,
    trialSite(t, [], { [page.reportSource]: { teams: [] } })
  );
  assert.deepEqual(Object.keys(present), ['npi', HOMETOWN]);
  const Engine = require('../build.js');
  const engine = new Engine();
  engine.config = absent;
  assert.deepEqual(engine.sourceReports(), []);
  // A sport page is in the dropdown of the page, and not in the menu.
  engine.config = {
    ...present,
    [`mbb/${HOMETOWN}`]: { ...page, sportCode: 'mbb' },
  };
  assert.deepEqual(engine.sourceReports(), [
    { href: 'hometown_production.html', title: 'Hometown Production' },
  ]);
});

test('Hometown Production: a finished season has a note until the next one starts', t => {
  const years = { seasonSimulations: '2027', npi: '2026' };
  const root = trialSite(
    t,
    [
      { code: 'bsb', name: 'Baseball', years },
      { code: 'sb', name: 'Softball', years: { ...years, npi: '2027' } },
      { code: 'fb', name: 'Football', years: { seasonSimulations: '2026' } },
    ],
    {}
  );
  const note = code => reportNote({ sportCode: code }, '2026', root);
  assert.equal(note('bsb'), 'The 2027 season has no Division III results yet.');
  assert.equal(note('sb'), undefined);
  assert.equal(note('fb'), undefined);
});

test('Hometown Production: the page of each sport reads the file of the sport', t => {
  const root = trialSite(
    t,
    [
      {
        code: 'wbb',
        name: 'Women\u0027s Basketball',
        hometownProduction: true,
      },
      { code: 'bsb', name: 'Baseball', hometownProduction: true },
      { code: 'fb', name: 'Football' },
      {
        code: 'mten',
        name: 'Men\u0027s Tennis',
        lastSeason: { code: 'mten-last', hometownProduction: true },
      },
    ],
    {}
  );
  const page = config[HOMETOWN];
  const pages = sportPages({ [HOMETOWN]: page }, root);
  assert.deepEqual(
    Object.entries(pages).map(([key, p]) => [
      key,
      p.sport,
      p.sportCode,
      p.reportSource,
    ]),
    [
      [
        'bsb/hometown_production',
        'Baseball',
        'bsb',
        'reportData/bsb/hometownProduction.json',
      ],
      [
        'mten-last/hometown_production',
        'Men\u0027s Tennis',
        'mten-last',
        'reportData/mten/hometownProduction.json',
      ],
    ]
  );
  assert.match(
    pages['bsb/hometown_production'].description,
    / each Division III baseball team /
  );
});

test(
  'Hometown Production: the title and heading have the season of its file',
  { skip: noHometown },
  () => {
    const keys = sportKeys.filter(key => key.endsWith(`/${HOMETOWN}`));
    assert.ok(keys.length > 0);
    for (const key of [HOMETOWN, ...keys]) {
      const { sport, reportSource } = config[key];
      const file = JSON.parse(readPage(reportSource));
      const { season, production } = file;
      assert.equal(file.sport, sport);
      const html = readPage(`${key}.html`);
      const name = `${sport} Hometown Production ${season}`;
      assert.match(season, /^20\d\d(-\d\d)?$/);
      assert.equal(
        words(html.match(/<title>(.*?)<\/title>/s)[1]),
        `${name} - The D3 Stat Lab`
      );
      assert.equal(words(html.match(/<h1>(.*?)<\/h1>/s)[1]), name);
      const header = html.match(/<header>.*?<\/header>/s)[0];
      assert.ok(words(header).includes(` ${production}`), key);
      assert.equal(html.match(/reportSource: '(.*?)'/)[1], reportSource);
      assert.match(html, /id="sportSelect"/);
    }
  }
);

test(
  'the Reports menu has each page of all sports one time',
  { skip: noHometown },
  () => {
    for (const f of [
      'npi.html',
      'mbb/npi.html',
      'reports/index.html',
      `reports/${reports.find(r => r !== 'index.html')}`,
    ]) {
      const parts = readPage(f)
        .split('<li class="dropdown-divider"></li>')
        .slice(1)
        .map(part => part.split('</ul>')[0]);
      assert.equal(parts.length, 2, f);
      assert.doesNotMatch(parts[0], /d3hoops_schedule_report\.html/, f);
      assert.equal(
        words(parts[1]),
        'All Sports Basketball Daily Schedule Hometown Production Division III Membership Changes Division III Head Coaching Changes',
        f
      );
      const targets = [...parts[1].matchAll(/href="(.*?)"/g)].map(([, href]) =>
        href.startsWith('/') ? href.slice(1) : path.join(path.dirname(f), href)
      );
      assert.deepEqual(
        targets,
        [
          'reports/d3hoops_schedule_report.html',
          `${HOMETOWN}.html`,
          'membership.html',
          'coaching_changes.html',
        ],
        f
      );
    }
  }
);

test(
  'the Reports page has a card for each report, and one for each page of all sports',
  { skip: noHometown },
  () => {
    const html = readPage('reports/index.html');
    const main = html.match(/<main>.*<\/main>/s)[0];
    const all = tag =>
      [
        ...main.matchAll(new RegExp(`<${tag}\\b[^>]*>(.*?)</${tag}>`, 'gs')),
      ].map(m => words(m[1]));
    assert.equal(
      words(html.match(/<title>(.*?)<\/title>/s)[1]),
      'Reports - The D3 Stat Lab'
    );
    assert.deepEqual(all('h1'), ['Reports']);
    assert.deepEqual(all('h2'), ['Women\u0027s Basketball', 'All Sports']);
    // Each file of reports/ except index.html, and the three pages with a report source.
    // The daily schedule is a file of reports/ with its card below All Sports.
    assert.equal(all('h3').length, reports.length + 2);
    assert.deepEqual(all('h3').slice(-4), [
      'Basketball Daily Schedule',
      'Hometown Production',
      'Division III Membership Changes',
      'Division III Head Coaching Changes',
    ]);
  }
);

test(
  'Coaching changes page: the list of sports has each sport one time',
  { skip: noHometown },
  () => {
    const html = readPage('coaching_changes.html');
    const list = html.match(/<select[^>]*id="coaching-sport".*?<\/select>/s)[0];
    const options = [...list.matchAll(/<option value="(.*?)"/g)].map(m => m[1]);
    assert.equal(new Set(options).size, 17);
    assert.equal(options.length, 17);
    assert.deepEqual(
      options.filter(code => code.endsWith('-last')),
      []
    );
  }
);

const near = (value, want, message) =>
  assert.ok(
    Math.abs(value - want) < 0.0015,
    `${message}: ${value}, not ${want}`
  );
const person = values => ({
  name: 'A',
  hometown: 'Town, MI',
  latitude: 42,
  longitude: -85,
  miles: 10,
  outsideUS: false,
  share: 0,
  ...values,
});
const { rings } = JSON.parse(readPage('maps/us_states.json'));

test('Hometown Production: the positions on both maps', () => {
  const campus = { latitude: 42.787, longitude: -86.102 };
  const at = (latitude, longitude) => ({ latitude, longitude });
  const detroit = hometown.nearPosition(campus, at(42.383, -83.102), 200);
  near(detroit.x, 0.883, 'Detroit x');
  near(detroit.y, 0.563, 'Detroit y');
  const chicago = hometown.nearPosition(campus, at(41.8, -87.6), 200);
  near(chicago.x, 0.307, 'Chicago x');
  near(chicago.y, 0.669, 'Chicago y');
  const states = hometown.statesMap(rings);
  near(states.aspect, 0.6324, 'height');
  for (const [name, place, x, y] of [
    ['Detroit', at(42.383, -83.102), 0.739, 0.206],
    ['Seattle', at(47.6, -122.3), 0.085, 0.036],
    ['Miami', at(25.8, -80.2), 0.857, 0.595],
  ]) {
    const position = states.position(place);
    near(position.x, x, `${name} x`);
    near(position.y, y, `${name} y`);
  }
});

test('Hometown Production: the size of the near map', () => {
  const team = (...parts) =>
    parts.map(([miles, share, outsideUS = false]) =>
      person({ miles, share, outsideUS })
    );
  assert.equal(hometown.nearMiles(team([90, 80], [900, 20])), 100);
  assert.equal(hometown.nearMiles(team([180, 80], [900, 20])), 200);
  assert.equal(hometown.nearMiles(team([390, 80], [900, 20])), 400);
  assert.equal(hometown.nearMiles(team([390, 60], [900, 40])), 400);
  assert.equal(hometown.nearMiles(team([390, 49], [900, 51])), null);
  assert.equal(hometown.nearMiles(team([100, 75], [900, 25])), 100);
  assert.equal(hometown.nearMiles(team([400, 50], [900, 50])), 400);
  // A player from outside the US counts as far.
  assert.equal(hometown.nearMiles(team([10, 49], [null, 51, true])), null);
  // A hometown with no location does not count: 40 of 50 is 80%.
  assert.equal(hometown.nearMiles(team([90, 40], [900, 10], [null, 50])), 100);
  assert.equal(hometown.nearMiles(team([10, 0])), null);
});

test('Hometown Production: the towns, and the hometowns with no circle', () => {
  const nowhere = { latitude: null, longitude: null, miles: null };
  const players = [
    person({ hometown: 'Ada, MI', share: 5.1 }),
    person({ hometown: 'Ada Township, MI', share: 10.2 }),
    person({ hometown: 'Holt, MI', latitude: 42.6, share: 12 }),
    person({
      hometown: 'Honolulu, HI',
      latitude: 21.3,
      longitude: -157.8,
      share: 3,
    }),
    person({
      ...nowhere,
      hometown: 'London, England',
      outsideUS: true,
      share: 2,
    }),
    person({
      ...nowhere,
      hometown: 'London, England',
      outsideUS: true,
      share: 4,
    }),
    person({ ...nowhere, hometown: 'Oslo, Norway', outsideUS: true, share: 1 }),
    person({ ...nowhere, hometown: null, share: 9 }),
  ];
  const show = list => list.map(t => [t.name, t.players, t.share]);
  assert.deepEqual(show(hometown.townsOf(players)), [
    ['Ada Township, MI', 2, 15.3],
    ['Holt, MI', 1, 12],
    ['Honolulu, HI', 1, 3],
  ]);
  assert.deepEqual(show(hometown.townsOffMap(players)), [
    ['London, England', 2, 6],
    ['Honolulu, HI', 1, 3],
    ['Oslo, Norway', 1, 1],
  ]);
});

test('Hometown Production: the size and the label of a circle', () => {
  assert.equal(hometown.circleRadius(25, 66, 540), 33);
  assert.equal(hometown.circleRadius(25, 42, 270), 10.5);
  assert.equal(hometown.circleRadius(0, 66, 540), 3);
  const circle = (name, share, x, y) => ({ name, share, x, y, radius: 5 });
  const label = (circles, taken) =>
    hometown.placeLabels(circles, 300, 200, taken).map(l => [l.text, l.anchor]);
  assert.deepEqual(
    label([
      circle('Zeeland, MI', 16.4, 50, 50),
      circle('Ada, MI', 0.4, 50, 100),
      circle('Holt, MI', 0, 50, 150),
      // At the right edge, the label is on the left.
      circle('Troy, MI', 2.5, 290, 50),
    ]),
    [
      ['Zeeland 16%', 'start'],
      ['Ada <1%', 'start'],
      ['Holt 0%', 'start'],
      ['Troy 3%', 'end'],
    ]
  );
  // A label does not cover a box that is taken, and one with no free place is omitted.
  const [at] = [circle('Ada, MI', 5, 100, 100)];
  assert.deepEqual(label([at], [[105, 90, 160, 110]]), [['Ada 5%', 'end']]);
  assert.deepEqual(label([at], [[0, 0, 300, 200]]), []);
  // The height of the map is not its width.
  const low = hometown.placeLabels([circle('Ada, MI', 5, 150, 197)], 300, 200);
  assert.ok(low[0].box[3] <= 198);
});

const row = values => ({
  team: 'Hope',
  conference: 'MIAA',
  rank: 130,
  miles: 56,
  known: 100,
  ...values,
});

test('Hometown Production: the sentence about a team', () => {
  const text = values => hometown.summaryOf(row(values), 398);
  assert.equal(
    text({}),
    'Rank 130 of 398. The players grew up an average of 56 miles from campus, weighted by their share of production.'
  );
  assert.ok(text({ miles: 1 }).includes('average of 1 mile from'));
  assert.ok(text({ miles: 1998 }).includes('average of 1,998 miles from'));
  assert.equal(
    text({ rank: null, known: 75.3 }),
    'The hometowns for 24.7% of the production are missing, so the team has no rank.'
  );
});

test('Hometown Production: the bands and their axis', () => {
  const bands = (last, share = 20) =>
    [share, 10, 10, 10, 10, 5].map((value, i) => ({
      players: i === 5 ? last : 1,
      playerShare: 10,
      share: value,
    }));
  const names = last =>
    hometown.bandsOf({ bands: bands(last) }).map(b => b.name);
  assert.equal(names(0).length, 5);
  assert.deepEqual(names(0).slice(-1), ['Over 250 miles']);
  assert.equal(names(2).length, 6);
  assert.equal(names(2)[5], 'Outside the US');
  for (const [share, end] of [
    [20, 50],
    [50, 50],
    [50.1, 60],
    [96.2, 100],
    [100, 100],
  ]) {
    assert.equal(hometown.bandAxisEnd(bands(0, share)), end, share);
  }
});

test('Hometown Production: sorting and search in the ranking', () => {
  const rows = [
    row({ team: 'Far', rank: 3, miles: null }),
    row({ team: 'None', conference: 'UAA', rank: null, miles: 2 }),
    row({ team: 'Near', conference: 'UAA', rank: 1, miles: 5 }),
    row({ team: 'Hope', rank: 2, miles: 56 }),
  ];
  const order = direction =>
    hometown
      .sortRows(
        rows,
        r => hometown.milesOrFar(r.miles, r.miles === null),
        direction,
        r => r.rank === null
      )
      .map(r => r.team);
  assert.deepEqual(order(1), ['Near', 'Hope', 'Far', 'None']);
  assert.deepEqual(order(-1), ['Far', 'Hope', 'Near', 'None']);
  // A blank value is last in each direction.
  const blanks = [{ v: null }, { v: 2 }, { v: -1 }];
  for (const [direction, want] of [
    [1, [-1, 2, null]],
    [-1, [2, -1, null]],
  ]) {
    assert.deepEqual(
      hometown.sortRows(blanks, r => r.v, direction).map(r => r.v),
      want
    );
  }
  const found = text =>
    rows.filter(r => hometown.matchesSearch(r, text)).map(r => r.team);
  assert.deepEqual(found('hope'), ['Hope']);
  assert.deepEqual(found(' uaa'), ['None', 'Near']);
  assert.deepEqual(found('zzz'), []);
});

test('Hometown Production: the first team', () => {
  const ranking = [
    row({ team: 'Hope', rank: 2 }),
    row({ team: 'Near', rank: 1 }),
  ];
  const first = (...wanted) =>
    hometown.firstTeam(['Hope', 'Near', 'Other'], ranking, wanted);
  assert.equal(first('Other', 'Hope'), 'Other');
  assert.equal(first('Nobody', 'Hope'), 'Hope');
  assert.equal(first('Nobody', null), 'Near');
});

// Membership changes. The rows are literal, because the real file changes.
const SOURCE = { name: 'NCAA', url: 'https://ncaa.example/a' };
const OTHER_SOURCE = { name: 'Maryville', url: 'https://maryville.example/b' };
const move = (season, school, kind, from, to, rest = {}) => ({
  season,
  school,
  kind,
  from,
  to,
  sports: [],
  note: '',
  source: SOURCE,
  ...rest,
});
const watchRow = (sport, conference, teams, nextTeams, rest = {}) => ({
  sport,
  conference,
  teams,
  nextTeams,
  bid: true,
  grace: 0,
  official: true,
  unannounced: [],
  note: '',
  source: null,
  ...rest,
});

test('Membership: the moves by season and group', () => {
  const file = {
    sports: { fb: 'Football', sb: 'Softball' },
    moves: [
      move('2026-27', 'Trinity (DC)', 'leave', '', '', { note: 'Last year' }),
      move('2027-28', 'Maryville', 'conference', 'SAA', 'CCS', {
        note: 'Second move in two years',
      }),
      move('2027-28', 'Maryville', 'conference', 'SAA', 'SAA', {
        sports: ['fb', 'sb'],
        note: 'Football stays',
        source: OTHER_SOURCE,
      }),
      move('2027-28', 'Hope', 'conference', 'MIAA', 'MIAA', { sports: ['fb'] }),
      move('2027-28', 'alma', 'conference', 'MIAA', 'NCAC'),
      move('2027-28', 'Regent', 'join', 'NAIA', 'C2C'),
      move('2027-28', 'Keuka', 'conference', 'E8', 'NEWMAC', {
        sports: ['sb', 'fb'],
        note: 'New teams',
      }),
      move('2027-28', 'Keuka', 'conference', 'E8', 'LEC', { sports: ['fb'] }),
      move('2027-28', 'CUNYAC', 'rename', 'CUNYAC', 'CITY'),
      move('2027-28', 'AEC', 'end', 'AEC', ''),
    ],
  };
  const row = (school, from, to, note, sources = [SOURCE]) => ({
    school,
    from,
    to,
    note,
    sources,
  });
  assert.deepEqual(membership.moveGroups(file), [
    {
      season: '2027-28',
      groups: [
        {
          name: 'Joining Division III',
          schools: 1,
          rows: [row('Regent', 'NAIA', 'C2C', '')],
        },
        {
          name: 'Changing conferences',
          schools: 2,
          rows: [
            row('alma', 'MIAA', 'NCAC', ''),
            row(
              'Maryville',
              'SAA',
              'CCS',
              'Second move in two years. Football stays',
              [SOURCE, OTHER_SOURCE]
            ),
          ],
        },
        {
          name: 'Changing conferences in some sports',
          schools: 1,
          rows: [
            row('Keuka', 'E8', 'NEWMAC', 'Softball, Football. New teams'),
            row('Keuka', 'E8', 'LEC', 'Football'),
          ],
        },
        {
          name: 'Conferences',
          schools: 2,
          rows: [
            row('AEC', 'Ends after 2026-27', '', ''),
            row('CUNYAC', 'CUNYAC', 'CITY', ''),
          ],
        },
      ],
    },
    {
      season: '2026-27',
      groups: [
        {
          name: 'Leaving Division III',
          schools: 1,
          rows: [row('Trinity (DC)', '', '', 'Last year')],
        },
      ],
    },
  ]);
});

test('Membership: the status of a conference next season', () => {
  for (const [nextTeams, bid, grace, text, color] of [
    [0, false, 0, 'Ends', 'is-lost'],
    [7, false, 0, 'No bid now', 'is-none'],
    [5, false, 0, 'No bid now', 'is-none'],
    [6, false, 0, 'No bid now', 'is-none'],
    [5, true, 2, 'Bid ends', 'is-lost'],
    [5, true, 1, 'Below 6', 'is-lost'],
    [6, true, 0, 'At 6', 'is-near'],
  ]) {
    const row = { nextTeams, bid, grace };
    assert.deepEqual(membership.status(row), { text, color }, `${nextTeams}`);
  }
  assert.equal(membership.status({ nextTeams: 7, bid: true, grace: 2 }), null);
});

test('Membership: the conferences of the watch table', () => {
  const file = {
    season: '2026-27',
    sports: { wbb: 'Women\u0027s Basketball', fb: 'Football' },
    moves: [
      move('2027-28', 'CUNYAC', 'rename', 'CUNYAC', 'CITY'),
      move('2026-27', 'NESCAC', 'rename', 'NESCAC', 'OLD'),
    ],
    watch: [
      watchRow('wbb', 'UEC', 9, 9),
      watchRow('wbb', 'NESCAC', 7, 6),
      watchRow('wbb', 'CUNYAC', 6, 5),
      watchRow('fb', 'CUNYAC', 8, 8),
      watchRow('fb', 'SAA', 7, 6),
      watchRow('wbb', 'SAA', 7, 6),
    ],
  };
  const short = ({ codes, rows }) => [
    codes,
    rows.map(({ name, cells }) => [name, cells.map(c => c?.nextTeams ?? null)]),
  ];
  assert.deepEqual(short(membership.watchTable(file)), [
    ['wbb', 'fb'],
    [
      ['SAA', [6, 6]],
      ['CUNYAC (CITY in 2027-28)', [5, 8]],
      ['NESCAC', [6, null]],
    ],
  ]);
  assert.deepEqual(short(membership.watchTable(file, 'wbb')), [
    ['wbb'],
    [
      ['CUNYAC (CITY in 2027-28)', [5]],
      ['NESCAC', [6]],
      ['SAA', [6]],
    ],
  ]);
});

test('Membership: the bid of each season', () => {
  const url = 'https://ncaa.example/list';
  const file = {
    season: '2026-27',
    history: [
      {
        sport: 'wbb',
        conference: 'C2C',
        seasons: {
          '2022-23': 'bid',
          '2023-24': 'grace1',
          '2024-25': 'grace2',
          '2025-26': 'none',
        },
      },
    ],
    bidLists: [{ sport: 'wbb', season: '2025-26', url }],
  };
  assert.deepEqual(
    membership.bidSeasons(
      file,
      watchRow('wbb', 'C2C', 5, 7, { bid: false, official: false })
    ),
    [
      ['2022-23', null, 'Automatic bid', ''],
      ['2023-24', null, 'Automatic bid, grace year 1', ''],
      ['2024-25', null, 'Automatic bid, grace year 2', ''],
      ['2025-26', null, 'No automatic bid', url],
      ['2026-27', 5, 'No automatic bid. The NCAA list is not published', ''],
      [
        '2027-28',
        7,
        'Six teams or more, after a season below six. No automatic bid',
        '',
      ],
    ].map(([season, teams, bid, address]) => ({
      season,
      teams,
      bid,
      url: address,
    }))
  );
  const bids = row => membership.bidSeasons(file, row).map(({ bid }) => bid);
  // A conference with no history: a season with a list has no bid.
  assert.deepEqual(bids(watchRow('wbb', 'NEW', 6, 6)).slice(2, 4), [
    'No NCAA list found',
    'No automatic bid',
  ]);
  for (const [teams, nextTeams, bid, grace, now, next] of [
    [9, 0, true, 0, 'Automatic bid', 'No teams'],
    [6, 6, true, 0, 'Automatic bid', 'Six teams or more. The bid stays'],
    [
      6,
      6,
      true,
      1,
      'Automatic bid, grace year 1',
      'Six teams or more. The bid stays',
    ],
    [
      4,
      4,
      true,
      2,
      'Automatic bid, grace year 2',
      'Below six after two grace years. The bid ends',
    ],
    [
      5,
      5,
      true,
      1,
      'Automatic bid, grace year 1',
      'Below six. The bid stays for grace year 2',
    ],
    [
      6,
      5,
      true,
      0,
      'Automatic bid',
      'Below six. The bid stays for grace year 1',
    ],
    [
      5,
      5,
      true,
      0,
      'Automatic bid',
      'Below six. The bid stays only if a grace year is left',
    ],
    [6, 5, false, 0, 'No automatic bid', 'Below six. No automatic bid'],
    [
      6,
      6,
      false,
      0,
      'No automatic bid',
      'A bid is possible if the same six teams stay',
    ],
  ]) {
    assert.deepEqual(
      bids(watchRow('fb', 'X', teams, nextTeams, { bid, grace })).slice(4),
      [now, next]
    );
  }
});

// Head coaching changes. The rows are literal, because the real file changes.
const coach = (name, from, to, rest = {}) => ({ name, from, to, ...rest });
const coachingChange = (season, names, previous, rest = {}) => ({
  season,
  new: names.map(name => ({ name })),
  previous,
  ...rest,
});

test('Coaching: the lines of the two cells of a change', () => {
  const gray = text => ({ text: '', gray: text });
  for (const [change, newLines, previousLines] of [
    [
      coachingChange(
        '2023-24',
        ['Kyle Erha', 'Shanna Trone'],
        [coach('Tod Gugino', '1993-94', '1995-96')]
      ),
      [{ text: 'Kyle Erha, Shanna Trone', gray: '' }],
      [{ text: 'Tod Gugino', gray: '1993-94 to 1995-96' }],
    ],
    [
      coachingChange(
        '2026-27',
        ['A'],
        [
          coach('Bill Mosca', '2025-26', '2025-26'),
          coach('Keith Bateman', '2008-09', '2025-26', { sinceAtLeast: true }),
          coach('Marcy Huck', '2021-22', '2021-22', { sinceAtLeast: true }),
        ],
        { duringSeason: true, missingSeasons: 1 }
      ),
      [{ text: 'A', gray: '' }],
      [
        { text: 'Bill Mosca', gray: '2025-26' },
        { text: 'Keith Bateman', gray: '2008-09 or earlier to 2025-26' },
        { text: 'Marcy Huck', gray: '2021-22 or earlier' },
        gray('During the season'),
        gray('1 season between with no coach in our data'),
      ],
    ],
    [
      coachingChange('2024-25', [], [coach('B', '2023-24', '2023-24')], {
        with: [{ name: 'Kyle Erha' }],
      }),
      [gray('Kyle Erha stays')],
      [{ text: 'B', gray: '2023-24' }],
    ],
    [
      coachingChange('2024-25', ['C'], [coach('B', '2023-24', '2023-24')], {
        with: [{ name: 'Kyle Erha' }],
      }),
      [{ text: 'C', gray: '' }, gray('Kyle Erha stays')],
      [{ text: 'B', gray: '2023-24' }],
    ],
    [
      coachingChange('2024-25', ['D'], [], {
        with: [{ name: 'Kathi Quinn' }],
        missingSeasons: 5,
      }),
      [{ text: 'D', gray: '' }],
      [
        gray('Joins Kathi Quinn'),
        gray('5 seasons between with no coach in our data'),
      ],
    ],
    [
      coachingChange('2026-27', ['E'], [], {
        with: [{ name: 'David Chadbourne', onLeave: true }],
      }),
      [{ text: 'E', gray: '' }],
      [gray('Joins David Chadbourne, who is on leave')],
    ],
  ]) {
    assert.deepEqual(coaching.cells(change), {
      new: newLines,
      previous: previousLines,
    });
  }
  // The page ignores this field of a new coach.
  const late = coachingChange(
    '2026-27',
    [],
    [coach('F', '2024-25', '2025-26')]
  );
  late.new = [{ name: 'G', sinceAtLeast: true }];
  assert.deepEqual(coaching.cells(late).new, [{ text: 'G', gray: '' }]);
});

test('Coaching: a search matches the start of words in the school or one coach', () => {
  const change = (name, previous = 'Pat Doe', rest = {}) =>
    coachingChange(
      '2026-27',
      [name],
      [coach(previous, '2025-26', '2025-26')],
      rest
    );
  for (const [query, school, row, expected] of [
    ['hope', 'Hope', change('A B'), true],
    ['hope', 'Johns Hopkins', change('A B'), false],
    ['kins', 'Johns Hopkins', change('A B'), false],
    ['hope', 'Alma', change('Ann Hopewell'), true],
    ['obrien', 'Alma', change('Matt O\u0027Brien'), true],
    ['obrien', 'Alma', change('Matt O\u2019Brien'), true],
    ['O\u2019Brien', 'Alma', change('Matt O\u0027Brien'), true],
    ['jesus', 'Alma', change('Jes\u00fas Ruiz'), true],
    ['jj', 'Alma', change('J.J. Smith'), true],
    ['st. joseph', 'St. Joseph\u0027s (ME)', change('A B'), true],
    ['doe', 'Alma', change('A B'), true],
    [
      'quinn',
      'Alma',
      change('A B', 'C D', { with: [{ name: 'K Quinn' }] }),
      true,
    ],
    ['quinn', 'Alma', change('A B'), false],
    ['ann doe', 'Alma', change('Ann Lee', 'Pat Doe'), false],
    ['lee ann', 'Alma', change('Ann Lee', 'Pat Doe'), true],
  ]) {
    assert.equal(
      coaching.matches(query, school, row),
      expected,
      `${query}: ${school}, ${row.new[0].name}`
    );
  }
});

test('Coaching: the sections of a season and of a search', () => {
  const previous = [coach('Pat Doe', '2020-21', '2021-22')];
  const change = (season, name) => coachingChange(season, [name], previous);
  const file = {
    sports: {
      wbb: {
        'UW-Stout': [change('2026-27', 'A One')],
        elms: [change('2026-27', 'B Two'), change('2023-24', 'C Three')],
        Hope: [change('2026-27', 'D Four'), change('2024-25', 'E Five')],
      },
      bsb: { Hope: [change('2026-27', 'F Six')] },
      fb: { Hope: [change('2022-23', 'G Seven')] },
    },
  };
  const names = {
    wbb: 'Women\u0027s Basketball',
    bsb: 'Baseball',
    fb: 'Football',
  };
  const short = values =>
    coaching
      .sections(file, names, {
        season: '2026-27',
        sport: '',
        query: '',
        ...values,
      })
      .map(({ name, count, rows }) => [
        name,
        count,
        rows.map(r => `${r.school} ${r.change.season}`),
      ]);
  const season = [
    ['Baseball', 1, ['Hope 2026-27']],
    [
      'Women\u0027s Basketball',
      3,
      ['elms 2026-27', 'Hope 2026-27', 'UW-Stout 2026-27'],
    ],
  ];
  assert.deepEqual(short({}), season);
  // One letter is no search.
  assert.deepEqual(short({ query: 'h.' }), season);
  assert.deepEqual(short({ sport: 'bsb' }), season.slice(0, 1));
  assert.deepEqual(short({ sport: 'fb' }), []);
  assert.deepEqual(short({ sport: 'wbb', query: 'doe' }), [
    [
      'Women\u0027s Basketball',
      5,
      [
        'elms 2026-27',
        'Hope 2026-27',
        'UW-Stout 2026-27',
        'Hope 2024-25',
        'elms 2023-24',
      ],
    ],
  ]);
  assert.deepEqual(
    short({ query: 'hope' }).map(([name, count]) => [name, count]),
    [
      ['Baseball', 1],
      ['Football', 1],
      ['Women\u0027s Basketball', 2],
    ]
  );
});
