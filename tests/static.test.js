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
const { sportPages } = require('../lib/sport-pages');
const { baseCode } = require('../lib/sports');
const {
  TABLES,
  seasonYear,
  seasonNote,
  seasonDescription,
} = require('../lib/season-year');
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

test('the menu has Transfers just before Distances, hidden without the preview switch', () => {
  const items =
    /<li data-preview hidden>\s*<a href="\/?transfers\.html">Transfers<\/a>\s*<\/li>\s*<li>\s*<a href="\/?distances\.html"/g;
  const bad = [...pageKeys, ...reports.map(r => `reports/${r.slice(0, -5)}`)]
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
const statedOn = (code, root) =>
  ['teamRatings', 'seasonSimulations', 'strengthOfSchedule'].map(table => {
    const page = pageOf(
      code,
      code === 'wbb' && table === 'teamRatings' ? 'efficiencyMargin' : table
    );
    return [seasonYear(page, root), seasonNote(page, root)];
  });
const sameYear = year => ({
  teamRatings: year,
  seasonSimulations: year,
  strengthOfSchedule: year,
});

test('season: before the first result, the ratings have the year of last season', t => {
  const rated = [{ 'Run Rating': 1 }];
  const years = { ...sameYear('2027'), teamRatings: '2026' };
  const start = 'The 2027 season has no Division III results yet.';
  assert.deepEqual(statedOn('bsb', seasonSite(t, 'bsb', years, rated)), [
    ['2026', `${start} These are the final 2026 ratings.`],
    ['2027', `${start} The simulations start from the 2026 ratings.`],
    [
      '2027',
      `${start} The opponents are from the 2027 schedule, and their ratings are from 2026. An opponent with no 2026 rating counts as an average team.`,
    ],
  ]);
  const tennis = { ...sameYear('2027-28'), teamRatings: '2026-27' };
  assert.deepEqual(statedOn('mten', seasonSite(t, 'mten', tennis, rated))[0], [
    '2026-27',
    'The 2027-28 season has no Division III results yet. These are the final 2026-27 ratings.',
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
  const start = 'The 2027-28 season has no Division III results yet.';
  for (const code of ['wbb', 'mbb']) {
    const root = seasonSite(t, code, sameYear('2027-28'), rated);
    assert.deepEqual(statedOn(code, root), [
      [
        '2027-28 Preseason',
        `${start} These ratings are a preseason projection.`,
      ],
      [
        '2027-28',
        `${start} The simulations start from a preseason projection.`,
      ],
      [
        '2027-28',
        `${start} The ratings of the opponents are a preseason projection.`,
      ],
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
      return [seasonYear(page, root), seasonNote(page, root)];
    });
  const four = pair => Object.keys(old).map(() => pair);
  const none = four([
    '2026-27',
    'The 2027-28 season has no Division III results yet. This table has the final 2026-27 results.',
  ]);
  const site = (code, years, Record) =>
    seasonSite(t, code, years, [{ Record, AdjEM: 1 }]);
  const next = sameYear('2027-28');
  assert.deepEqual(read('wbb', site('wbb', { ...old, ...next }, '0-0')), none);
  const last = { ...old, ...next, teamRatings: '2026-27' };
  assert.deepEqual(read('mten', site('mten', last, '9-1')), none);
  // The season has results, but the table does not have them.
  assert.deepEqual(
    read('wbb', site('wbb', { ...old, ...next }, '1-0')),
    four([
      '2026-27',
      'This table has the 2026-27 results. The 2027-28 table is not available yet.',
    ])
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
  const carry = 'Last season\u0027s rating counts less after each new result.';
  assert.ok(page.description.endsWith(` ${carry}`));
  const rated = [{ 'Run Rating': 1 }];
  const last = { ...sameYear('2027'), teamRatings: '2026' };
  assert.equal(
    seasonDescription(page, seasonSite(t, 'bsb', last, rated)),
    'The D3 Stat Lab rates each D3 baseball team from its scores, adjusted for opponents and home advantage.'
  );
  for (const years of [sameYear('2027'), undefined]) {
    assert.equal(
      seasonDescription(page, seasonSite(t, 'bsb', years, rated)),
      page.description
    );
  }
  for (const code of Object.keys(sportNames)) {
    const file = code === 'wbb' ? 'efficiency_margin' : `${code}/team_ratings`;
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
  assert.equal(
    noteOf('mten-last', 'npi'),
    'The NCAA did not use the NPI for tennis in 2025-26. These values are from the 2025-26 matches and the NCAA\u0027s 2026-27 rules.'
  );
  assert.equal(noteOf('mten-last', 'currentSeasonRankings'), undefined);
  assert.equal(noteOf('mten', 'npi'), undefined);
  // The NCAA uses the NPI from 2026-27.
  assert.equal(
    noteOf('mten-last', 'npi', site({ ...years, npi: '2026-27' })),
    undefined
  );
  const { npi, efficiency_margin } = config;
  const pages = sportPages({ npi, efficiency_margin }, root);
  const ratings = pages['mten-last/team_ratings'];
  assert.match(ratings.description, /Last season\u0027s rating counts less/);
  assert.doesNotMatch(
    seasonDescription(ratings, root),
    /Last season\u0027s rating/
  );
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
      seasonNote(pageOf('mten', table), root)
    );
  assert.deepEqual(notes(site({})), [
    'The 2027-28 season has no Division III results yet. The opponents are from the 2027-28 schedule, and their ratings are from 2026-27. An opponent with no 2026-27 rating counts as an average team.',
    'The 2027-28 season has no Division III results yet. The simulations start from the 2026-27 ratings.',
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
    ['2026', 'No 2026 games are left to simulate.'],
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
    [
      '2026',
      'These are the final 2026 ratings. The 2027 ratings are not available yet.',
    ],
    ['2027', undefined],
    ['2027', undefined],
  ]);
  assert.equal(
    seasonNote(pageOf('mvb', 'currentSeasonRankings'), root),
    'This table has the 2026 results. The 2027 table is not available yet.'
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

test('each sport with simulations has a hidden page with its own name and data', () => {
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
    'The ratings are a blend of the preseason projection and this season\u0027s games until a team has played 8 games this season.'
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
const assertHidden = (html, page, name) => {
  assert.ok(hasTitle(html, `${name} `), name);
  assert.match(html, /name="robots" content="noindex, nofollow"/, name);
  assert.ok(html.includes(`location.replace('/${page}')`), name);
};

// For each sport: the at-large bids of the 2026-27 NCAA Tournament, the NPI where the
// quality win bonus starts, and the bonus for a win over a 60.00 team, from the NCAA's list
// of dials.
const NPI_FACTS = {
  mbb: [22, '53.00', '4.67'],
  mih: [4, '53.00', '3.50'],
  wih: [6, '53.00', '3.50'],
  bsb: [23, '53.50', '4.55'],
  sb: [22, '54.00', '3.00'],
  mlax: [14, '52.00', '4.00'],
  wlax: [17, '57.00', '1.50'],
  mvb: [8, '54.00', '3.00'],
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
  assert.ok(text.includes(`D3 ${name.toLowerCase()} teams`), name);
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

test('NPI: a hidden page for each sport with a result, with its own bids and rules', () => {
  const womens = tableColumns(readPage('npi.html'));
  assert.equal(womens.length, 17);
  for (const entry of assertBuilt('npi', 'npi')) {
    const { code, name, years, sport } = entry;
    const html = readPage(`${code}/npi.html`);
    assertHidden(html, 'npi.html', name);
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
      page.legend['Qual Games'].includes(
        'A tie is half a win and half a loss.'
      ),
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
  const text = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'sport-text.json'), 'utf8')
  );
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
  const got = Object.fromEntries(
    Object.entries(sportPages({ npi, strength_of_schedule }, root)).map(
      ([key, { description, legend }]) => [key, { description, ...legend }]
    )
  );
  assert.deepEqual(got, text);
});

test('Strength of Schedule: a hidden page for each sport, with its own rating', () => {
  for (const { code, name, sport } of assertBuilt(
    'strengthOfSchedule',
    'strength_of_schedule'
  )) {
    const base = sport || code;
    const html = readPage(`${code}/strength_of_schedule.html`);
    assertHidden(html, 'strength_of_schedule.html', name);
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
  // The released page changes its text only while the preview switch is on.
  assert.match(
    headerOf(readPage('strength_of_schedule.html')),
    /from the Efficiency Margin page\./
  );
});

const RANKINGS = {
  currentSeasonRankings: 'current_season_rankings',
  conferenceRankings: 'conference_rankings',
  compositeRankings: 'composite_rankings',
};
for (const [field, page] of Object.entries(RANKINGS)) {
  test(`${config[page].title}: a hidden page for each sport, with the columns of its data`, () => {
    for (const { code, name, sport } of assertBuilt(field, page)) {
      const html = readPage(`${code}/${page}.html`);
      assertHidden(html, `${page}.html`, name);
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
  const text = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'rankings-text.json'), 'utf8')
  );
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
  const got = Object.fromEntries(
    Object.entries(sportPages(pages, root)).map(
      ([key, { description, legend }]) => [key, { description, ...legend }]
    )
  );
  assert.deepEqual(got, text);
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
    // Each page says where its field comes from.
    const source = {
      bracket_builder: 'that the season simulations project',
      ryan: 'projected from the season simulations',
    }[page];
    assert.ok(html.includes(source), page);
  }
});

test('Bracket Builder: each sport has its own season and final site', () => {
  const sites = {
    bracket_builder:
      'The 2027 semifinals and final are at the Alliant Energy PowerHouse in Cedar Rapids, Iowa, March 18-20, 2027.',
    'mbb/bracket_builder':
      'The 2027 semifinals and final are at the UPMC Cooper Fieldhouse in Pittsburgh, Pennsylvania, March 19-21, 2027.',
  };
  for (const [page, site] of Object.entries(sites)) {
    const { season } = data(page);
    const html = fs
      .readFileSync(path.join(ROOT, `${page}.html`), 'utf8')
      .replace(/\s+/g, ' ');
    // A new field does not have the site of last season's final.
    assert.equal(html.includes(site), season === '2027', page);
    assert.ok(html.includes(`>${season - 1}-${season.slice(-2)}</span>`), page);
  }
});

test('Bracket Builder: each sport of the dropdown has a page with the size and byes of its field', () => {
  const { sportPages } = require('../lib/sport-pages');
  const pages = sportPages(config, ROOT);
  const sports = data('sports').flatMap(({ sports: list }) => list);
  const listed = sports.filter(s => s.bracketTeams && s.code !== 'wbb');
  assert.ok(listed.length >= 5);
  const formats = {
    mbb: undefined,
    mih: 'games',
    wih: 'games',
    mten: 'sites',
    wten: 'sites',
  };
  // The NCAA manual of men's ice hockey has no rule on conference opponents.
  const rules = { mbb: true, mih: false, wih: true, mten: true, wten: true };
  for (const { code, bracketTeams } of listed) {
    const page = pages[`${code}/bracket_builder`];
    assert.equal(page.bracketFormat, formats[code], code);
    const html = fs
      .readFileSync(path.join(ROOT, `${code}/bracket_builder.html`), 'utf8')
      .replace(/\s+/g, ' ');
    assert.ok(html.includes(`field of ${bracketTeams}`), code);
    assert.ok(html.includes(`<h3>Field of ${bracketTeams}</h3>`), code);
    assert.doesNotMatch(html, /{{|{size}|undefined/, code);
    const field = data(`${code}/bracket_builder`);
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
  const notes = [
    ['games', 13, 'The top three seeds have byes.'],
    ['games', 14, 'The top two seeds have byes.'],
    ['games', 15, 'The top seed has a bye.'],
    ['games', 16, ''],
    ['sites', 44, 'Seed lines 12 to 16 are byes.'],
    [
      'sites',
      49,
      'Seed lines 14 to 16 are byes. Seed line 13 has one team and three byes.',
    ],
    [
      'sites',
      59,
      'Seed line 16 is a bye. Seed line 15 has three teams and one bye.',
    ],
    ['sites', 64, ''],
  ];
  for (const [format, size, text] of notes) {
    assert.equal(byeNote(format, size), text);
  }
});

test('Bracket Builder is a hidden menu item of every page, and no page links to ryan.html', () => {
  const bad = [];
  const item =
    /<li data-preview hidden>\s*<a href="\/?bracket_builder\.html">Bracket Builder<\/a>\s*<\/li>/;
  for (const f of [
    ...pageKeys.map(k => `${k}.html`),
    ...reports.map(r => `reports/${r}`),
  ]) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    if (!item.test(html)) {
      bad.push(`${f}: no hidden menu item`);
    }
    const links = [
      ...html.matchAll(/<li[^>]*>\s*<a href="\/?([a-z_]+)\.html/g),
    ];
    const names = links.map(m => m[1]);
    if (names[names.indexOf('bracket_builder') - 1] !== 'distances') {
      bad.push(`${f}: Bracket Builder is not after Distances`);
    }
    // The item is the only link, so a visitor without the preview sees none. The page of
    // another sport also sends that visitor to the women's page.
    const rest = html
      .replace(item, '')
      .replace(/location\.replace\('\/bracket_builder\.html'\)/, '');
    if (rest.includes('bracket_builder.html')) {
      bad.push(`${f}: another link to bracket_builder.html`);
    }
    if (/\bryan(\.html|["'#?])/.test(html)) {
      bad.push(`${f}: a link to ryan.html`);
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(config.bracket_builder.noIndex);
});
