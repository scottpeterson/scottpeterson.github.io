const { test, expect } = require('@playwright/test');
const {
  config,
  pageKeys,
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
const openPage = async (page, url) => {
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
      // Every column of the publishing tracker has text or blanks.
      expect(sorted.length).toBeGreaterThanOrEqual(
        key === 'publishing_tracker' ? 0 : 3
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
