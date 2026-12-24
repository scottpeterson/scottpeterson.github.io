const { test, expect } = require('@playwright/test');
const path = require('node:path');
const {
  ROOT,
  config,
  pageKeys,
  sportKeys,
  tablePages,
  reports,
  data,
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
const turnOnPreview = page =>
  page.addInitScript(() => localStorage.setItem('d3statlab-preview', 'on'));
const openPage = async (page, url) => {
  if (sportKeys.includes(url.replace('.html', ''))) {
    await turnOnPreview(page);
  }
  await page.goto(url, { waitUntil: 'load' });
  if (config[url.replace('.html', '')]?.dataSource) {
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
      const term = String(rows[5][first]).slice(0, 4).toLowerCase();
      await page.fill('#teamSearch', term);
      expect(await visible(page)).toEqual(
        rows.flatMap((r, i) =>
          String(r[first]).toLowerCase().includes(term) ? [i] : []
        )
      );
      await page.fill('#teamSearch', 'zzzz');
      await expect(page.locator('.no-results')).toBeVisible();
      await page.fill('#teamSearch', '');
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
        const vals = rows.map(r => num(r[p.columnMappings[c]]));
        if (vals.includes(undefined) || vals.includes(null)) {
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
          expect(got, `${c} ${dir}`).toEqual(
            [...vals].sort((a, b) => dir * (a - b))
          );
        }
      }
      // Every column of the publishing tracker has text or blanks. Some sports have
      // only a rating and its rank.
      const least = key === 'publishing_tracker' ? 0 : 3;
      expect(sorted.length).toBeGreaterThanOrEqual(
        p.columns.length === 5 ? 2 : least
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

test('preview switch: labels every page in this browser until it is off', async ({
  page,
}) => {
  await isolate(page);
  const label = page.locator('.preview-label');
  const isOn = () => page.evaluate(() => window.sitePreview.isOn());
  await page.goto('npi.html');
  await expect(label).toHaveCount(0);
  expect(await isOn()).toBe(false);
  await page.goto('preview.html');
  await expect(page.locator('#previewSwitch')).not.toBeChecked();
  await page.getByLabel('Show unreleased pages and sports').check();
  await expect(label).toHaveText('Preview');
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({
    'd3statlab-preview': 'on',
  });
  for (const url of ['index.html', 'npi.html', 'reports/bubble_watch.html']) {
    await page.goto(url);
    await expect(label).toBeVisible();
    expect(await isOn()).toBe(true);
  }
  await label.click();
  await expect(page).toHaveURL(/\/preview\.html$/);
  await expect(page.locator('#previewSwitch')).toBeChecked();
  // A second tab has the switch on too. It changes when this tab clears it.
  const tab = await page.context().newPage();
  await isolate(tab);
  await tab.goto('npi.html');
  await expect(tab.locator('.preview-label')).toBeVisible();
  await tab.evaluate(() =>
    window.addEventListener('sitepreview', () => (window.heard = true))
  );
  await page.locator('#previewSwitch').uncheck();
  await expect(label).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await expect(tab.locator('.preview-label')).toHaveCount(0);
  expect(await tab.evaluate(() => window.heard)).toBe(true);
  await page.goto('npi.html');
  await expect(label).toHaveCount(0);
  // The Back button restores a page and sends pageshow.
  await tab.evaluate(() => {
    localStorage.setItem('d3statlab-preview', 'on');
    window.dispatchEvent(new Event('pageshow'));
  });
  await expect(tab.locator('.preview-label')).toBeVisible();
});
test('preview switch: on a phone, the label covers nothing and the header keeps its height', async ({
  page,
}) => {
  await isolate(page);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('preview.html');
  const box = s => page.locator(s).boundingBox();
  const before = await box('.main-nav');
  await page.locator('#previewSwitch').check();
  const label = await box('.preview-label');
  expect((await box('.main-nav')).height).toBe(before.height);
  for (const s of ['.logo a', '#menuToggle']) {
    const o = await box(s);
    expect(
      label.x + label.width <= o.x ||
        o.x + o.width <= label.x ||
        label.y + label.height <= o.y ||
        o.y + o.height <= label.y,
      s
    ).toBe(true);
  }
  await page.locator('#menuToggle').click();
  await expect(page.locator('#navMenu')).toBeInViewport();
});
test('preview switch: stays off when the browser blocks saved settings', async ({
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
  await page.goto('preview.html');
  // The message area is there before the message, for screen readers.
  await expect(page.getByRole('status')).toHaveCount(1);
  await page.locator('#previewSwitch').click();
  await expect(page.locator('#previewStatus')).toHaveText(
    'This browser blocks saved settings, so the switch stays off.'
  );
  await expect(page.locator('#previewSwitch')).not.toBeChecked();
  await expect(page.locator('.preview-label')).toHaveCount(0);
  expect(problems.filter(p => p.startsWith('page error'))).toEqual([]);
});

// The size of each NCAA tournament in 2026-27 and its automatic bids. The other
// columns are the ones that women's basketball does not have.
const SIMULATIONS = {
  wbb: [64, 43, []],
  bsb: [64, 41, []],
  fb: [40, 29, ['Bye%']],
  fh: [28, 18, ['Bye%']],
  mbb: [64, 43, []],
  mih: [14, 10, ['MedT', 'Bye%']],
  mlax: [40, 26, ['Bye%']],
  msoc: [64, 42, ['MedT']],
  mten: [44, 35, ['Bye%']],
  mvb: [21, 13, ['Bye%']],
  sb: [64, 42, []],
  wih: [13, 7, ['MedT', 'Bye%']],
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

test('sport dropdown: other visitors see no dropdown and no other sport', async ({
  page,
}) => {
  const problems = await isolate(page);
  const requests = [];
  page.on('request', r => requests.push(r.url()));
  await page.goto('season_simulations.html');
  await page.locator('#statsTable.is-loaded').waitFor();
  await expect(page.locator('#sportSelect')).toHaveCount(0);
  await page.goto('mbb/season_simulations.html');
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/season_simulations\.html$/);
  await page.locator('#statsTable.is-loaded').waitFor();
  await expect(page.locator('h1')).toContainText('Women\u0027s Basketball');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#sportSelect')).toHaveCount(0);
  expect(requests.filter(u => /sport-select|sports\.json/.test(u))).toEqual([]);
  expect(problems).toEqual([]);
});
test('sport dropdown: lists every sport by season and remembers the last one', async ({
  page,
}) => {
  const problems = await isolate(page);
  await turnOnPreview(page);
  const select = page.getByRole('combobox', { name: 'Sport' });
  const heading = page.locator('.page-sport');
  const menuLink = page
    .locator('#navMenu a')
    .getByText('Season Simulations', { exact: true });
  await page.goto('npi.html');
  await expect(page.locator('#sportSelect')).toHaveCount(0);
  await menuLink.click();
  await expect(heading).toHaveText('Women\u0027s Basketball');
  await expect(select).toHaveValue('wbb');
  expect(
    await select.evaluate(s =>
      [...s.children].map(g => ({
        season: g.label,
        sports: [...g.children].map(o => ({ code: o.value, name: o.text })),
      }))
    )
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
  await page.goto('season_simulations.html');
  await expect(heading).toHaveText('Women\u0027s Basketball');
  await expect(select).toHaveValue('wbb');

  // The Back button restores a page with the choice that left it, and sends
  // pageshow. The dropdown then has the sport of the page again.
  await page.evaluate(() => {
    document.getElementById('sportSelect').value = 'fb';
    window.dispatchEvent(new Event('pageshow'));
  });
  await expect(select).toHaveValue('wbb');
  expect(problems).toEqual([]);
});

test('sport dropdown: follows the preview switch without a reload', async ({
  page,
}) => {
  const problems = await isolate(page);
  const select = page.locator('#sportSelect');
  const menuLink = page
    .locator('#navMenu a')
    .getByText('Season Simulations', { exact: true });
  const setSwitch = on => page.evaluate(v => window.sitePreview.set(v), on);
  await page.goto('season_simulations.html');
  await page.locator('#statsTable.is-loaded').waitFor();
  await setSwitch(true);
  await expect(select).toBeVisible();
  await setSwitch(false);
  await expect(select).toHaveCount(0);

  await setSwitch(true);
  await select.selectOption('mbb');
  await expect(page.locator('.page-sport')).toHaveText('Men\u0027s Basketball');
  await expect(select).toHaveValue('mbb');
  // The page of another sport is for the preview only. The Back button does not
  // return to it.
  const pages = await page.evaluate(() => history.length);
  await setSwitch(false);
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/season_simulations\.html$/);
  await expect(select).toHaveCount(0);
  expect(await page.evaluate(() => history.length)).toBe(pages);

  await page.goto('npi.html');
  await setSwitch(true);
  await expect(menuLink).toHaveAttribute(
    'href',
    '/mbb/season_simulations.html'
  );
  await setSwitch(false);
  await expect(menuLink).toHaveAttribute('href', 'season_simulations.html');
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
  await turnOnPreview(page);
  await page.goto('npi.html');
  await page.evaluate(k => localStorage.setItem(k, 'mbb'), LAST);
  for (const url of ['index.html', 'reports/bubble_watch.html']) {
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
  await page.locator('#sportSelectScript').waitFor({ state: 'attached' });
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#navMenu a[href*="example"]')).toHaveCount(0);
});

test('sport dropdown: the palette opens main pages from a sport folder', async ({
  page,
}) => {
  await isolate(page);
  await openPage(page, 'mbb/season_simulations.html');
  await page.keyboard.press('Control+k');
  await page
    .locator('.command-palette-item', { hasText: 'Composite Rankings' })
    .click();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/composite_rankings\.html$/);
});

// A key on the dropdown, and then a new choice
async function chooseWithKey(select, key, code, altKey = false) {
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
    await turnOnPreview(page);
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
  await turnOnPreview(page);
  await page.goto('npi.html');
  await page.evaluate(k => localStorage.setItem(k, 'mbb'), LAST);
  await page.route('**/js/main.js*', async r => {
    await new Promise(done => setTimeout(done, 400));
    await r.continue();
  });
  await page.goto('season_simulations.html');
  await page.locator('#sportSelect').waitFor();
  await page.locator('#statsTable.is-loaded').waitFor();
  await expect(page.locator('#navMenu a.active')).toHaveText(
    'Season Simulations'
  );
});

test('sport dropdown: after a key, the choice opens on Enter or when the focus moves', async ({
  page,
}) => {
  await isolate(page);
  await turnOnPreview(page);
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
  await select.waitFor();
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
  await turnOnPreview(page);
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
    await expect(page.locator('#sportSelect')).toHaveCount(0);
    expect(warnings).toEqual([]);
  }
  expect(problems).toEqual([]);
});

test('sport dropdown: it stays away if the list fails or the switch changes first', async ({
  page,
}) => {
  await isolate(page);
  await page.goto('season_simulations.html');
  await page.locator('#statsTable.is-loaded').waitFor();
  let release;
  const wait = new Promise(done => (release = done));
  await page.route('**/data-encoded/sports.json', async r => {
    await wait;
    await r.continue();
  });
  const asked = page.waitForRequest('**/data-encoded/sports.json');
  await page.evaluate(() => window.sitePreview.set(true));
  await asked;
  await page.evaluate(() => window.sitePreview.set(false));
  const came = page.waitForResponse('**/data-encoded/sports.json');
  release();
  await came;
  await page.waitForTimeout(300);
  await expect(page.locator('#sportSelect')).toHaveCount(0);

  await page.unroute('**/data-encoded/sports.json');
  await page.route('**/data-encoded/sports.json', r =>
    r.fulfill({ status: 500 })
  );
  await turnOnPreview(page);
  await page.goto('mbb/season_simulations.html');
  await page.locator('#statsTable.is-loaded').waitFor();
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(/\/mbb\/season_simulations\.html$/);
  await expect(page.locator('#sportSelect')).toHaveCount(0);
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
  await turnOnPreview(page);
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

test('sport dropdown: a browser that blocks saved settings gets the main page', async ({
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
  await page.goto('mbb/season_simulations.html');
  await expect(page).toHaveURL(womens);
  expect(problems).toEqual([]);
});

const ratings = code =>
  code === 'wbb' ? 'team_ratings.html' : `${code}/team_ratings.html`;
const rated = data('sports')
  .flatMap(g => g.sports)
  .filter(s => s.teamRatings)
  .map(s => s.code);
for (const code of rated) {
  test(`ratings of ${code}: formats, legend, and the filter by its own simulations`, async ({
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

    const teams = data(
      code === 'wbb' ? 'seasonSimulations' : `${code}/seasonSimulations`
    );
    const best = teams
      .map(t => t['Med-NPI'])
      .sort((a, b) => b - a)
      .slice(0, 4);
    const want = teams
      .filter(t => t['Med-NPI'] >= best[3])
      .map(t => t.Team)
      .sort();
    const filter = page.locator('select', { hasText: 'Top 4 by median NPI' });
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

const released = /127\.0\.0\.1:\d+\/efficiency_margin\.html$/;
const renamed = /127\.0\.0\.1:\d+\/team_ratings\.html$/;
const ratingsLink = page =>
  page.locator(
    '#navMenu a[href$="efficiency_margin.html"], #navMenu a[href$="team_ratings.html"]'
  );

test('Team Ratings: other visitors keep the Efficiency Margin page', async ({
  page,
}) => {
  const problems = await isolate(page);
  for (const url of [
    'efficiency_margin.html',
    'team_ratings.html',
    'mbb/team_ratings.html',
  ]) {
    await page.goto(url);
    await expect(page).toHaveURL(released);
    await page.locator('#statsTable.is-loaded').waitFor();
    await expect(page.locator('h1')).toContainText('Efficiency Margin');
    await expect(ratingsLink(page)).toHaveText('Efficiency Margin');
    await expect(ratingsLink(page)).toHaveAttribute(
      'href',
      'efficiency_margin.html'
    );
    await expect(page.locator('#sportSelect')).toHaveCount(0);
  }
  expect(problems).toEqual([]);
});

test('Team Ratings: the switch gives the page its new name, and takes it back', async ({
  page,
}) => {
  const problems = await isolate(page);
  const setSwitch = on => page.evaluate(v => window.sitePreview.set(v), on);
  await page.goto('index.html');
  const card = page.locator('.explore-card', { hasText: 'View efficiency' });
  await setSwitch(true);
  await expect(ratingsLink(page)).toHaveText('Team Ratings');
  await expect(ratingsLink(page)).toHaveAttribute('href', '/team_ratings.html');
  await expect(card.locator('h3')).toHaveText('Team Ratings');
  await expect(card.locator('a')).toHaveText('View efficiency');
  await expect(card.locator('a')).toHaveAttribute('href', '/team_ratings.html');
  await setSwitch(false);
  await expect(ratingsLink(page)).toHaveText('Efficiency Margin');
  await expect(ratingsLink(page)).toHaveAttribute(
    'href',
    'efficiency_margin.html'
  );
  await expect(card.locator('h3')).toHaveText('Efficiency Margin');
  await expect(card.locator('a')).toHaveAttribute(
    'href',
    'efficiency_margin.html'
  );

  // A saved link to the released page opens the new one, and the Back button does
  // not return to it.
  await page.goto('efficiency_margin.html');
  await page.locator('#statsTable.is-loaded').waitFor();
  const pages = await page.evaluate(() => history.length);
  await setSwitch(true);
  await expect(page).toHaveURL(renamed);
  await expect(page.locator('h1')).toContainText('Team Ratings');
  await expect(page.locator('#sportSelect')).toHaveValue('wbb');
  await expect(page.locator('#navMenu a.active')).toHaveText('Team Ratings');
  await setSwitch(false);
  await expect(page).toHaveURL(released);
  await expect(page.locator('#navMenu a.active')).toHaveText(
    'Efficiency Margin'
  );
  expect(await page.evaluate(() => history.length)).toBe(pages);
  expect(problems).toEqual([]);
});

test('Team Ratings: it remembers its own sport, and every kind of link opens it', async ({
  page,
}) => {
  const problems = await isolate(page);
  await turnOnPreview(page);
  await page.goto('team_ratings.html');
  await page.locator('#sportSelect').selectOption('mih');
  await expect(page).toHaveURL(/\/mih\/team_ratings\.html$/);
  await expect(page.locator('.page-sport')).toHaveText('Men\u0027s Ice Hockey');
  await expect(page.locator('#sportSelect')).toHaveValue('mih');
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
  await turnOnPreview(page);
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
  await page.locator('#sportSelect').waitFor();
  expect(await options()).toEqual(['mbb', 'wbb']);
  await expect(page.locator('#sportSelect optgroup')).toHaveCount(1);
  await page.goto('fb/team_ratings.html');
  await expect(page).toHaveURL(renamed);
  await page.goto('season_simulations.html');
  await page.locator('#sportSelect').waitFor();
  expect(await options()).toEqual(['mbb', 'wbb', 'fb']);

  // Before the first ratings of the other sports
  await sendList(page, [{ season: 'Winter', sports: [mbb, wbb] }]);
  await page.goto('team_ratings.html');
  await page.locator('#statsTable.is-loaded').waitFor();
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(renamed);
  await expect(page.locator('#sportSelect')).toHaveCount(0);
});

test('Team Ratings: the palette entry opens the new page', async ({ page }) => {
  await isolate(page);
  await openPage(page, 'mbb/team_ratings.html');
  await page.keyboard.press('Control+k');
  await page
    .locator('.command-palette-item', { hasText: 'Efficiency Margin' })
    .click();
  await expect(page).toHaveURL(renamed);
});
