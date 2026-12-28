const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {
  ROOT,
  config,
  pageKeys,
  tablePages,
  reports,
  data,
  allSports,
  isolate,
} = require('./helpers');
const all = [
  ...pageKeys.map(k => `${k}.html`),
  ...reports.map(r => `reports/${r}`),
];
const SIZES = {
  desktop: { width: 1280, height: 900 },
  phone: { width: 390, height: 844 },
};
const openPage = async (page, url) => {
  const key = url.replace('.html', '');
  await page.goto(url, { waitUntil: 'load' });
  if (config[key]?.dataSource) {
    await page.locator('#statsTable.is-loaded').waitFor();
  }
};

for (const [size, viewport] of Object.entries(SIZES)) {
  for (const url of all) {
    test(`${url} ${size}: loads clean and does not scroll sideways`, async ({
      page,
    }) => {
      const problems = await isolate(page);
      await page.setViewportSize(viewport);
      await openPage(page, url);
      await page.waitForLoadState('networkidle');
      expect(problems).toEqual([]);
      expect(
        (await page.locator('main').first().innerText()).trim().length
      ).toBeGreaterThan(20);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth
        )
      ).toBeLessThanOrEqual(0);
    });
  }
}

for (const key of tablePages) {
  test.describe(key, () => {
    const p = config[key],
      rows = data(p.dataSource);
    test.beforeEach(async ({ page }) => {
      await isolate(page);
      await openPage(page, `${key}.html`);
    });
    const visible = page =>
      page
        .locator('#statsTable tbody tr')
        .evaluateAll(trs =>
          trs.filter(t => t.style.display !== 'none').map(t => +t.dataset.index)
        );

    test('shows every row and value of its data', async ({ page }) => {
      const got = await page
        .locator('#statsTable tbody tr')
        .evaluateAll(trs =>
          trs.map(t => [...t.cells].map(c => c.dataset.sort ?? ''))
        );
      const want = rows.map(r =>
        p.columns.map(c => {
          const v = r[p.columnMappings[c]];
          return v === null || v === undefined ? '' : String(v);
        })
      );
      expect(got).toEqual(want);
      expect(await page.locator('#statsTable tbody').innerText()).not.toMatch(
        /undefined|NaN|\[object|#DIV|#N\/A/
      );
    });
    test('search and conference filter keep the right rows', async ({
      page,
    }) => {
      const first = p.columnMappings[p.columns[0]];
      const fields = p.searchColumns || [first];
      // A page with a season dropdown opens with the first season.
      const season = rows[0].Season;
      const term = String(rows[5][first]).slice(0, 4).toLowerCase();
      await page.fill('#teamSearch', term);
      expect(await visible(page)).toEqual(
        rows.flatMap((r, i) =>
          r.Season === season &&
          fields.some(f => (r[f] ?? '').toLowerCase().includes(term))
            ? [i]
            : []
        )
      );
      await page.fill('#teamSearch', 'zzzz');
      await expect(page.locator('.no-results')).toBeVisible();
      await page.fill('#teamSearch', '');
      if (p.selects) {
        await expect(page.locator('#conferenceFilter')).toHaveCount(0);
        return;
      }
      const conf = rows[5].Conf;
      await page.selectOption('#conferenceFilter', conf);
      expect(await visible(page)).toEqual(
        rows.flatMap((r, i) => (r.Conf === conf ? [i] : []))
      );
    });
    test('sorts every numeric column both ways', async ({ page }) => {
      const num = v => {
        const s = String(v ?? '').trim();
        if (s === '' || s === '-' || s.startsWith('#')) {
          return null;
        }
        const a = s.match(/^\((.+)\)$/);
        const n = Number((a ? '-' + a[1] : s).replace(/[,%]/g, ''));
        return Number.isNaN(n) ? undefined : n;
      };
      const sorted = [];
      for (const [i, c] of p.columns.entries()) {
        const raw = rows.map(r => r[p.columnMappings[c]]);
        const vals = raw.map(num);
        const isBlank = v => (v ?? '') === '';
        if (
          vals.includes(undefined) ||
          raw.every(isBlank) ||
          raw.some((v, j) => vals[j] === null && !isBlank(v))
        ) {
          continue;
        }
        sorted.push(c);
        const th = page.locator('#statsTable th').nth(i);
        for (const dir of [1, -1]) {
          await th.click();
          const got = (
            await page
              .locator(`#statsTable tbody tr td:nth-child(${i + 1})`)
              .evaluateAll(t => t.map(x => x.dataset.sort))
          ).map(num);
          // A blank cell is last in both directions.
          expect(got, `${c} ${dir}`).toEqual([
            ...vals.filter(v => v !== null).sort((a, b) => dir * (a - b)),
            ...vals.filter(v => v === null),
          ]);
        }
      }
      // Every column of the publishing tracker has text or blanks. Some sports have
      // only a rating and its rank.
      const least = p.columns.length <= 5 ? 2 : 3;
      expect(sorted.length).toBeGreaterThanOrEqual(
        key === 'publishing_tracker' ? 0 : least
      );
    });
  });
}

test('distances: gives the saved distance for a pair', async ({ page }) => {
  await isolate(page);
  await page.goto('distances.html');
  const d = data('distances');
  const [k, v] = Object.entries(d.distances)[100];
  const [a, b] = k.split('|');
  await expect(page.locator('#school-a')).toBeEnabled();
  await page.selectOption('#school-a', b);
  await page.selectOption('#school-b', a);
  await page.click('#calculate-btn');
  await expect(page.locator('#distance-value')).toHaveText(
    v.miles.toLocaleString('en-US')
  );
});
test('ryan: a team shows nearby teams', async ({ page }) => {
  await isolate(page);
  await page.goto('ryan.html');
  await expect(page.locator('#ryan-team-select')).toBeEnabled();
  await page.selectOption('#ryan-team-select', { index: 1 });
  await expect(page.locator('#ryan-results')).toBeVisible();
});
for (const url of ['index.html', 'npi.html', 'reports/bubble_watch.html']) {
  for (const how of ['the X', 'a tap outside']) {
    test(`phone menu: ${how} closes it on ${url}`, async ({ page }) => {
      await isolate(page);
      await page.setViewportSize(SIZES.phone);
      await page.goto(url);
      await page.click('#menuToggle');
      await expect(page.locator('#navMenu')).toHaveClass(/active/);
      await expect
        .poll(() =>
          page.locator('#navMenu').evaluate(e => e.getBoundingClientRect().left)
        )
        .toBe(90);
      if (how === 'the X') {
        await page.click('#menuClose');
      } else {
        await page.mouse.click(40, 400);
      }
      await expect(page.locator('#navMenu')).not.toHaveClass(/active/);
      await expect(page).toHaveURL(new RegExp(url));
    });
  }
}

// The size of each NCAA tournament in 2026-27 and its automatic bids. The other
// columns are the ones that women's basketball does not have.
const SIMULATIONS = {
  wbb: [64, 43, []],
  bsb: [64, 41, []],
  fb: [40, 29, ['Bye%']],
  fh: [28, 18, ['Bye%']],
  mbb: [64, 42, []],
  mih: [14, 10, ['MedT', 'Bye%']],
  mlax: [40, 26, ['Bye%']],
  msoc: [64, 42, ['MedT']],
  mten: [44, 35, ['Bye%']],
  mvb: [21, 16, ['Bye%']],
  sb: [64, 42, []],
  wih: [13, 9, ['MedT', 'Bye%']],
  wlax: [47, 30, ['Bye%']],
  wsoc: [64, 43, ['MedT']],
  wten: [49, 37, ['Bye%']],
  wvb: [64, 43, []],
};
const simulations = code =>
  code === 'wbb'
    ? 'season_simulations.html'
    : `${code}/season_simulations.html`;
for (const [code, [size, automatic, extra]] of Object.entries(SIMULATIONS)) {
  test(`simulations of ${code}: the bids fill its tournament, and it has its own columns`, async ({
    page,
  }) => {
    await isolate(page);
    await openPage(page, simulations(code));
    await expect(page.locator('#conferenceBidsTable tfoot td')).toHaveText([
      '',
      automatic.toFixed(2),
      (size - automatic).toFixed(2),
      size.toFixed(2),
      '',
    ]);
    const teams = data(
      code === 'wbb' ? 'seasonSimulations' : `${code}/seasonSimulations`
    ).map(t => t.Team);
    expect(
      await page
        .locator('#statsTable tbody td:first-child')
        .evaluateAll(cells => cells.map(c => c.dataset.sort))
    ).toEqual(teams);
    const columns = (
      await page.locator('#statsTable thead th').allInnerTexts()
    ).map(t => t.trim());
    expect(columns.filter(c => ['MedT', 'Bye%'].includes(c))).toEqual(extra);
    expect(columns.length).toBe(18 + extra.length);
    if (extra.includes('Bye%')) {
      const byes = await page
        .locator(
          `#statsTable tbody td:nth-child(${columns.indexOf('Bye%') + 1})`
        )
        .allInnerTexts();
      expect(byes.filter(t => !/^(<1%|>99%|\d+%)$/.test(t.trim()))).toEqual([]);
    }
    const legend = await page.locator('.legend-item strong').allInnerTexts();
    expect(legend).toEqual(columns.filter(c => !['Team', 'Conf'].includes(c)));
  });
}

for (const [size, viewport] of Object.entries(SIZES)) {
  test(`first visit ${size}: women\u0027s basketball, and the dropdown moves nothing`, async ({
    page,
  }) => {
    const problems = await isolate(page);
    await page.setViewportSize(viewport);
    let release;
    const wait = new Promise(done => (release = done));
    await page.route('**/data-encoded/sports.json', async r => {
      await wait;
      await r.continue();
    });
    for (const name of [
      'season_simulations',
      'npi',
      'strength_of_schedule',
      'current_season_rankings',
      'conference_rankings',
      'composite_rankings',
      'team_ratings',
    ]) {
      await page.goto('contact.html');
      if (size === 'phone') {
        await page.locator('#menuToggle').click();
      }
      await page.locator(`#navMenu a[href$="${name}.html"]`).click();
      await expect(page).toHaveURL(new RegExp(`:\\d+/${name}\\.html$`));
      await expect(page.locator('.page-sport')).toHaveText(
        'Women\u0027s Basketball'
      );
      await page.locator('#statsTable.is-loaded').waitFor();
      const select = page.locator('#sportSelect');
      const places = () =>
        page.evaluate(() =>
          ['#sportSelect', 'main > header', '#statsTable'].map(s => {
            const { x, y, width, height } = document
              .querySelector(s)
              .getBoundingClientRect();
            return [s, x, y, width, height];
          })
        );
      if (name === 'season_simulations') {
        await expect(select.locator('option')).toHaveText([
          'Women\u0027s Basketball',
        ]);
        const before = await places();
        release();
        await hasList(select);
        expect(await places()).toEqual(before);
      }
      await hasList(select);
      await expect(select).toHaveValue('wbb');
    }
    expect(problems).toEqual([]);
  });
}

test('sport dropdown: lists every sport by season and remembers the last one', async ({
  page,
}) => {
  const problems = await isolate(page);
  const select = page.getByRole('combobox', { name: 'Sport' });
  const heading = page.locator('.page-sport');
  const menuLink = page
    .locator('#navMenu a')
    .getByText('Season Simulations', { exact: true });
  await page.goto('distances.html');
  await expect(page.locator('#sportSelect')).toHaveCount(0);
  await menuLink.click();
  await expect(heading).toHaveText('Women\u0027s Basketball');
  await expect(select).toHaveValue('wbb');
  await hasList(select);
  // Another test checks which year each heading and sport has.
  expect(
    await select.evaluate(s => {
      const noYear = text =>
        text.replace(/ 20\d\d(-\d\d)?( \((final|in progress)\))?$/, '');
      return [...s.children].map(g => ({
        season: noYear(g.label),
        sports: [...g.children].map(o => ({
          code: o.value,
          name: noYear(o.text),
        })),
      }));
    })
  ).toEqual(
    data('sports').map(({ season, sports }) => ({
      season,
      sports: sports.map(({ code, name }) => ({ code, name })),
    }))
  );

  await select.selectOption({ label: 'Men\u0027s Basketball' });
  await expect(page).toHaveURL(/\/mbb\/season_simulations\.html$/);
  await expect(heading).toHaveText('Men\u0027s Basketball');
  await expect(select).toHaveValue('mbb');
  await hasList(select);
  await expect(menuLink).toHaveClass(/active/);
  // The menu of another page goes to the last sport.
  await page.goto('npi.html');
  await expect(menuLink).toHaveAttribute(
    'href',
    '/mbb/season_simulations.html'
  );
  // A link opens the sport that it names.
  await page.goto('wsoc/season_simulations.html');
  await expect(heading).toHaveText('Women\u0027s Soccer');
  await expect(select).toHaveValue('wsoc');
  await hasList(select);
  await page.goto('season_simulations.html');
  await expect(heading).toHaveText('Women\u0027s Basketball');
  await expect(select).toHaveValue('wbb');

  // The Back button restores a page with the choice that left it, and sends
  // pageshow. The dropdown then has the sport of the page again.
  await hasList(select);
  await page.evaluate(k => {
    document.getElementById('sportSelect').value = 'fb';
    localStorage.setItem(k, 'fb');
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true })
    );
  }, LAST);
  await expect(select).toHaveValue('wbb');
  await expect(menuLink).toHaveAttribute(
    'href',
    /^\/?season_simulations\.html$/
  );
  expect(problems).toEqual([]);
});

const womens = /127\.0\.0\.1:\d+\/season_simulations\.html$/;
const sendList = (page, list) =>
  page.route('**/data-encoded/sports.json', r => r.fulfill({ json: list }));
const LAST = 'd3statlab-sport-season_simulations';

test('sport dropdown: every kind of link opens the last sport, and a bad code does not', async ({
  page,
}) => {
  await isolate(page);
  await page.goto('npi.html');
  await page.evaluate(k => localStorage.setItem(k, 'mbb'), LAST);
  for (const url of [
    'index.html',
    'reports/index.html',
    'reports/bubble_watch.html',
  ]) {
    await page.goto(url);
    await expect(
      page.locator('a[href="/mbb/season_simulations.html"]')
    ).toHaveCount(url === 'index.html' ? 2 : 1);
    await expect(page.locator('a[href="season_simulations.html"]')).toHaveCount(
      0
    );
  }
  await page.evaluate(k => localStorage.setItem(k, '/example.com/x'), LAST);
  await page.goto('npi.html');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#navMenu a[href*="example"]')).toHaveCount(0);
});

// The dropdown starts with the sport of the page as its only choice.
const hasList = select => expect(select.locator('option')).not.toHaveCount(1);
// Open the command palette on a page, after the page has its sport list.
async function openPalette(page, url) {
  await isolate(page);
  await openPage(page, url);
  if (await page.locator('#sportSelect').count()) {
    await hasList(page.locator('#sportSelect'));
  }
  await page.keyboard.press('ControlOrMeta+k');
}
const paletteItem = (page, title) =>
  page
    .locator('.command-palette-item')
    .filter({ has: page.getByText(title, { exact: true }) });
const address = path => new RegExp(`127\\.0\\.0\\.1:\\d+${path}$`);

for (const [from, title, to] of [
  // A page with sports opens for the sport of this page.
  [
    'mbb/season_simulations.html',
    'Composite Rankings',
    '/mbb/composite_rankings\\.html',
  ],
  ['composite_rankings.html', 'NPI', '/npi\\.html'],
  // Last season of tennis has its own folder.
  [
    'mten-last/npi.html',
    'Composite Rankings',
    '/mten-last/composite_rankings\\.html',
  ],
  // A page without sports has one address.
  ['mbb/season_simulations.html', 'Distances', '/distances\\.html'],
  ['sb/npi.html', 'Home', '/'],
  // Men's tennis has no Transfers page.
  ['mten/npi.html', 'Transfers', '/transfers\\.html'],
  // Last season has no simulations.
  ['mten-last/npi.html', 'Season Simulations', '/season_simulations\\.html'],
]) {
  test(`palette: ${title} from ${from}`, async ({ page }) => {
    await openPalette(page, from);
    await paletteItem(page, title).click();
    await expect(page).toHaveURL(address(to));
  });
}

test('palette: a page without a sport opens the sport that the visitor saw last', async ({
  page,
}) => {
  await isolate(page);
  await page.goto('contact.html');
  await page.evaluate(() => localStorage.setItem('d3statlab-sport-npi', 'sb'));
  await page.keyboard.press('ControlOrMeta+k');
  await paletteItem(page, 'NPI').click();
  await expect(page).toHaveURL(address('/sb/npi\\.html'));
});

test('palette: the number keys do nothing in Switch Sport', async ({
  page,
}) => {
  await openPalette(page, 'mbb/npi.html');
  // The second 2 comes before the first one opens the list.
  await page.keyboard.press('2');
  await page.keyboard.press('2');
  await expect(page.locator('.command-palette-section').first()).toBeVisible();
  await page.keyboard.press('3');
  await page.waitForTimeout(400);
  await expect(page).toHaveURL(address('/mbb/npi\\.html'));
});

test('palette: Switch Sport lists each sport by season', async ({ page }) => {
  await openPalette(page, 'mbb/conference_rankings.html');
  await paletteItem(page, 'Switch Sport').click();
  const seasons = data('sports');
  await expect(page.locator('.command-palette-section')).toHaveText(
    seasons.map(s => s.season)
  );
  await expect(page.locator('.command-palette-item-title')).toHaveText(
    seasons.flatMap(s => s.sports.map(sport => sport.name))
  );
  // Escape returns to the first list, and a second Escape closes the palette.
  await page.keyboard.press('Escape');
  await expect(paletteItem(page, 'Search Team')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.command-palette.active')).toHaveCount(0);
});

for (const [from, code, to] of [
  ['mbb/conference_rankings.html', 'sb', '/sb/conference_rankings\\.html'],
  ['sb/npi.html', 'wbb', '/npi\\.html'],
  // Men's tennis has no Transfers page, so its NPI page opens.
  ['mbb/transfers.html', 'mten', '/mten/npi\\.html'],
  // A page without sports
  ['contact.html', 'bsb', '/bsb/npi\\.html'],
  ['mten-last/npi.html', 'mten', '/mten/npi\\.html'],
]) {
  const sport = allSports().find(s => s.code === code).name;
  test(`palette: Switch Sport opens ${sport} from ${from}`, async ({
    page,
  }) => {
    await openPalette(page, from);
    await paletteItem(page, 'Switch Sport').click();
    await paletteItem(page, sport).click();
    await expect(page).toHaveURL(address(to));
  });
}

// Search Team
const searchTeam = async (page, url, name) => {
  await openPalette(page, url);
  await paletteItem(page, 'Search Team').click();
  await page.fill('.team-search-input', name);
  await paletteItem(page, name).click();
};
const summary = page => page.locator('.team-summary-modal.active');
// The value beside a label in the summary
const summaryValue = (page, label) =>
  summary(page)
    .locator('.team-summary-stat')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('.team-summary-stat-value');
const sportsNow = allSports().filter(s => !s.sport);
const tableOf = (code, table) =>
  data(code === 'wbb' ? table : `${code}/${table}`);

test('Search Team: the summary has the numbers of each sport of the school', async ({
  page,
}) => {
  const name = 'Hope';
  const codes = Object.keys(data('schools').find(s => s.name === name).sports);
  const mine = sportsNow.filter(s => codes.includes(s.code));
  expect(mine.length).toBeGreaterThan(10);
  await searchTeam(page, 'mbb/npi.html', name);
  const select = summary(page).getByLabel('Sport');
  await expect(select).toHaveValue('mbb');
  await expect(select.locator('option')).toHaveText(mine.map(s => s.name));
  for (const { code, years } of mine) {
    await select.selectOption(code);
    const simulated = tableOf(code, 'seasonSimulations').find(
      r => r.Team === name
    );
    await expect(
      summary(page).getByText(`Season simulations ${years.seasonSimulations}`, {
        exact: true,
      })
    ).toBeVisible();
    await expect(summaryValue(page, 'Median wins')).toHaveText(
      String(simulated.MedW)
    );
    const npi = tableOf(code, 'npi').find(r => r.Team === name);
    if (npi) {
      await expect(summaryValue(page, 'NPI value')).toHaveText(
        npi['NPI Value'].toFixed(3)
      );
    }
    if (tableOf(code, 'currentSeasonRankings').some(r => r.Team === name)) {
      const folder = code === 'wbb' ? '' : `${code}/`;
      const [, wins] = config[`${folder}current_season_rankings`].columns
        .join()
        .match(/TOP (\d+) W/);
      await expect(summaryValue(page, `Top ${wins} wins`)).toBeVisible();
    }
    const { Conf } = simulated;
    await expect(summary(page).locator('.team-summary-title')).toContainText(
      `${name} [${Conf}`
    );
    await expect(summary(page)).not.toContainText(/undefined|NaN|null/);
  }
});

for (const [from, name, code] of [
  // Agnes Scott has no football.
  ['fb/npi.html', 'Agnes Scott', 'wbb'],
  // Last season of men's tennis
  ['mten-last/npi.html', 'Hope', 'mten'],
  // A page without sports
  ['contact.html', 'Hope', 'wbb'],
]) {
  test(`Search Team: ${name} from ${from} opens in ${code}`, async ({
    page,
  }) => {
    await searchTeam(page, from, name);
    await expect(summary(page).getByLabel('Sport')).toHaveValue(code);
    await expect(summaryValue(page, 'Median wins')).toBeVisible();
  });
}

// Safari can draw an svg with no width in the CSS at 0 by 0. With display none, the
// computed width of such an svg is "auto" in each browser.
test('palette and Search Team: each icon has a width', async ({ page }) => {
  await searchTeam(page, 'index.html', 'Hope');
  await expect(summary(page)).toBeVisible();
  const icons = await page
    .locator('.command-palette svg, .team-summary-modal svg')
    .evaluateAll(all =>
      all.map(svg => {
        svg.style.display = 'none';
        return [svg.parentElement.className, getComputedStyle(svg).width];
      })
    );
  expect(icons.map(([name]) => name)).toContain('team-summary-close');
  expect(icons.filter(([, width]) => width === 'auto')).toEqual([]);
});

// The same number as in the sentence about the colors on the NPI page of the sport
for (const code of ['wbb', 'mih', 'wten', 'fb']) {
  test(`Search Team: the color of the bid type uses the at-large bids of ${code}`, async ({
    page,
  }) => {
    const last = code === 'wbb' ? 21 : config[`${code}/npi`].atLargeBids;
    const rows = tableOf(code, 'npi').filter(r => /^AL-/.test(r['Bid Type']));
    const url = code === 'wbb' ? 'npi.html' : `${code}/npi.html`;
    const number = r => Number(r['Bid Type'].slice(3));
    const inField = rows.findLast(r => number(r) <= last).Team;
    await searchTeam(page, url, inField);
    await expect(summary(page).locator('.bid-green')).toHaveCount(1);
    const next = rows.find(r => number(r) === last + 1);
    if (next) {
      await page.evaluate(
        name => window.teamSummary.showSummary(name),
        next.Team
      );
      await expect(summary(page).locator('.bid-orange')).toHaveCount(1);
    }
  });
}

test('Search Team: a slow answer does not replace the sport that was chosen later', async ({
  page,
}) => {
  await searchTeam(page, 'mbb/npi.html', 'Hope');
  await expect(summaryValue(page, 'Median wins')).toBeVisible();
  let release;
  const held = new Promise(resolve => {
    release = resolve;
  });
  await page.route('**/data-encoded/wsoc/npi.json', async route => {
    await held;
    await route.continue();
  });
  const select = summary(page).getByLabel('Sport');
  await select.selectOption('wsoc');
  await select.selectOption('fb');
  const football = data('fb/npi').find(r => r.Team === 'Hope');
  const value = summaryValue(page, 'NPI value');
  await expect(value).toHaveText(football['NPI Value'].toFixed(3));
  const late = page.waitForResponse('**/data-encoded/wsoc/npi.json');
  release();
  await late;
  await page.waitForTimeout(300);
  await expect(value).toHaveText(football['NPI Value'].toFixed(3));
});

test('Search Team: the summary says when the data did not load', async ({
  page,
}) => {
  await isolate(page);
  await page.route('**/data-encoded/wih/**', r => r.abort());
  await searchTeam(page, 'mbb/npi.html', 'Adrian');
  await summary(page).getByLabel('Sport').selectOption('wih');
  await expect(summary(page)).toContainText('did not load');
});

test('palette: the keys choose a sport in Switch Sport', async ({ page }) => {
  await openPalette(page, 'npi.html');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const second = data('sports')[0].sports[1];
  await expect(page.locator('.command-palette-item.selected')).toHaveText(
    data('sports')[0].sports[0].name
  );
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(address(`/${second.code}/npi\\.html`));
});

test('palette: Switch Sport says when the sport list did not load', async ({
  page,
}) => {
  await isolate(page);
  await page.route('**/data-encoded/sports.json', r => r.abort());
  await page.goto('contact.html');
  await page.keyboard.press('ControlOrMeta+k');
  await paletteItem(page, 'Switch Sport').click();
  await expect(page.locator('.command-palette-empty')).toBeVisible();
  await expect(page.locator('.command-palette-item')).toHaveCount(0);
});
// A key on the dropdown, and then a new choice
async function chooseWithKey(select, key, code, altKey = false) {
  await hasList(select);
  await select.focus();
  await select.evaluate(
    (e, [k, v, alt]) => {
      e.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, altKey: alt, bubbles: true })
      );
      e.value = v;
      e.dispatchEvent(new Event('change', { bubbles: true }));
    },
    [key, code, altKey]
  );
  await select.page().waitForTimeout(300);
}
const setPlatform = (page, name) =>
  page.addInitScript(
    v => Object.defineProperty(navigator, 'platform', { get: () => v }),
    name
  );

for (const [platform, key, altKey, opens] of [
  ['MacIntel', 'ArrowDown', false, true],
  ['MacIntel', ' ', false, true],
  ['MacIntel', 'f', false, false],
  ['Win32', ' ', false, true],
  ['Win32', 'F4', false, true],
  ['Win32', 'ArrowDown', true, true],
  ['Win32', 'ArrowDown', false, false],
]) {
  const name = `${altKey ? 'Alt+' : ''}${key === ' ' ? 'Space' : key}`;
  test(`sport dropdown: on ${platform}, a choice after ${name} ${opens ? 'opens at once' : 'waits'}`, async ({
    page,
  }) => {
    await isolate(page);
    await setPlatform(page, platform);
    await page.goto('season_simulations.html');
    const select = page.locator('#sportSelect');
    await chooseWithKey(select, key, 'fb', altKey);
    await expect(page).toHaveURL(
      opens ? /\/fb\/season_simulations\.html$/ : womens
    );
  });
}

test('sport dropdown: the menu keeps its highlight when a script is slow', async ({
  page,
}) => {
  await isolate(page);
  await page.goto('npi.html');
  await page.evaluate(k => localStorage.setItem(k, 'mbb'), LAST);
  await page.route('**/js/main.js*', async r => {
    await new Promise(done => setTimeout(done, 400));
    await r.continue();
  });
  await page.goto('season_simulations.html');
  await hasList(page.locator('#sportSelect'));
  await page.locator('#statsTable.is-loaded').waitFor();
  await expect(page.locator('#navMenu a.active')).toHaveText(
    'Season Simulations'
  );
});

test('sport dropdown: after a key, the choice opens on Enter or when the focus moves', async ({
  page,
}) => {
  await isolate(page);
  const select = page.locator('#sportSelect');
  await setPlatform(page, 'Win32');
  // What an arrow key does to a closed dropdown on Windows
  const arrowTo = code => chooseWithKey(select, 'ArrowDown', code);
  await page.goto('season_simulations.html');
  await arrowTo('mih');
  await arrowTo('mbb');
  await expect(page).toHaveURL(womens);
  await select.press('Enter');
  await expect(page).toHaveURL(/\/mbb\/season_simulations\.html$/);
  await arrowTo('fb');
  // The whole window loses focus. The dropdown is still the active element.
  await select.evaluate(e => e.dispatchEvent(new FocusEvent('blur')));
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/mbb\/season_simulations\.html$/);
  await page.locator('#teamSearch').focus();
  await expect(page).toHaveURL(/\/fb\/season_simulations\.html$/);
  // A mouse choice after a key opens at once.
  await hasList(select);
  await select.evaluate(e => {
    e.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
    );
    e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    e.value = 'mvb';
    e.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page).toHaveURL(/\/mvb\/season_simulations\.html$/);
});

test('sport dropdown: a sport that left the list sends the visitor to the main page', async ({
  page,
}) => {
  const problems = await isolate(page);
  const last = () => page.evaluate(k => localStorage.getItem(k), LAST);
  for (const list of [
    [{ season: 'Fall', sports: [{ code: 'fb', name: 'Football' }] }],
    [],
  ]) {
    await sendList(page, list);
    await page.goto('npi.html');
    await page.evaluate(k => localStorage.setItem(k, 'fb'), LAST);
    // It must not save the sport on the way.
    await page.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (v === 'mbb') {
          throw new Error('saved mbb');
        }
        return set.call(this, k, v);
      };
    });
    const warnings = [];
    page.on('console', m => /saved mbb/.test(m.text()) && warnings.push(m));
    await page.goto('mbb/season_simulations.html');
    await expect(page).toHaveURL(womens);
    await expect.poll(last).toBe('wbb');
    await expect(page.locator('#sportSelect option')).toHaveCount(1);
    expect(warnings).toEqual([]);
  }
  expect(problems).toEqual([]);
});

test('sport dropdown: if the list does not load, the sport of the page is the only choice', async ({
  page,
}) => {
  await isolate(page);
  await page.route('**/data-encoded/sports.json', r =>
    r.fulfill({ status: 500 })
  );
  await page.goto('mbb/season_simulations.html');
  await page.locator('#statsTable.is-loaded').waitFor();
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(/\/mbb\/season_simulations\.html$/);
  await expect(page.locator('#sportSelect option')).toHaveText([
    'Men\u0027s Basketball',
  ]);
});

test('sport dropdown: works when the browser saves nothing, and with no .html in the address', async ({
  page,
}) => {
  const problems = await isolate(page);
  // The server of the live site gives a page at both addresses.
  for (const url of ['season_simulations', 'mbb/season_simulations']) {
    await page.route(`**:*/${url}`, r =>
      r.fulfill({ path: path.join(ROOT, `${url}.html`) })
    );
  }
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k.startsWith('d3statlab-sport')) {
        throw new Error('full');
      }
      return set.call(this, k, v);
    };
  });
  await page.goto('season_simulations');
  await page.locator('#sportSelect').selectOption('mbb');
  await expect(page).toHaveURL(/\/mbb\/season_simulations\.html$/);
  await page.goto('mbb/season_simulations');
  await expect(page.locator('#sportSelect')).toHaveValue('mbb');
  await expect(page.locator('#navMenu a.active')).toHaveText(
    'Season Simulations'
  );
  expect(problems).toEqual([]);
});

test('sport dropdown: works in a browser that blocks saved settings', async ({
  page,
}) => {
  const problems = await isolate(page);
  await page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('blocked');
      },
    })
  );
  await page.goto('season_simulations.html');
  const select = page.locator('#sportSelect');
  await hasList(select);
  await select.selectOption('mbb');
  await expect(page).toHaveURL(/\/mbb\/season_simulations\.html$/);
  await hasList(select);
  await expect(select).toHaveValue('mbb');
  await page.goto('distances.html');
  await page.waitForLoadState('networkidle');
  expect(problems).toEqual([]);
});

const ratings = code =>
  code === 'wbb' ? 'team_ratings.html' : `${code}/team_ratings.html`;
const rated = allSports().filter(s => s.teamRatings);
for (const { code, sport } of rated) {
  test(`ratings of ${code}: formats, legend, and the filter by its own NPI`, async ({
    page,
  }) => {
    await isolate(page);
    await openPage(page, ratings(code));
    const rows = data(
      code === 'wbb' ? 'efficiencyMargin' : `${code}/teamRatings`
    );
    const columns = (
      await page.locator('#statsTable thead th').allInnerTexts()
    ).map(t => t.trim());
    const cells = (
      await page
        .locator('#statsTable tbody tr')
        .first()
        .locator('td')
        .allInnerTexts()
    ).map(t => t.trim());
    const rating = columns.find(c => c === 'AdjEM' || c.endsWith(' Rating'));
    const digits = rating === 'AdjEM' ? 1 : 2;
    expect(cells[columns.indexOf(rating)]).toBe(
      `+${rows[0][rating].toFixed(digits)}`
    );
    expect(cells[columns.indexOf(`${rating} Rank`)]).toBe('#1');
    for (const part of columns.filter(c => /^\w+s (For|Against)$/.test(c))) {
      expect(cells[columns.indexOf(part)]).toBe(rows[0][part].toFixed(2));
    }
    const legend = await page.locator('.legend-item strong').allInnerTexts();
    expect(legend).toContain(rating);
    expect(legend.filter(name => !columns.includes(name))).toEqual([]);

    // A finished season has its final NPI in place of simulations.
    const [file, value, label] = sport
      ? ['npi', 'NPI Value', 'Top 4 by NPI']
      : ['seasonSimulations', 'Med-NPI', 'Top 4 by median NPI'];
    const teams = data(code === 'wbb' ? file : `${code}/${file}`);
    const best = teams
      .map(t => t[value])
      .sort((a, b) => b - a)
      .slice(0, 4);
    const want = teams
      .filter(t => t[value] >= best[3])
      .map(t => t.Team)
      .sort();
    const filter = page.locator('select', { hasText: label });
    await filter.selectOption('4');
    const shown = () =>
      page.locator('#statsTable tbody tr').evaluateAll(trs =>
        trs
          .filter(t => t.style.display !== 'none')
          .map(t => t.cells[0].dataset.sort)
          .sort()
      );
    await expect.poll(async () => (await shown()).length).toBeLessThan(9);
    const got = await shown();
    expect(got.length).toBeGreaterThanOrEqual(4);
    expect(got.filter(t => !want.includes(t))).toEqual([]);
    // Each size is smaller than the number of teams.
    const sizes = await filter
      .locator('option')
      .evaluateAll(o => o.map(x => +x.value));
    expect(Math.max(...sizes)).toBeLessThan(rows.length);
  });
}

const renamed = /127\.0\.0\.1:\d+\/team_ratings\.html$/;
const ratingsLink = page =>
  page.locator('#navMenu a[href$="team_ratings.html"]');

test('Team Ratings: the old address opens the page, and the Back button skips it', async ({
  page,
}) => {
  const problems = await isolate(page);
  await page.goto('index.html');
  await page.goto('efficiency_margin.html?from=mail#teamSearch');
  await expect(page).toHaveURL(/\/team_ratings\.html\?from=mail#teamSearch$/);
  await page.locator('#statsTable.is-loaded').waitFor();
  await expect(page.locator('h1')).toContainText('Team Ratings');
  await expect(ratingsLink(page)).toHaveText('Team Ratings');
  await expect(page.locator('#navMenu a.active')).toHaveText('Team Ratings');
  await expect(page.locator('#sportSelect')).toHaveValue('wbb');
  await page.goBack();
  await expect(page).toHaveURL(/\/index\.html$/);
  expect(problems).toEqual([]);
});

test('Team Ratings: the old address works with no JavaScript', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await isolate(page);
  await page.goto('efficiency_margin.html');
  await expect(page).toHaveURL(renamed);
  await context.close();
});

// The test server sets no cache time, and the live one sets 10 minutes. `pages` gives the
// answer for each address and can change during the test. An answer of null is a failure.
const cachedSite = async (pages, use) => {
  const asked = [];
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    const body = pathname in pages ? pages[pathname] : 'Start';
    if (pathname.endsWith('.html')) {
      asked.push(pathname);
    }
    if (body === null) {
      request.socket.destroy();
      return;
    }
    response.writeHead(200, {
      'content-type': 'text/html',
      'cache-control': 'max-age=600',
    });
    response.end(body);
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  try {
    await use(`http://127.0.0.1:${server.address().port}`, asked);
  } finally {
    server.closeAllConnections();
    server.close();
  }
};
const OLD_ADDRESS = '/efficiency_margin.html';
const NEW_ADDRESS = '/team_ratings.html';
const redirectPage = () =>
  fs.readFileSync(path.join(ROOT, 'efficiency_margin.html'), 'utf8');
const HIDDEN_RATINGS = `<script>location.replace('${OLD_ADDRESS}')</script>`;

test('Team Ratings: after a rollback, a saved copy of the redirect does not go in a circle', async ({
  page,
}) => {
  const pages = {
    [OLD_ADDRESS]: redirectPage(),
    [NEW_ADDRESS]: HIDDEN_RATINGS,
  };
  await cachedSite(pages, async (site, asked) => {
    await page.goto(`${site}/start`);
    // The browser saves the redirect. Then the rollback is live.
    await page.evaluate(url => fetch(url).then(r => r.text()), OLD_ADDRESS);
    pages[OLD_ADDRESS] = '<h1>Efficiency Margin</h1>';
    await page.evaluate(url => {
      location.href = url;
    }, OLD_ADDRESS);
    await expect(page.locator('h1')).toHaveText('Efficiency Margin');
    expect(asked).toEqual([OLD_ADDRESS, NEW_ADDRESS, OLD_ADDRESS]);
  });
});

for (const [name, later, end] of [
  ['opens the new page', '<h1>Team Ratings</h1>', `${NEW_ADDRESS}?new`],
  ['stops if the server still has the hidden page', HIDDEN_RATINGS],
  ['stops if the server does not answer', null],
]) {
  test(`Team Ratings: after the launch, a saved copy of the hidden page ${name}`, async ({
    page,
  }) => {
    const pages = {
      [OLD_ADDRESS]: '<h1>Efficiency Margin</h1>',
      [NEW_ADDRESS]: HIDDEN_RATINGS,
    };
    await cachedSite(pages, async (site, asked) => {
      // The browser saves the hidden page, which sends it to the old address.
      await page.goto(`${site}${NEW_ADDRESS}`);
      await expect(page.locator('h1')).toHaveText('Efficiency Margin');
      pages[OLD_ADDRESS] = redirectPage();
      pages[NEW_ADDRESS] = later;
      asked.length = 0;
      await page.reload().catch(() => {}); // The redirect stops the first load.
      if (end) {
        await expect(page.locator('h1')).toHaveText('Team Ratings');
      } else {
        await page.waitForTimeout(1500);
        await expect(page.locator('a')).toHaveAttribute('href', NEW_ADDRESS);
      }
      await expect(page).toHaveURL(site + (end || OLD_ADDRESS));
      expect(asked.length).toBeLessThan(8);
    });
  });
}

test('Team Ratings: it remembers its own sport, and every kind of link opens it', async ({
  page,
}) => {
  const problems = await isolate(page);
  await page.goto('team_ratings.html');
  await page.locator('#sportSelect').selectOption('mih');
  await expect(page).toHaveURL(/\/mih\/team_ratings\.html$/);
  await expect(page.locator('.page-sport')).toHaveText('Men\u0027s Ice Hockey');
  await expect(page.locator('#sportSelect')).toHaveValue('mih');
  await hasList(page.locator('#sportSelect'));
  await expect(page.locator('#navMenu a.active')).toHaveText('Team Ratings');
  await page.goto('season_simulations.html');
  await expect(page.locator('#sportSelect')).toHaveValue('wbb');
  for (const url of [
    'season_simulations.html',
    'index.html',
    'reports/bubble_watch.html',
  ]) {
    await page.goto(url);
    await expect(page.locator('a[href="/mih/team_ratings.html"]')).toHaveCount(
      url === 'index.html' ? 2 : 1
    );
    await expect(ratingsLink(page)).toHaveText('Team Ratings');
  }
  // A saved link always means women's basketball.
  await page.goto('efficiency_margin.html');
  await expect(page).toHaveURL(renamed);
  expect(problems).toEqual([]);
});

test('Team Ratings: the dropdown has only the sports with ratings', async ({
  page,
}) => {
  await isolate(page);
  const options = () =>
    page.locator('#sportSelect option').evaluateAll(o => o.map(x => x.value));
  const wbb = { code: 'wbb', name: 'Women\u0027s Basketball' };
  const mbb = { code: 'mbb', name: 'Men\u0027s Basketball' };
  const fb = { code: 'fb', name: 'Football' };
  await sendList(page, [
    {
      season: 'Winter',
      sports: [
        { ...mbb, teamRatings: true },
        { ...wbb, teamRatings: true },
      ],
    },
    { season: 'Fall', sports: [fb] },
  ]);
  await page.goto('team_ratings.html');
  await page.locator('#sportSelect optgroup').first().waitFor({
    state: 'attached',
  });
  expect(await options()).toEqual(['mbb', 'wbb']);
  await expect(page.locator('#sportSelect optgroup')).toHaveCount(1);
  await page.goto('fb/team_ratings.html');
  await expect(page).toHaveURL(renamed);
  await page.goto('season_simulations.html');
  await page.locator('#sportSelect optgroup').first().waitFor({
    state: 'attached',
  });
  expect(await options()).toEqual(['mbb', 'wbb', 'fb']);

  // Before the first ratings of the other sports
  await sendList(page, [{ season: 'Winter', sports: [mbb, wbb] }]);
  await page.goto('team_ratings.html');
  await page.locator('#statsTable.is-loaded').waitFor();
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(renamed);
  await expect(page.locator('#sportSelect option')).toHaveCount(1);
});

test('Team Ratings: the palette entry opens the new page', async ({ page }) => {
  await isolate(page);
  await openPage(page, 'contact.html');
  await page.keyboard.press('Control+k');
  await page
    .locator('.command-palette-item', { hasText: 'Team Ratings' })
    .click();
  await expect(page).toHaveURL(renamed);
});

const sportsWith = field =>
  allSports()
    .filter(s => s[field] && s.code !== 'wbb')
    .map(s => s.code);
const GREEN = 'rgb(26, 112, 26)';
const BLUE = 'rgb(18, 89, 168)';
const ORANGE = 'rgb(156, 77, 0)';
// Each row of the table: the raw value and the text of each cell, and the team's color
const readTable = page =>
  page.locator('#statsTable').evaluate(table => {
    const names = [...table.querySelectorAll('thead th')].map(th =>
      th.textContent.replace(/[↕↑↓]/g, '').trim()
    );
    return [...table.querySelectorAll('tbody tr')].map(tr => ({
      color: tr.cells[0].style.color,
      ...Object.fromEntries(
        names.map((name, i) => [name, tr.cells[i].textContent.trim()])
      ),
    }));
  });
const place = bid => (/^AL-\d+$/.test(bid) ? Number(bid.slice(3)) : null);

for (const code of sportsWith('npi')) {
  test(`NPI of ${code}: bid colors, decimals, and the order of the bids`, async ({
    page,
  }) => {
    await isolate(page);
    await openPage(page, `${code}/npi.html`);
    const rows = data(`${code}/npi`);
    // A finished season has no bids and no simulations.
    const chances = rows.some(row => row['Bid Type'])
      ? data(`${code}/seasonSimulations`)
      : [];
    const bids = Math.round(
      chances
        .map(r => parseFloat(r['At-Large%']) / 100)
        .reduce((a, b) => a + b, 0)
    );
    const shown = await readTable(page);
    expect(shown.length).toBe(rows.length);
    const wrong = shown.filter((row, i) => {
      const bid = rows[i]['Bid Type'];
      const isBlue = place(bid) !== null && place(bid) <= bids;
      const color = isBlue ? BLUE : '';
      return (
        (row['Bid Type'] ?? '') !== (bid ?? '') ||
        row.color !== (bid === 'AQ' ? GREEN : color) ||
        row['Qual Games'] !== rows[i]['Qual Games'].toFixed(1) ||
        row['Qual Wins'] !== rows[i]['Qual Wins'].toFixed(1) ||
        row['NPI Value'] !== rows[i]['NPI Value'].toFixed(3)
      );
    });
    expect(wrong).toEqual([]);

    // The final table of last season has no bids.
    if (!rows.some(row => row['Bid Type'])) {
      await expect(page.locator('th', { hasText: 'Bid Type' })).toHaveCount(0);
      return;
    }
    await page.locator('th', { hasText: 'Bid Type' }).click();
    const order = (await readTable(page)).map(row => row['Bid Type']);
    const value = bid => {
      if (bid === '') {
        return 1e6;
      }
      return bid === 'AQ' ? 0 : place(bid);
    };
    expect(order.map(value)).toEqual(order.map(value).sort((a, b) => a - b));
  });
}

test('NPI: places with three digits sort in order, and blue stops at the last bid', async ({
  page,
}) => {
  await isolate(page);
  const row = data('mih/npi')[0];
  const bids = ['AL-101', null, 'AL-05', 'AL-22', 'AQ', 'AL-04', 'AL-100'];
  await page.route('**/data-encoded/mih/npi.json*', r => r.abort());
  await openPage(page, 'mih/season_simulations.html');
  await page.goto('mih/npi.html');
  await page.waitForFunction(() => window.tableController);
  await page.evaluate(
    rows => window.tableController.populateTable(rows),
    bids.map((bid, i) => ({ ...row, Team: `Team ${i}`, 'Bid Type': bid }))
  );
  const colors = Object.fromEntries(
    (await readTable(page)).map(r => [r['Bid Type'], r.color])
  );
  expect(colors).toEqual({
    AQ: GREEN,
    'AL-04': BLUE,
    'AL-05': '',
    'AL-22': '',
    'AL-100': '',
    'AL-101': '',
    '': '',
  });
  await page
    .locator('th', { hasText: 'Bid Type' })
    .evaluate(th => window.tableController.sortTable(th.cellIndex, th));
  expect((await readTable(page)).map(r => r['Bid Type'])).toEqual([
    ...['AQ', 'AL-04', 'AL-05', 'AL-22', 'AL-100', 'AL-101', ''],
  ]);
});

test('NPI: women\u0027s basketball keeps its three colors', async ({
  page,
}) => {
  await isolate(page);
  const check = async () => {
    await page.locator('#statsTable.is-loaded').waitFor();
    const wrong = (await readTable(page)).filter(row => {
      const n = place(row['Bid Type']);
      let color = '';
      if (row['Bid Type'] === 'AQ') {
        color = GREEN;
      } else if (n && n <= 21) {
        color = BLUE;
      } else if (n && n <= 36) {
        color = ORANGE;
      }
      return row.color !== color;
    });
    expect(wrong).toEqual([]);
  };
  await page.goto('npi.html');
  await check();
  await expect(page.locator('#sportSelect')).toHaveValue('wbb');
});

for (const code of sportsWith('strengthOfSchedule')) {
  test(`schedule of ${code}: signs, decimals, ranks, and blanks`, async ({
    page,
  }) => {
    await isolate(page);
    await openPage(page, `${code}/strength_of_schedule.html`);
    const rows = data(`${code}/strengthOfSchedule`);
    const shown = await readTable(page);
    expect(shown.length).toBe(rows.length);
    const text = (name, value) => {
      if (value === null) {
        return '';
      }
      if (name.endsWith(' Rank')) {
        return `#${value}`;
      }
      if (name.startsWith('Opp ')) {
        return value.toFixed(2);
      }
      return name.endsWith('SOS')
        ? `${value > 0 ? '+' : ''}${value.toFixed(2)}`
        : String(value);
    };
    const wrong = shown.flatMap(({ color, ...row }, i) =>
      Object.entries(row).filter(
        ([name, value]) => value !== text(name, rows[i][name]) || color
      )
    );
    expect(wrong).toEqual([]);
    const sizes = await page
      .locator('select', { hasText: 'Top 4 by median NPI' })
      .locator('option')
      .evaluateAll(o => o.map(x => +x.value));
    expect(Math.max(...sizes)).toBeLessThan(rows.length);
  });
}

// The text of each rankings cell, from the value in the data
const rankingText = (name, value) => {
  if (value === null) {
    return '';
  }
  if (/( Rank|^Rank|^MEDIAN|^OVR_RANK)$/.test(name) && !/^Overall/.test(name)) {
    return `#${value}`;
  }
  if (name === 'Win%') {
    // 0.575 * 100 is 57.49999999999999, and the page shows 58%.
    return `${Math.round(Number((value * 100).toFixed(6)))}%`;
  }
  if (/^(Value of Results|STAT|STDEV|\w+ Rating)$/.test(name)) {
    return `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
  }
  if (name === 'Eff') {
    return `${value > 0 ? '+' : ''}${value.toFixed(1)}`;
  }
  return /^(Overall Wins .*|Stdev)$/.test(name)
    ? value.toFixed(2)
    : String(value);
};
for (const [page, field] of [
  ['current_season_rankings', 'currentSeasonRankings'],
  ['conference_rankings', 'conferenceRankings'],
  ['composite_rankings', 'compositeRankings'],
]) {
  for (const code of sportsWith(field)) {
    test(`${page} of ${code}: each cell has the value of its data`, async ({
      page: tab,
    }) => {
      await isolate(tab);
      await openPage(tab, `${code}/${page}.html`);
      const rows = data(`${code}/${field}`);
      const shown = await readTable(tab);
      expect(shown.length).toBe(rows.length);
      const wrong = shown.flatMap(({ color, ...row }, i) =>
        Object.entries(rows[i])
          .map(([name, value], j) => [
            name,
            Object.values(row)[j],
            rankingText(name, value ?? null),
          ])
          .filter(([, got, want]) => got !== want || color)
      );
      expect(wrong.slice(0, 5)).toEqual([]);
    });
  }
}

for (const [name, field] of [
  ['npi', 'npi'],
  ['strength_of_schedule', 'strengthOfSchedule'],
  ['current_season_rankings', 'currentSeasonRankings'],
  ['conference_rankings', 'conferenceRankings'],
  ['composite_rankings', 'compositeRankings'],
  ['transfers', 'transfers'],
]) {
  test(`${name}: open to each visitor, with its own sports and its own last sport`, async ({
    page,
  }) => {
    const problems = await isolate(page);
    const main = new RegExp(`127\\.0\\.0\\.1:\\d+/${name}\\.html$`);
    await page.goto(`${name}.html`);
    const select = page.locator('#sportSelect');
    await expect(select).toHaveValue('wbb');
    await hasList(select);
    expect(
      await select
        .locator('option')
        .evaluateAll(o => o.map(x => x.value).filter(c => c !== 'wbb'))
    ).toEqual(sportsWith(field));
    await select.selectOption('mih');
    await expect(page).toHaveURL(new RegExp(`/mih/${name}\\.html$`));
    await expect(page.locator('.page-sport')).toHaveText(
      'Men\u0027s Ice Hockey'
    );
    await expect(select).toHaveValue('mih');
    await hasList(select);
    await page.goto('index.html');
    await expect(
      page.locator(`#navMenu a[href="/mih/${name}.html"]`)
    ).toHaveCount(1);
    await page.goto('season_simulations.html');
    await expect(select).toHaveValue('wbb');
    // A sport that left the list
    await sendList(page, [
      {
        season: 'Winter',
        sports: [
          { code: 'mih', name: 'Men\u0027s Ice Hockey' },
          { code: 'wbb', name: 'Women\u0027s Basketball', [field]: true },
        ],
      },
    ]);
    await page.goto(`mih/${name}.html`);
    await expect(page).toHaveURL(main);
    expect(problems).toEqual([]);
  });
}

test('transfers: the search, the levels, and the season choose the rows', async ({
  page,
}) => {
  const problems = await isolate(page);
  await openPage(page, 'transfers.html');
  const all = data('transfers');
  const shown = () =>
    page.locator('#statsTable tbody tr').evaluateAll(rows =>
      rows
        .filter(r => r.style.display !== 'none')
        .map(r => [0, 2, 3, 4, 5].map(i => r.cells[i].textContent).join('|'))
        .sort()
    );
  const rows = choose =>
    all
      .filter(choose)
      .map(r =>
        [r.Player, r.From, r['From Level'], r.To, r['To Level']]
          .map(v => v ?? '')
          .join('|')
      )
      .sort();
  const [now, last] = ['2026-27', '2025-26'];
  expect(await shown()).toEqual(rows(r => r.Season === now));
  await page.locator('.search-input').fill('lyon');
  const lyon = r => /lyon/i.test(`${r.Player}\n${r.From}\n${r.To}`);
  expect((await shown()).length).toBeGreaterThan(0);
  expect(await shown()).toEqual(rows(r => r.Season === now && lyon(r)));
  await page.getByLabel('Level of the old school').selectOption('D3');
  expect(await shown()).toEqual(
    rows(r => r.Season === now && lyon(r) && r['From Level'] === 'D3')
  );
  await page.locator('.search-input').fill('');
  await page.getByLabel('Level of the new school').selectOption('D1');
  expect(await shown()).toEqual(
    rows(
      r =>
        r.Season === now && r['From Level'] === 'D3' && r['To Level'] === 'D1'
    )
  );
  await page.getByLabel('Level of the old school').selectOption('');
  await page.getByLabel('Level of the new school').selectOption('');
  await page.getByLabel('Season', { exact: true }).selectOption(last);
  expect(await shown()).toEqual(rows(r => r.Season === last));
  await expect(page.locator('h1 .page-year')).toHaveText(last);
  await expect(page).toHaveTitle(new RegExp(`Transfers ${last} -`));
  // The rows of the other season are in order after a sort too.
  await page.locator('#statsTable th', { hasText: 'Player' }).click();
  await page.getByLabel('Season', { exact: true }).selectOption(now);
  // Text is on the left and numbers are on the right, in the heading and in the rows.
  for (const [column, side] of [
    [3, 'left'],
    [7, 'right'],
  ]) {
    for (const part of ['th', 'tbody tr:visible td']) {
      await expect(
        page.locator(`#statsTable ${part}:nth-child(${column})`).first()
      ).toHaveCSS('text-align', side);
    }
  }
  const names = await page
    .locator('#statsTable tbody tr:visible td:first-child')
    .allInnerTexts();
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  expect(names.length).toBe(rows(r => r.Season === now).length);
  expect(problems).toEqual([]);
});

test('transfers: a sport with one season has no season dropdown, and its own totals', async ({
  page,
}) => {
  await isolate(page);
  await openPage(page, 'fb/transfers.html');
  await expect(page.locator('select[data-field="Season"]')).toBeHidden();
  // A dropdown with one level has nothing to choose.
  const levels = new Set(data('fb/transfers').map(row => row['To Level']));
  await expect(page.locator('select[data-field="To Level"]')).toBeVisible({
    visible: levels.size > 1,
  });
  await expect(page.locator('select[data-field="From Level"]')).toBeVisible();
  await expect(page.locator('#statsTable tbody tr')).toHaveCount(
    data('fb/transfers').length
  );
  const heads = await page.locator('#statsTable th').allInnerTexts();
  expect(heads.map(h => h.trim())).toEqual(
    Object.keys(data('fb/transfers')[0]).filter(k => k !== 'Season')
  );
});

test('sport dropdown: each sport is under its year on this page, or has its own', async ({
  page,
}) => {
  await isolate(page);
  const sport = (code, ratings, simulations = '2027') => ({
    code,
    name: code.toUpperCase(),
    teamRatings: true,
    years: { teamRatings: ratings, seasonSimulations: simulations },
  });
  const groups = () =>
    page
      .locator('#sportSelect optgroup')
      .evaluateAll(all =>
        all.map(g => [g.label, ...[...g.children].map(o => o.textContent)])
      );
  const show = async (name, spring) => {
    await sendList(page, [
      { season: 'Winter', sports: [sport('wbb', '2026-27', '2026-27')] },
      { season: 'Spring', sports: spring },
    ]);
    await page.goto(name);
    await page
      .locator('#sportSelect optgroup')
      .first()
      .waitFor({ state: 'attached' });
    return groups();
  };
  const winter = ['Winter 2026-27', 'WBB'];
  const mten = sport('mten', '2026-27', '2026-27');
  const before = [sport('bsb', '2026'), mten, sport('mvb', '2026')];
  expect(await show('team_ratings.html', before)).toEqual([
    winter,
    ['Spring 2026', 'BSB', 'MTEN 2026-27', 'MVB'],
  ]);
  expect(await show('season_simulations.html', before)).toEqual([
    winter,
    ['Spring 2027', 'BSB', 'MTEN 2026-27', 'MVB'],
  ]);
  // Volleyball starts first. Then most of the sports have the new year.
  const first = [
    sport('bsb', '2026'),
    sport('sb', '2026'),
    sport('mvb', '2027'),
  ];
  expect((await show('team_ratings.html', first))[1]).toEqual([
    'Spring 2026',
    'BSB',
    'SB',
    'MVB 2027',
  ]);
  const tie = [sport('mvb', '2027'), sport('bsb', '2026')];
  expect((await show('team_ratings.html', tie))[1]).toEqual([
    'Spring 2027',
    'MVB',
    'BSB 2026',
  ]);
  // No year is better than a wrong one.
  const none = [{ code: 'bsb', name: 'BSB', teamRatings: true }];
  expect((await show('team_ratings.html', none))[1]).toEqual(['Spring', 'BSB']);
});

test('sport dropdown: tennis has last season and the season in progress, each with its label', async ({
  page,
}) => {
  const problems = await isolate(page);
  await page.goto('npi.html');
  const select = page.locator('#sportSelect');
  // The build writes one choice. The list of sports adds the others.
  const listLoaded = () => expect(select.locator('option')).not.toHaveCount(1);
  const tennis = data('sports')
    .flatMap(g => g.sports)
    .filter(s => s.lastSeason);
  // The status changes with the date: "in progress", then "final".
  const label = (name, table, { status, years }) =>
    status
      ? `${name} ${years[table]} (${status})`
      : expect.stringMatching(`^${name}( 20\\d\\d-\\d\\d)?$`);
  const labels = () =>
    select
      .locator('option')
      .evaluateAll(all =>
        all.map(o => o.textContent).filter(text => text.includes('Tennis'))
      );
  await listLoaded();
  expect(tennis.map(s => s.name)).toEqual([
    'Men\u0027s Tennis',
    'Women\u0027s Tennis',
  ]);
  expect(await labels()).toEqual(
    tennis.flatMap(s => [
      `${s.name} ${s.lastSeason.years.npi} (final)`,
      label(s.name, 'npi', s),
    ])
  );
  // A closed dropdown cuts off a label that does not fit. The longest one,
  // "Women's Tennis 2026-27 (in progress)", is 279px wide in IBM Plex Sans. These
  // tests block web fonts, so the check is on the room and not on the text.
  for (const width of [375, 390, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const room = await select.evaluate(el => {
      const style = getComputedStyle(el);
      return (
        el.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight)
      );
    });
    expect(room, `room for a label at ${width}px`).toBeGreaterThanOrEqual(280);
  }
  await select.selectOption('mten-last');
  await expect(page).toHaveURL(/\/mten-last\/npi\.html$/);
  await expect(page.locator('h1')).toHaveText(
    new RegExp(`Men.s Tennis\\s+NPI\\s+${tennis[0].lastSeason.years.npi}`)
  );
  await expect(select).toHaveValue('mten-last');
  // The page saves its sport after the list loads.
  await listLoaded();
  // The menu goes back to the finished season, too.
  await page.goto('index.html');
  await expect(
    page.locator('#navMenu a[href="/mten-last/npi.html"]')
  ).toHaveCount(1);
  await page.goto('season_simulations.html');
  await listLoaded();
  expect(await labels()).toEqual(
    tennis.map(s => label(s.name, 'seasonSimulations', s))
  );
  expect(problems).toEqual([]);
});

test('season: a line of the heading does not end inside the year', async ({
  page,
}) => {
  await isolate(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('wih/season_simulations.html');
  const year = page.locator('h1 .page-year');
  await expect(year).toHaveText(/^20\d\d-\d\d$/);
  expect(await year.evaluate(e => e.getClientRects().length)).toBe(1);
});

// The saved bracket after the projected field changes.
const field = data('bracket_builder');
const bracketKey = `bracket-builder-${field.season}`;
const [first, second] = field.teams.map(t => t.team);
const openBracket = async (page, saved) => {
  await isolate(page);
  await page.goto('contact.html');
  await page.evaluate(
    ([k, v]) => localStorage.setItem(k, JSON.stringify(v)),
    [bracketKey, saved]
  );
  await page.goto('bracket_builder.html');
  await expect(page.locator('#bb-count-placed')).toHaveText(/\/ 64/);
};
const savedBracket = page =>
  page.evaluate(k => JSON.parse(localStorage.getItem(k)), bracketKey);

test('bracket: a team that left the field is named until Dismiss, and its slot is saved', async ({
  page,
}) => {
  // The format of a bracket from before the field changed daily
  await openBracket(page, {
    slots: { '0-0-0-0': first, '1-2-1-0': 'Gone College' },
    hosts: { '0-0': first, '1-2': 'Gone College' },
  });
  const change = page.locator('#bb-change');
  await expect(page.locator('#bb-count-placed')).toHaveText('1 / 64');
  await expect(change.locator('[data-kind="left"]')).toContainText(
    'Gone College (Bottom left, Pod C, line 6)'
  );
  await expect(change.locator('[data-kind="new"]')).toHaveCount(0);
  await page.reload();
  await expect(change).toContainText('Gone College');
  await change.getByRole('button', { name: 'Dismiss' }).click();
  await expect(change).toBeHidden();
  await page.reload();
  await expect(page.locator('#bb-count-placed')).toHaveText('1 / 64');
  await expect(change).toBeHidden();
  expect((await savedBracket(page)).left).toEqual({
    'Gone College': { slot: '1-2-1-0', host: true },
  });
});

test('bracket: a team that returns goes back to its empty slot as the host', async ({
  page,
}) => {
  const known = field.teams.map(t => t.team).filter(t => t !== second);
  await openBracket(page, {
    slots: { '0-0-0-0': first },
    hosts: {},
    left: { [second]: { slot: '1-2-1-0', host: true } },
    seen: known,
  });
  await expect(page.locator('#bb-change [data-kind="back"]')).toContainText(
    second
  );
  const saved = await savedBracket(page);
  expect(saved.slots).toEqual({ '0-0-0-0': first, '1-2-1-0': second });
  expect(saved.hosts).toEqual({ '1-2': second });
  expect(saved.left).toEqual({});
});

test('bracket: a returning team does not replace the team in its slot', async ({
  page,
}) => {
  await openBracket(page, {
    slots: { '1-2-1-0': first },
    hosts: {},
    left: { [second]: { slot: '1-2-1-0', host: false } },
    seen: field.teams.map(t => t.team).filter(t => t !== second),
  });
  await expect(page.locator('#bb-change [data-kind="new"]')).toContainText(
    second
  );
  expect((await savedBracket(page)).slots).toEqual({ '1-2-1-0': first });
});

test('bracket: a team that returns and leaves again is named', async ({
  page,
}) => {
  // Dismiss removed the team from `seen`. It then returned to its slot.
  await openBracket(page, {
    slots: { '0-0-0-0': first, '1-2-1-0': 'Gone College' },
    hosts: {},
    left: {},
    seen: field.teams.map(t => t.team),
  });
  await expect(page.locator('#bb-count-placed')).toHaveText('1 / 64');
  await expect(page.locator('#bb-change [data-kind="left"]')).toContainText(
    'Gone College (Bottom left, Pod C, line 6)'
  );
});

test('bracket: a returning team is named if its first opponent is now from its conference', async ({
  page,
}) => {
  const [back, rival] = field.teams
    .map(t => field.teams.filter(o => o.conference === t.conference))
    .find(same => same.length > 1)
    .map(t => t.team);
  // No Dismiss after the team left, so it is still in `seen`.
  await openBracket(page, {
    slots: { '1-2-1-1': rival },
    hosts: {},
    left: { [back]: { slot: '1-2-1-0', host: false } },
    seen: field.teams.map(t => t.team),
  });
  await expect(page.locator('#bb-change [data-kind="new"]')).toContainText(
    back
  );
  const saved = await savedBracket(page);
  expect(saved.slots).toEqual({ '1-2-1-1': rival });
  expect(saved.left).toEqual({});
});

test('bracket: a team that left is forgotten when the visitor fills its slot', async ({
  page,
}) => {
  await openBracket(page, {
    slots: { '0-0-0-0': 'Gone College' },
    hosts: {},
  });
  await expect(page.locator('#bb-change')).toContainText('Gone College');
  await page.locator(`#bb-field-list li[data-team="${first}"] button`).click();
  await page.locator('[data-slot="0-0-0-0"]').click();
  await expect(page.locator('#bb-count-placed')).toHaveText('1 / 64');
  await expect(page.locator('#bb-change')).toBeHidden();
  const saved = await savedBracket(page);
  expect(saved.left).toEqual({});
  expect(saved.seen).not.toContain('Gone College');
});

for (const [name, damaged] of Object.entries({
  'left with null': { left: { X: null } },
  'seen with a number': { seen: 5 },
  'seen with an object': { seen: {} },
})) {
  test(`bracket: damaged saved data does not stop the page: ${name}`, async ({
    page,
  }) => {
    await openBracket(page, {
      slots: { '0-0-0-0': first },
      hosts: {},
      ...damaged,
    });
    await expect(page.locator('#bb-count-placed')).toHaveText('1 / 64');
    await page.click('#bb-reset');
    await page.click('#bb-reset');
    await expect(page.locator('#bb-count-placed')).toHaveText('0 / 64');
  });
}

test('bracket: Reset forgets the team that left, and a placed team is known', async ({
  page,
}) => {
  await openBracket(page, {
    slots: { '1-2-1-0': 'Gone College' },
    hosts: {},
    left: {},
    seen: field.teams.map(t => t.team).filter(t => t !== first),
  });
  const change = page.locator('#bb-change');
  await expect(change.locator('[data-kind="new"]')).toContainText(first);
  await page.locator(`#bb-field-list li[data-team="${first}"] button`).click();
  await page.locator('[data-slot="0-0-0-0"]').click();
  await expect(change).toContainText('Gone College');
  await expect(change).not.toContainText(first);
  await page.click('#bb-reset');
  await page.click('#bb-reset');
  await expect(change).toBeHidden();
  const saved = await savedBracket(page);
  expect(saved.slots).toEqual({});
  expect(saved.left).toEqual({});
});

test('bracket: the message stays the same element while its text is the same', async ({
  page,
}) => {
  await openBracket(page, {
    slots: { '1-2-1-0': 'Gone College' },
    hosts: {},
  });
  const change = page.locator('#bb-change');
  await expect(change).toContainText('Gone College');
  await change.evaluate(box => {
    window.changes = 0;
    new MutationObserver(list => (window.changes += list.length)).observe(box, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  await page.locator(`#bb-field-list li[data-team="${first}"] button`).click();
  await page.locator('[data-slot="0-0-0-0"]').click();
  await expect(page.locator('#bb-count-placed')).toHaveText('1 / 64');
  expect(await page.evaluate(() => window.changes)).toBe(0);
});

for (const [name, time, text] of [
  ['the date of the field', '2026-12-24T13:08:02Z', ' of December 24, 2026'],
  ['no date without one in the data', undefined, ''],
]) {
  test(`bracket: the shared image has ${name}`, async ({ page }) => {
    await page.addInitScript(() => {
      window.drawn = [];
      const { fillText } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
        window.drawn.push(text);
        return fillText.call(this, text, ...rest);
      };
    });
    await isolate(page);
    await page.route('**/data-encoded/bracket_builder.json', route =>
      route.fulfill({ json: { ...field, field_updated: time } })
    );
    await page.goto('bracket_builder.html');
    await expect(page.locator('#bb-count-placed')).toHaveText('0 / 64');
    const saved = page.waitForEvent('download');
    await page.click('#bb-share');
    await saved;
    const year = `${field.season - 1}-${field.season.slice(-2)}`;
    expect(
      (await page.evaluate(() => window.drawn)).filter(t =>
        t.startsWith(`Projected ${year} field${text} ·`)
      )
    ).toHaveLength(1);
  });
}

test('bracket: each sport has its own field and its own saved bracket', async ({
  page,
}) => {
  const [mens] = data('mbb/bracket_builder').teams;
  await openBracket(page, { slots: { '0-0-0-0': first }, hosts: {} });
  const sport = page.locator('#sportSelect');
  // The dropdown has each sport that has a field.
  const listed = data('sports')
    .flatMap(({ sports }) => sports)
    .filter(({ bracketTeams }) => bracketTeams);
  await expect(sport.locator('option')).toHaveCount(listed.length);
  await expect(
    sport.locator('option', { hasText: /^Men's Basketball/ })
  ).toHaveCount(1);
  await sport.selectOption('mbb');
  await expect(page).toHaveURL(/\/mbb\/bracket_builder\.html$/);
  await expect(page.locator('h1')).toContainText(/Men's Basketball/);
  await expect(page.locator('#bb-count-placed')).toHaveText('0 / 64');
  const top = page.locator('#bb-field-list li').first();
  await expect(top).toHaveAttribute('data-team', mens.team);
  await top.locator('button').click();
  await page.locator('[data-slot="0-1-0-0"]').click();
  await expect(page.locator('#bb-count-placed')).toHaveText('1 / 64');
  expect((await savedBracket(page)).slots).toEqual({ '0-0-0-0': first });
  await page.reload();
  await expect(page.locator('[data-slot="0-1-0-0"]')).toContainText(mens.team);
  await page.locator('#sportSelect').selectOption('wbb');
  await expect(page).toHaveURL(/:\d+\/bracket_builder\.html$/);
  await expect(page.locator('[data-slot="0-0-0-0"]')).toContainText(first);
  await expect(page.locator('#bb-count-placed')).toHaveText('1 / 64');
});

// A bracket with byes. The page has the season's field, so each test makes its own of a
// fixed size. `far` lists the pairs of teams that are 900 miles apart.
// `format` replaces the format of the page, so that a test does not need the page of a
// sport that has no field yet: { bracketFormat, bracketSlots, siteSize }.
const openByes = async (
  page,
  code,
  size,
  { far = [], rule = true, saved = null, format = null, final = false } = {}
) => {
  if (format) {
    await page.addInitScript(values => {
      let config;
      Object.defineProperty(window, '__PAGE_CONFIG__', {
        get: () => config,
        set: value => {
          config = { ...value, ...values };
        },
      });
    }, format);
  }
  const perLine = size > 16 ? 4 : 1;
  const teams = Array.from({ length: size }, (_, i) => ({
    team: `Team ${i + 1}`,
    overall_seed: i + 1,
    seed_line: Math.ceil((i + 1) / perLine),
    // Teams 1 and 2, 3 and 4, and so on are in one conference.
    conference: `Conf ${Math.ceil((i + 1) / 2)}`,
    // One region for all: these sports have no rule on it.
    region: 1,
    bid_type: 'AQ',
    nonconference_opponents: [],
    last_tournament: null,
  }));
  const distances = {};
  for (const { team: a } of teams) {
    for (const { team: b } of teams) {
      if (a < b) {
        distances[`${a}|${b}`] = far.some(
          pair => pair.includes(a) && pair.includes(b)
        )
          ? 900
          : 100;
      }
    }
  }
  await isolate(page);
  await page.route(`**/data-encoded/${code}/bracket_builder.json`, route =>
    route.fulfill({
      json: {
        season: '2027',
        teams,
        distances,
        tournament_rematches: {},
        no_conference_first_game: rule,
        ...(final && { final: true }),
      },
    })
  );
  if (saved) {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [`bracket-builder-${code}-2027`, JSON.stringify(saved)]
    );
  }
  await page.goto(`${code}/bracket_builder.html`);
  await expect(page.locator('#bb-count-placed')).toHaveText(
    `${saved ? saved.placed : 0} / ${size}`
  );
};
const putTeam = async (page, seed, slot) => {
  await page
    .locator(`#bb-field-list li[data-team="Team ${seed}"] button`)
    .click();
  await page.locator(`[data-slot="${slot}"]`).click();
};

test('bracket: ice hockey has byes for the top seeds, and the better seed hosts', async ({
  page,
}) => {
  await openByes(page, 'mih', 14, {
    far: [['Team 4', 'Team 13']],
    rule: false,
  });
  await expect(page.locator('.bb-pod h4')).toHaveText([
    'Quarterfinal 1',
    'Quarterfinal 2',
    'Quarterfinal 3',
    'Quarterfinal 4',
  ]);
  await expect(page.locator('.bb-tab')).toHaveCount(0);
  await expect(page.locator('.bb-slot--bye')).toHaveText(['Bye', 'Bye']);
  await expect(page.locator('.bb-slot--bye .bb-seed')).toHaveCount(0);
  await expect(page.locator('.bb-quadrant-count')).toHaveText('0 of 14 placed');
  await putTeam(page, 13, '0-1-0-1');
  await putTeam(page, 4, '0-1-0-0');
  await expect(page.locator('.bb-issue--error')).toHaveText([
    /Team 13\b.*\b900\b.*\bTeam 4\b/,
  ]);
  await expect(page.locator('#bb-count-flights')).toHaveText('1');
  await expect(page.locator('.bb-host-btn')).toHaveCount(0);
  // Two teams of one conference can meet, because the manual has no rule on it.
  await putTeam(page, 3, '0-1-0-0');
  await putTeam(page, 4, '0-1-0-1');
  await expect(page.locator('.bb-issue--warn')).toHaveText([
    /Team 3\b.*\bline 3\b.*\bline 4\b/,
    /Team 4\b.*\bline 4\b.*\bline 13\b/,
    /Team 3 and Team 4\b.*\bfirst round/,
  ]);
  await putTeam(page, 4, '0-1-1-0');
  await expect(
    page.locator('.bb-issue', { hasText: /Team 3 and Team 4\b/ })
  ).toHaveText(/quarterfinal/);
  await expect(page.locator('.bb-issue', { hasText: 'Region' })).toHaveCount(0);
  await expect(page.locator('.bb-slot', { hasText: 'R1' })).toHaveCount(0);
  await page.locator('#bb-field-list li').nth(4).locator('button').click();
  await page.locator('[data-slot="0-0-0-1"]').click();
  await expect(page.locator('#bb-count-placed')).toHaveText('2 / 14');
});

test('bracket: a bracket of 32 with games has byes on line 8, and the better seed hosts', async ({
  page,
}) => {
  // Field hockey: 28 teams
  await openByes(page, 'mih', 28, {
    far: [['Team 13', 'Team 20']],
    rule: false,
    format: { bracketFormat: 'games', bracketSlots: 32 },
  });
  await expect(page.locator('.bb-tab')).toHaveCount(4);
  await expect(page.locator('.bb-quadrant.is-active .bb-pod h4')).toHaveText([
    'Second round 1',
    'Second round 2',
  ]);
  // The line 1 slot of each quadrant plays a bye: 4 byes in all.
  await expect(page.locator('.bb-slot--bye')).toHaveCount(4);
  await expect(page.locator('.bb-quadrant.is-active .bb-slot--bye')).toHaveText(
    ['Bye']
  );
  await expect(
    page.locator('.bb-quadrant.is-active .bb-quadrant-count')
  ).toHaveText('0 of 7 placed');
  // Lines 4 and 5: the line 4 team hosts, and the other team flies.
  await putTeam(page, 13, '0-0-1-0');
  await putTeam(page, 20, '0-0-1-1');
  await expect(page.locator('.bb-issue--error')).toHaveText([
    /Team 20\b.*\b900\b.*\bTeam 13\b/,
  ]);
  await expect(page.locator('#bb-count-flights')).toHaveText('1');
  await expect(page.locator('.bb-host-btn')).toHaveCount(0);
  // Teams 1 and 5 are among the best 8, one for each second-round game.
  await putTeam(page, 1, '0-0-0-0');
  await putTeam(page, 5, '0-0-1-0');
  await expect(
    page.locator('.bb-issue', { hasText: /Team 1 and Team 5\b/ })
  ).toHaveText(/top-8\b.*\bsecond round/);
});

test('bracket: a bracket of 64 with games has four second-round groups in a quadrant', async ({
  page,
}) => {
  // Men's lacrosse and football: 40 teams, so lines 11 to 16 are byes.
  await openByes(page, 'mih', 40, {
    rule: false,
    format: { bracketFormat: 'games', bracketSlots: 64 },
  });
  await expect(page.locator('.bb-quadrant.is-active .bb-pod h4')).toHaveText([
    'Second round 1',
    'Second round 2',
    'Second round 3',
    'Second round 4',
  ]);
  await expect(page.locator('.bb-slot--bye')).toHaveCount(24);
  await expect(page.locator('#bb-count-placed')).toHaveText('0 / 40');
  await putTeam(page, 1, '0-0-0-0');
  await putTeam(page, 16, '0-1-0-0');
  await expect(
    page.locator('.bb-issue', { hasText: /Team 1 and Team 16\b/ })
  ).toHaveCount(0);
  await putTeam(page, 16, '0-0-1-0');
  await expect(
    page.locator('.bb-issue', { hasText: /Team 1 and Team 16\b/ })
  ).toHaveText(/top-16\b.*\bsecond round/);
});

test('bracket: a site of four needs a host, and two of the best 16 seeds get a warning', async ({
  page,
}) => {
  // Baseball, softball, soccer, and women's lacrosse
  await openByes(page, 'mten', 64, {
    far: [['Team 1', 'Team 61']],
    format: { bracketFormat: 'sites', siteSize: 4 },
  });
  await expect(page.locator('.bb-quadrant.is-active .bb-pod h4')).toHaveText([
    'Site 1',
    'Site 2',
    'Site 3',
    'Site 4',
  ]);
  for (const [seed, slot] of [
    [1, '0-0-0-0'],
    [61, '0-0-0-1'],
    [29, '0-0-1-0'],
  ]) {
    await putTeam(page, seed, slot);
  }
  await expect(page.locator('.bb-issue--error')).toHaveCount(0);
  await putTeam(page, 33, '0-0-1-1');
  await expect(page.locator('.bb-issue--error')).toHaveText([/\bsite\b/]);
  await page.locator('[data-slot="0-0-0-0"] .bb-host-btn').click();
  await expect(page.locator('.bb-issue--error')).toHaveText([
    /Team 61\b.*\b900\b.*\bTeam 1\b/,
  ]);
  await putTeam(page, 16, '0-0-1-0');
  await expect(
    page.locator('.bb-issue--warn', { hasText: /top-16 seeds/ })
  ).toHaveText(/1 Team 1, 16 Team 16(?!,).*\bSite 1\b/);
});

test('bracket: a bracket of 32 with sites of eight has one site in a quadrant', async ({
  page,
}) => {
  // Men's volleyball: 21 teams
  await openByes(page, 'mten', 21, {
    format: { bracketFormat: 'sites', bracketSlots: 32 },
  });
  await expect(page.locator('.bb-quadrant.is-active .bb-pod h4')).toHaveText([
    'Site 1',
  ]);
  await expect(page.locator('.bb-slot--bye')).toHaveCount(8);
  await expect(
    page.locator('.bb-quadrant.is-active .bb-quadrant-count')
  ).toHaveText('0 of 5 placed');
  await putTeam(page, 21, '0-0-2-1');
  await expect(page.locator('.bb-slot--bye')).toHaveCount(11);
  await putTeam(page, 1, '0-0-0-0');
  await putTeam(page, 4, '0-0-1-0');
  await expect(
    page.locator('.bb-issue--warn', { hasText: /top-4 seeds/ })
  ).toHaveText(/1 Team 1, 4 Team 4(?!,).*\bSite 1\b/);
});

test('bracket: the shared image of a finished season names the NCAA Tournament field', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.drawn = [];
    const { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
      window.drawn.push(text);
      return fillText.call(this, text, ...rest);
    };
  });
  await openByes(page, 'mih', 28, {
    final: true,
    format: { bracketFormat: 'games', bracketSlots: 32, fieldYear: '2026' },
  });
  const saved = page.waitForEvent('download');
  await page.click('#bb-share');
  await saved;
  const drawn = await page.evaluate(() => window.drawn);
  expect(drawn).toContain(
    '2026 NCAA Tournament field · 0 of 28 placed · 0 flights'
  );
  expect(drawn.filter(text => text === 'Bye')).toHaveLength(4);
  // The four byes are the slots of line 8, and a bye has no seed number.
  expect(drawn).not.toContain('8');
  expect(drawn).toContain('7');
  expect(
    drawn.filter(text => /^(Top|Bottom) (left|right)$/i.test(text))
  ).toHaveLength(4);
});

test('bracket: a sport with the conference rule refuses the game', async ({
  page,
}) => {
  await openByes(page, 'wih', 13);
  await expect(page.locator('.bb-slot--bye')).toHaveText(['Bye', 'Bye', 'Bye']);
  await putTeam(page, 3, '0-1-0-0');
  await putTeam(page, 4, '0-1-0-1');
  await expect(page.locator('#bb-message')).toHaveText(
    /Team 4 and Team 3\b.*\bConf 2\b/
  );
  await expect(page.locator('#bb-count-placed')).toHaveText('1 / 13');
});

test('bracket: a tennis line with one team has three byes after the team is placed', async ({
  page,
}) => {
  await openByes(page, 'wten', 49, { far: [['Team 1', 'Team 49']] });
  await expect(page.locator('.bb-pod h4')).toHaveText(
    Array(4).fill(['Site 1', 'Site 2']).flat()
  );
  const byes = page.locator('.bb-slot--bye');
  await expect(byes).toHaveCount(12);
  const tabs = page.locator('.bb-tab-count');
  await expect(tabs).toHaveText(['0/12', '0/12', '0/12', '0/12']);
  await expect(page.locator('[data-slot="0-0-2-1"]')).toContainText(
    'Line 13 slot or bye'
  );
  await putTeam(page, 49, '0-0-2-1');
  await expect(byes).toHaveCount(15);
  await expect(tabs).toHaveText(['1/13', '0/12', '0/12', '0/12']);
  // While the visitor moves the team, the other slots of its line are open.
  await page.locator('[data-slot="0-0-2-1"] .bb-slot-team').click();
  await expect(byes).toHaveCount(12);
  await page.keyboard.press('Escape');
  await putTeam(page, 1, '0-0-0-0');
  await page.locator('[data-slot="0-0-2-1"] .bb-host-btn').click();
  await expect(page.locator('.bb-issue')).toHaveText([
    /Team 1\b.*\b900\b.*\bTeam 49\b/,
    /Team 1\b.*\bTeam 49\b.*\b1 flight\b/,
  ]);
  await expect(page.locator('.bb-issue--error')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('#bb-count-placed')).toHaveText('2 / 49');
  await expect(page.locator('[data-slot="0-0-2-1"] .is-host')).toHaveCount(1);
  // A drag moves the team to another slot of its line, and no team goes on a bye. The
  // four parts of the bracket are visible together only in a wide window.
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page
    .locator('[data-slot="0-0-2-1"] .bb-slot-team')
    .dragTo(page.locator('[data-slot="1-0-2-1"]'));
  await expect(page.locator('[data-slot="1-0-2-1"]')).toContainText('Team 49');
  // During the drag, an open slot has the highlight, and a bye has none.
  const team2 = page.locator('#bb-field-list li[data-team="Team 2"] button');
  const overSlot = async (slot, team = team2) => {
    const data = await page.evaluateHandle(() => new DataTransfer());
    await team.dispatchEvent('dragstart', { dataTransfer: data });
    await page
      .locator(`[data-slot="${slot}"]`)
      .dispatchEvent('dragover', { dataTransfer: data });
    const has = await page
      .locator(`[data-slot="${slot}"]`)
      .evaluate(el => el.classList.contains('is-over'));
    await page
      .locator(`[data-slot="${slot}"]`)
      .dispatchEvent('dragleave', { dataTransfer: data });
    await team.dispatchEvent('dragend', { dataTransfer: data });
    return has;
  };
  expect(await overSlot('0-0-2-1')).toBe(false);
  expect(await overSlot('1-0-0-0')).toBe(true);
  // The team of line 13 can move to another slot of its line.
  expect(
    await overSlot(
      '2-0-2-1',
      page.locator('[data-slot="1-0-2-1"] .bb-slot-team')
    )
  ).toBe(true);
  // A tap on a bye with a selected team shows the message.
  await team2.click();
  await page.locator('[data-slot="0-0-2-1"]').click();
  await expect(page.locator('#bb-message')).toHaveText('That slot is a bye.');
  await page.keyboard.press('Escape');
  await team2.dragTo(page.locator('[data-slot="0-0-2-1"]'));
  await expect(page.locator('#bb-message')).toHaveClass(/is-visible/);
  await expect(page.locator('#bb-count-placed')).toHaveText('2 / 49');
});

test('bracket: a team does not return to a slot that is a bye now', async ({
  page,
}) => {
  await openByes(page, 'wten', 49, {
    saved: {
      placed: 1,
      slots: { '1-0-2-1': 'Team 49', '0-0-2-1': 'Team 48' },
      left: { 'Team 47': { slot: '2-0-2-1', host: false } },
      hosts: {},
    },
  });
  await expect(page.locator('.bb-slot-team')).toHaveCount(1);
  await expect(page.locator('#bb-change [data-kind="bye"]')).toContainText(
    'Team 47 (Top right, Site 1, line 13), Team 48'
  );
  await page.locator('#bb-change button').click();
  await expect(page.locator('#bb-change')).toHaveText('');
});

test('bracket: a full tennis site needs a host, with its byes', async ({
  page,
}) => {
  await openByes(page, 'mten', 44);
  // The five teams of Site 1: lines 1, 8, 9, 4, and 5
  for (const [seed, slot] of [
    [1, '0-0-0-0'],
    [29, '0-0-1-0'],
    [33, '0-0-1-1'],
    [13, '0-0-2-0'],
  ]) {
    await putTeam(page, seed, slot);
  }
  await expect(page.locator('.bb-issue--error')).toHaveCount(0);
  await putTeam(page, 17, '0-0-3-0');
  await expect(page.locator('.bb-issue--error')).toHaveText([/\bsite\b/]);
  await putTeam(page, 5, '0-0-2-0');
  await expect(page.locator('.bb-issue--warn')).toContainText([
    /1 Team 1, 5 Team 5(?!,).*\bSite 1\b/,
  ]);
  // The warning names the best seed, not the first team of the site.
  await putTeam(page, 9, '0-0-0-0');
  await page.locator('[data-slot="0-0-1-1"] .bb-host-btn').click();
  await expect(
    page.locator('.bb-issue--warn', { hasText: /\bTeam 33\b/ })
  ).toHaveText(/Team 5\b.*\b0 flights\b/);
});

for (const [url, dataFile, sport, file] of [
  [
    'bracket_builder.html',
    'bracket_builder',
    'Women’s Basketball',
    'd3-wbb-bracket',
  ],
  [
    'mbb/bracket_builder.html',
    'mbb/bracket_builder',
    'Men’s Basketball',
    'd3-mbb-bracket',
  ],
  [
    'mih/bracket_builder.html',
    'mih/bracket_builder',
    'Men’s Ice Hockey',
    'd3-mih-bracket',
  ],
  [
    'wten/bracket_builder.html',
    'wten/bracket_builder',
    'Women’s Tennis',
    'd3-wten-bracket',
  ],
]) {
  test(`bracket: the shared image and the PDF of ${url} name its sport`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.drawn = [];
      const { fillText } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
        window.drawn.push(text);
        return fillText.call(this, text, ...rest);
      };
      // The page loads the real jsPDF from another site.
      window.jspdf = {
        jsPDF: function () {
          this.internal = {
            pageSize: { getWidth: () => 792, getHeight: () => 612 },
          };
          this.addImage = () => {};
          this.save = name => {
            window.savedPdf = name;
          };
        },
      };
    });
    await isolate(page);
    await page.goto(url);
    await expect(page.locator('#bb-count-placed')).toHaveText(
      `0 / ${data(dataFile).teams.length}`
    );
    const saved = page.waitForEvent('download');
    await page.click('#bb-share');
    expect((await saved).suggestedFilename()).toBe(`${file}.png`);
    const drawn = await page.evaluate(() => window.drawn);
    expect(drawn).toContain(`Division III ${sport} Bracket`);
    expect(drawn.join('\n')).toContain(
      ` · 0 of ${data(dataFile).teams.length} placed · 0 flights`
    );
    const size = data(dataFile).teams.length;
    expect(drawn.filter(text => text === 'Bye')).toHaveLength(
      size <= 16 ? 16 - size : 4 * (16 - Math.ceil(size / 4))
    );
    // A new field does not have the site of last season's final.
    const sites = {
      'd3-wbb-bracket': [
        'Alliant Energy PowerHouse',
        'Cedar Rapids, Iowa · March 18-20, 2027',
      ],
      'd3-mbb-bracket': [
        'UPMC Cooper Fieldhouse',
        'Pittsburgh, Pennsylvania · March 19-21, 2027',
      ],
    };
    const known = Object.values(sites).flat();
    expect(drawn.filter(text => known.includes(text))).toEqual(
      data(dataFile).season === '2027' ? sites[file] || [] : []
    );
    await page.click('#bb-pdf');
    await expect
      .poll(() => page.evaluate(() => window.savedPdf))
      .toBe(`${file}.pdf`);
  });
}

test('bracket: the page works with the saved HTML from before the message', async ({
  page,
}) => {
  await page.route('**/bracket_builder.html', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('id="bb-change"', '');
    await route.fulfill({ response, body });
  });
  await openBracket(page, { slots: { '0-0-0-0': first }, hosts: {} });
  await expect(page.locator('#bb-count-placed')).toHaveText('1 / 64');
});

test('bracket: a first visit has no message about the field', async ({
  page,
}) => {
  await openBracket(page, null);
  await expect(page.locator('#bb-count-placed')).toHaveText('0 / 64');
  await expect(page.locator('#bb-change')).toBeHidden();
});

for (const [size, viewport] of Object.entries(SIZES)) {
  test(`bracket: the team buttons have a gap above the search box, ${size}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openBracket(page, { slots: {}, hosts: {} });
    const chips = await page.locator('#bb-chips').boundingBox();
    const box = await page.locator('#bb-filter').boundingBox();
    expect(box.y - chips.y - chips.height).toBeCloseTo(8, 0);
  });
}

for (const url of ['npi.html', 'reports/bubble_watch.html']) {
  for (const [size, viewport] of Object.entries(SIZES)) {
    test(`Bracket Builder in the menu: ${url} ${size}`, async ({ page }) => {
      await isolate(page);
      await page.setViewportSize(viewport);
      await page.goto(url);
      if (size === 'phone') {
        await page.click('#menuToggle');
        await expect(page.locator('#navMenu')).toHaveClass(/active/);
      }
      const item = page.locator('#navMenu a[href$="bracket_builder.html"]');
      await expect(item).toBeVisible();
      await item.click();
      await expect(page).toHaveURL(/\/bracket_builder\.html$/);
    });
  }
}

for (const [title, name, description] of [
  [
    'Bracket Builder',
    'bracket_builder',
    'Your bracket with the projected field',
  ],
  ['Transfers', 'transfers', 'Players who changed schools'],
]) {
  test(`${title} in the palette`, async ({ page }) => {
    await isolate(page);
    await page.goto('contact.html');
    await page.keyboard.press('ControlOrMeta+k');
    const item = page.locator('.command-palette-item', { hasText: title });
    await expect(item).toContainText(description);
    await item.click();
    await expect(page).toHaveURL(new RegExp(`:\\d+/${name}\\.html$`));
  });
}

// Hometown Production, with teams whose numbers do not change
const HOMETOWN = 'hometown_production';
const hasHometown = HOMETOWN in config;
const PLAYER_FIELDS = [
  'name',
  'classYear',
  'hometown',
  'latitude',
  'longitude',
  'miles',
  'outsideUS',
  'share',
  'gameScore',
  'games',
  'minutes',
  'points',
  'rebounds',
  'assists',
  'plusMinus',
];
// [column, label, decimals, signed]
const statistics = rows =>
  rows.map(([column, label, decimals = 0, signed = false]) => ({
    column,
    label,
    decimals,
    signed,
  }));
const BASKETBALL = statistics([
  ['gameScore', 'Game Score', 1],
  ['games', 'Games'],
  ['minutes', 'Minutes'],
  ['points', 'Points'],
  ['rebounds', 'Rebounds'],
  ['assists', 'Assists'],
  ['plusMinus', 'Plus/minus', 0, true],
]);
const EVEN = [20, 20, 20, 20, 20, 0];
const hometownTeam = (
  team,
  conference,
  rank,
  miles,
  outside = 0,
  shares = EVEN
) => ({
  team,
  conference,
  rank,
  miles,
  outsideUS: miles === null,
  playerMiles: miles === null ? null : miles + 24,
  near: 60.8,
  known: rank === null ? 75.3 : 100,
  bands: shares.map((share, i) => ({
    players: i === 5 ? outside : 1,
    playerShare: [30, 10, 20, 20, 20, 0][i],
    share,
  })),
});
const hometownPlayer = (name, hometown, place, share, plusMinus = 5) => {
  const [latitude, longitude, miles, outsideUS = false] = place;
  const stats = [share * 2, 9, 100, 50, 20, 10, plusMinus];
  const start = [name, 'JR', hometown, latitude, longitude, miles, outsideUS];
  return [...start, share, ...stats];
};
const ADA = [42.961, -85.489, 34];
const ABROAD = [null, null, null, true];
const HOMETOWN_FILES = {
  'reportData/hometownProduction.json': {
    season: '2026-27',
    updated: '2026-12-28T11:15:00-05:00',
    teams: [
      hometownTeam('Near', 'UAA', 1, 5),
      hometownTeam('Hope', 'MIAA', 2, 56, 2),
      hometownTeam('Far', 'UAA', 3, null, 0, [0, 0, 0, 0, 100, 0]),
      hometownTeam('No Rank', 'NAC', null, 2),
      hometownTeam('Only Ranked', 'NAC', 4, 300),
    ],
  },
  'reportData/hometownPlayers.json': {
    stats: BASKETBALL,
    columns: PLAYER_FIELDS,
    teams: [
      {
        team: 'Near',
        latitude: 41.79,
        longitude: -87.6,
        players: [
          hometownPlayer('Near One', 'Chicago, IL', [41.8, -87.6, 1], 100),
          hometownPlayer('Near Two', 'Small, IL', [41.86, -87.6, 5], 0),
        ],
      },
      {
        team: 'Hope',
        latitude: 42.787,
        longitude: -86.101,
        players: [
          hometownPlayer(
            'Big <b>Town</b>',
            'Holt, MI',
            [42.64, -84.52, 80],
            50
          ),
          hometownPlayer('Ada One', 'Ada, MI', ADA, 20),
          hometownPlayer('Ada Two', 'Ada, MI', ADA, 12.3, null),
          hometownPlayer('Island', 'Honolulu, HI', [21.3, -157.8, 4200], 8),
          hometownPlayer('Oslo', 'Oslo, Norway', ABROAD, 5),
          hometownPlayer('London', 'London, England', ABROAD, 4),
          hometownPlayer('Unknown', null, [null, null, null], 0.7),
        ],
      },
      {
        team: 'Far',
        latitude: 42.787,
        longitude: -86.101,
        players: [
          hometownPlayer('West', 'Turlock, CA', [37.5, -120.8, 1858], 100),
        ],
      },
      {
        team: 'No Rank',
        latitude: 42.787,
        longitude: -86.101,
        players: [hometownPlayer('Ada Three', 'Ada, MI', ADA, 100)],
      },
    ],
  },
};
const openHometown = async (page, query = '', fails = '') => {
  await isolate(page);
  for (const [file, body] of Object.entries(HOMETOWN_FILES)) {
    await page.route(`**/${file}`, r => r.fulfill({ json: body }));
  }
  if (fails) {
    await page.route(`**/${fails}`, r => r.fulfill({ status: 500, body: '' }));
  }
  await page.goto(`${HOMETOWN}.html${query}`);
};
const cells = (page, id, column) =>
  page
    .locator(`#hometown-${id} tbody tr td:nth-child(${column})`)
    .allInnerTexts();

test.describe('hometown page', () => {
  test.skip(!hasHometown, 'the source file is absent');

  test('hometown: the team of the address, its maps, lists, and bands', async ({
    page,
  }) => {
    await openHometown(page, '?team=Hope');
    await expect(page.locator('#hometown-team-name')).toHaveText('Hope');
    await expect(page.locator('#hometown-summary')).toHaveText(
      'Rank 2 of 4 by distance. Half of the production comes from players who grew up within 56 miles of campus. 60.8% comes from within 100 miles.'
    );
    await expect(page.locator('#hometown-updated')).toHaveText(
      'Updated December 28, 2026, 11:15 AM ET'
    );
    // One circle for the two players from Ada
    const names = page.locator('#hometown-near-map .town');
    expect(
      await names.evaluateAll(all => all.map(e => e.getAttribute('aria-label')))
    ).toEqual([
      'Holt, MI, 50.0% of production',
      'Ada, MI, 32.3% of production',
    ]);
    await expect(page.locator('#hometown-states-map .dot')).toHaveCount(2);
    // The near map has the labels of both towns.
    await expect(page.locator('#hometown-states-map text')).toHaveCount(0);
    // Holt, with half of the production, on maps 540 pixels wide
    for (const [map, radius] of [
      ['near', 46.7],
      ['states', 29.7],
    ]) {
      const part = await page
        .locator(`#hometown-${map}-map .dot`)
        .first()
        .evaluate(
          dot =>
            (dot.r.baseVal.value * 540) /
            dot.ownerSVGElement.viewBox.baseVal.width
        );
      expect(part).toBeCloseTo(radius, 0);
    }
    await expect(page.locator('#hometown-near-map .ring-label')).toHaveText([
      '25 mi',
      '50 mi',
      '75 mi',
    ]);
    expect(await cells(page, 'off-map', 1)).toEqual([
      'Honolulu, HI',
      'Oslo, Norway',
      'London, England',
    ]);
    expect(await cells(page, 'players', 3)).toContain('Not listed');
    expect(await cells(page, 'players', 4)).toEqual([
      '80',
      '34',
      '34',
      '4,200',
      'Outside US',
      'Outside US',
      '',
    ]);
    await expect(page.locator('.hometown-band')).toHaveCount(6);
    // 30% of the roster spots and 20% of the production are under 25 miles.
    const dots = page.locator('.hometown-band').first().locator('circle');
    const [open, filled] = await dots.evaluateAll(all =>
      ['open', 'filled'].map(
        name => all.find(e => e.classList.contains(name)).cx.baseVal.value
      )
    );
    expect(open).toBeGreaterThan(filled);
    const rowOf = (id, name) =>
      page
        .locator(`#hometown-${id} tbody tr`, { hasText: name })
        .locator('td')
        .allInnerTexts();
    expect(await rowOf('players', 'Holt, MI')).toEqual([
      'Big <b>Town</b>',
      '50.0%',
      'Holt, MI',
      '80',
      'JR',
      '100.0',
      '9',
      '100',
      '50',
      '20',
      '10',
      '+5',
    ]);
    expect(await rowOf('ranking', 'Hope')).toEqual([
      '2',
      'Hope',
      'MIAA',
      '56',
      '60.8%',
      '80',
    ]);
    expect(await cells(page, 'ranking', 2)).toEqual([
      'Near',
      'Hope',
      'Far',
      'Only Ranked',
      'No Rank',
    ]);
  });

  test('hometown: the dropdown and a click in the ranking change the team', async ({
    page,
  }) => {
    await openHometown(page, '?team=Nobody');
    const name = page.locator('#hometown-team-name');
    await expect(name).toHaveText('Near');
    await expect(page.locator('#hometown-message')).toBeHidden();
    await page.selectOption('#hometown-team-select', 'Far');
    await expect(name).toHaveText('Far');
    await expect(page).toHaveURL(/\?team=Far$/);
    // Its production is too far away for a near map.
    await expect(page.locator('#hometown-near-map')).toBeHidden();
    await expect(page.locator('#hometown-states-map text')).toHaveText(
      'Turlock 100%'
    );
    await expect(page.locator('.hometown-band')).toHaveCount(5);
    // The number 100.0% is inside its chart.
    const space = await page
      .locator('.hometown-band')
      .last()
      .evaluate(band => {
        const chart = band.querySelector('svg').getBoundingClientRect();
        const ends = [...band.querySelectorAll('text')].map(
          text => text.getBoundingClientRect().right
        );
        return chart.right - Math.max(...ends);
      });
    expect(space).toBeGreaterThanOrEqual(0);
    await page.locator('#hometown-ranking a', { hasText: 'Hope' }).click();
    await expect(name).toHaveText('Hope');
    await expect(name).toBeInViewport();
    await expect(page).toHaveURL(/\?team=Hope$/);
    await expect(page.locator('#hometown-ranking .is-selected')).toContainText(
      'Hope'
    );
    // The browser remembers the team.
    await page.goto(`${HOMETOWN}.html`);
    await expect(name).toHaveText('Hope');
  });

  test('hometown: a town is selected with a click or Enter, and ends with a click or Escape', async ({
    page,
  }) => {
    await openHometown(page, '?team=Hope');
    const ada = page.locator('.town[aria-label^="Ada"]');
    const selected = page.locator('#hometown-players .is-selected');
    await ada.click();
    await expect(ada).toHaveAttribute('aria-pressed', 'true');
    await expect(selected).toHaveCount(2);
    expect((await cells(page, 'players', 1)).slice(0, 3)).toEqual([
      'Ada One',
      'Ada Two',
      'Big <b>Town</b>',
    ]);
    await ada.click();
    await expect(selected).toHaveCount(0);
    await ada.focus();
    await page.keyboard.press('Enter');
    await expect(selected).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(selected).toHaveCount(0);
    await expect(ada).toHaveAttribute('aria-pressed', 'false');
  });

  test('hometown: a click on a large circle does not select its small neighbor', async ({
    page,
  }) => {
    await openHometown(page, '?team=Near');
    for (const name of ['Chicago', 'Small']) {
      const circle = page.locator(`.town[aria-label^="${name}"]`);
      await circle.scrollIntoViewIfNeeded();
      const box = await circle.locator('.dot').boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(circle).toHaveAttribute('aria-pressed', 'true');
    }
  });

  test('hometown: sorting and search', async ({ page }) => {
    await openHometown(page, '?team=Hope');
    const half = page.locator('#hometown-ranking th').nth(3);
    await half.locator('button').click();
    await expect(half).toHaveAttribute('aria-sort', 'ascending');
    expect(await cells(page, 'ranking', 4)).toEqual([
      '5',
      '56',
      '300',
      'Outside US',
      '2',
    ]);
    await half.locator('button').click();
    expect(await cells(page, 'ranking', 1)).toEqual(['3', '4', '2', '1', '']);
    // A blank plus/minus is last in both directions.
    const plus = page.locator('#hometown-players th button').last();
    for (const direction of ['descending', 'ascending']) {
      await plus.click();
      await expect(page.locator('#hometown-players th').last()).toHaveAttribute(
        'aria-sort',
        direction
      );
      expect((await cells(page, 'players', 12)).at(-1)).toBe('');
    }
    const search = page.locator('#hometown-search');
    await search.fill('hope');
    expect(await cells(page, 'ranking', 2)).toEqual(['Hope']);
    await search.fill('uaa');
    expect(await cells(page, 'ranking', 2)).toEqual(['Far', 'Near']);
    await search.fill('zzz');
    await expect(page.getByText('No team matches.')).toBeVisible();
  });

  test('hometown: a team that is in one file only, and a team with no rank', async ({
    page,
  }) => {
    await openHometown(page, '?team=Only%20Ranked');
    await expect(page.locator('#hometown-summary')).toContainText(
      'Rank 4 of 4'
    );
    await expect(page.locator('#hometown-map-section')).toBeHidden();
    await expect(page.locator('.hometown-band')).toHaveCount(5);
    await page.selectOption('#hometown-team-select', 'No Rank');
    await expect(page.locator('#hometown-summary')).toHaveText(
      'The hometowns for 24.7% of the production are missing, so the team has no rank.'
    );
    await expect(page.locator('#hometown-near-map .town')).toHaveCount(1);
  });

  test('hometown: the ranking is first, and it keeps its place after a click', async ({
    page,
  }) => {
    await openHometown(page, '?team=Near');
    const top = async id => (await page.locator(id).boundingBox()).y;
    expect(await top('#hometown-ranking-section')).toBeLessThan(
      await top('#hometown-team-name')
    );
    const box = page.locator('#hometown-ranking-box');
    await box.evaluate(e => {
      e.style.maxHeight = '120px';
      e.scrollTop = 60;
    });
    await page.selectOption('#hometown-team-select', 'Hope');
    await expect(page.locator('#hometown-team-name')).toHaveText('Hope');
    expect(await box.evaluate(e => e.scrollTop)).toBe(60);
    await page.locator('#hometown-search').fill('a');
    expect(await box.evaluate(e => e.scrollTop)).toBe(0);
  });

  test('hometown: a sport page has the files and the statistics of the sport', async ({
    page,
  }) => {
    test.skip(
      !('bsb/hometown_production' in config),
      'the source file is absent'
    );
    await isolate(page);
    const [production, players] = Object.values(HOMETOWN_FILES);
    const place = ['SR', 'Ada, MI', 42.961, -85.489, 34, false];
    const files = {
      hometownProduction: production,
      hometownPlayers: {
        columns: [...PLAYER_FIELDS.slice(0, 8), 'games', 'innings'],
        stats: statistics([
          ['games', 'Games'],
          ['innings', 'Innings pitched', 1],
        ]),
        teams: [
          {
            ...players.teams[1],
            players: [
              ['Pitcher', ...place, 60, 1012, 41.1],
              ['Batter', ...place, 40, 38, null],
            ],
          },
        ],
      },
    };
    for (const [name, body] of Object.entries(files)) {
      await page.route(`**/reportData/bsb/${name}.json`, r =>
        r.fulfill({ json: body })
      );
    }
    await page.goto('bsb/hometown_production.html?team=Hope');
    await expect(page.locator('#hometown-players th')).toHaveText([
      'Player',
      'Share',
      'Hometown',
      'Miles',
      'Class',
      'Games',
      'Innings pitched',
    ]);
    expect(await cells(page, 'players', 6)).toEqual(['1,012', '38']);
    expect(await cells(page, 'players', 7)).toEqual(['41.1', '']);
    // Only a choice is saved, so another sport cannot replace the team of the visitor.
    await expect(page.locator('#hometown-team-name')).toHaveText('Hope');
    expect(
      await page.evaluate(() => localStorage.getItem('d3statlab-hometown-team'))
    ).toBeNull();
    const sport = page.locator('#sportSelect');
    await expect(sport.locator('option:checked')).toHaveText(/^Baseball/);
    const urlOf = code => new RegExp(`/${code}hometown_production\\.html`);
    await sport.selectOption({
      label: await sport
        .locator('option', { hasText: /^Women.s Basketball/ })
        .innerText(),
    });
    await expect(page).toHaveURL(urlOf(''));
  });

  for (const file of Object.keys(HOMETOWN_FILES)) {
    test(`hometown: a message if ${file} does not load`, async ({ page }) => {
      await openHometown(page, '', file);
      await expect(
        page.getByText('The hometown data did not load. Reload the page.')
      ).toBeVisible();
      await expect(page.locator('#hometown-ranking-section')).toBeHidden();
    });
  }

  test('hometown: without the state borders, only the maps are absent', async ({
    page,
  }) => {
    await openHometown(page, '?team=Hope', 'maps/us_states.json');
    await expect(page.locator('#hometown-players tbody tr')).toHaveCount(7);
    await expect(page.locator('#hometown-maps')).toBeHidden();
    await expect(page.locator('#hometown-off-map')).toBeVisible();
    await expect(page.locator('.hometown-band')).toHaveCount(6);
    await expect(page.locator('#hometown-ranking')).toBeVisible();
  });

  test('hometown: works when the browser blocks saved settings', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new Error('blocked');
        },
      });
    });
    await openHometown(page);
    await expect(page.locator('#hometown-team-name')).toHaveText('Near');
    await page.selectOption('#hometown-team-select', 'Hope');
    await expect(page.locator('#hometown-players tbody tr')).toHaveCount(7);
  });

  for (const [size, viewport] of Object.entries(SIZES)) {
    test(`hometown menu: ${size}`, async ({ page }) => {
      await isolate(page);
      await page.setViewportSize(viewport);
      await page.goto('npi.html');
      const reportsLink = page.locator('.dropdown-trigger[href$="reports/"]');
      if (size === 'phone') {
        await page.click('#menuToggle');
        await expect(page.locator('#navMenu')).toHaveClass(/active/);
        await reportsLink.click();
      } else {
        await reportsLink.hover();
      }
      const item = page.locator('#navMenu a[href$="hometown_production.html"]');
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeInViewport({ ratio: 1 });
      if (size === 'phone') {
        expect((await item.boundingBox()).height).toBeGreaterThanOrEqual(44);
      }
      await item.click();
      await expect(page).toHaveURL(/\/hometown_production\.html/);
      await expect(item).toHaveClass(/active/);
      await expect(reportsLink).toHaveClass(/active/);
    });
  }
});
