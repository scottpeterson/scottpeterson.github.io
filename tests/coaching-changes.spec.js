const { test, expect } = require('@playwright/test');
const { config, isolate } = require('./helpers');

// The Division III Head Coaching Changes page, with rows that do not change
const change = (season, name, previous, from, to, rest = {}) => ({
  season,
  new: name ? [{ name }] : [],
  previous: previous ? [{ name: previous, from, to }] : [],
  ...rest,
});
const FILE = {
  season: '2026-27',
  sports: {
    wbb: {
      Hope: [
        change('2026-27', 'Ann Lee', 'Pat Doe', '2019-20', '2025-26'),
        change('2019-20', 'Pat Doe', 'Kim Poe', '2010-11', '2018-19'),
      ],
      Alma: [
        change('2025-26', '', 'Jo Fox', '2024-25', '2024-25', {
          with: [{ name: 'Sam Roe' }],
        }),
      ],
    },
    fb: {
      Alma: [
        change('2026-27', 'Max <b>Orr</b>', '', '', '', {
          with: [{ name: 'Lou Day' }],
        }),
      ],
    },
  },
};

async function openPage(page, answer = { json: FILE }) {
  await isolate(page);
  await page.route('**/data/coachingChanges.json', r => r.fulfill(answer));
  await page.goto('coaching_changes.html');
}

test.describe('coaching changes page', () => {
  test.skip(!('coaching_changes' in config), 'the source file is absent');

  test('a sport and a season choose the rows', async ({ page }) => {
    await openPage(page);
    const season = page.getByLabel('Season');
    const headings = page.locator('main h2');
    const rows = page.locator('main tr');
    await expect(season).toHaveValue('2026-27');
    await expect(season.locator('option')).toHaveText([
      '2026-27',
      '2025-26',
      '2019-20',
    ]);
    await expect(headings).toHaveText([
      'Football1',
      'Women\u0027s Basketball1',
    ]);
    await expect(page.getByRole('status')).toHaveText('2 changes');
    await expect(rows.nth(1)).toContainText('Max <b>Orr</b>');
    await page.getByLabel('Sport').selectOption('wbb');
    await expect(headings).toHaveText(['Women\u0027s Basketball1']);
    await expect(page.getByRole('status')).toHaveText('1 change');
    await season.selectOption('2025-26');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1).locator('th')).toHaveText('Alma');
    await expect(rows.nth(1).locator('td')).toContainText([
      'Sam Roe stays',
      'Jo Fox 2024-25',
    ]);
  });

  test('a search covers each season, and its end shows the earlier season', async ({
    page,
  }) => {
    await openPage(page);
    const season = page.getByLabel('Season');
    const search = page.getByLabel('School or coach');
    const rows = page.locator('main tbody tr');
    const inSearch = async () => {
      await expect(rows).toHaveCount(2);
      await expect(rows.locator('th')).toHaveText(['Hope', 'Hope']);
      await expect(rows.nth(1).locator('td').first()).toContainText('2019-20');
      await expect(season).toBeDisabled();
      await expect(season.locator('option:checked')).toHaveText('All seasons');
      await expect(
        page.getByRole('columnheader', { name: 'Season' })
      ).toBeVisible();
    };
    await season.selectOption('2025-26');
    await search.fill('h');
    // Longer than the delay after the last key
    await page.waitForTimeout(300);
    await expect(rows.locator('th')).toHaveText(['Alma']);
    await expect(season).toBeEnabled();
    await search.fill('hope');
    await inSearch();
    await search.fill('');
    await expect(rows.locator('th')).toHaveText(['Alma']);
    await expect(season).toBeEnabled();
    await expect(season).toHaveValue('2025-26');
    await expect(season.locator('option')).toHaveCount(3);
    await expect(
      page.getByRole('columnheader', { name: 'Season' })
    ).toHaveCount(0);

    // A browser can restore the text of the field before the script of the page runs.
    await page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        const field = document.getElementById('coaching-search');
        if (field) {
          field.value = 'hope';
          observer.disconnect();
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.reload();
    await expect(search).toHaveValue('hope');
    await inSearch();
  });

  test('a choice with no row has a text', async ({ page }) => {
    await openPage(page);
    const status = page.getByRole('status');
    const search = page.getByLabel('School or coach');
    const sport = page.getByLabel('Sport');
    await search.fill(' xyz ');
    await expect(status).toHaveText('No head coaching changes match "xyz".');
    await expect(status).toBeInViewport();
    await sport.selectOption('fb');
    await expect(status).toHaveText(
      'No head coaching changes in Football match "xyz".'
    );
    await search.fill('');
    await sport.selectOption('wih');
    await expect(status).toHaveText(
      'No head coaching changes in Women\u0027s Ice Hockey in 2026-27.'
    );
    // A season never breaks across two lines.
    await expect(status.locator('.season')).toHaveText('2026-27');
    await expect(page.locator('main table')).toHaveCount(0);
  });

  test('a phone shows a block of lines for each change', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPage(page);
    await page.getByLabel('School or coach').fill('alma');
    await expect(page.getByLabel('Season')).toBeDisabled();
    const rows = page.locator('main tbody tr');
    await expect(rows).toHaveCount(2);
    const lines = async row =>
      (await row.innerText()).split('\n').filter(line => line.trim());
    expect(await lines(rows.nth(0))).toEqual([
      'Alma',
      'Season: 2026-27',
      'New: Max <b>Orr</b>',
      'Joins Lou Day',
    ]);
    expect(await lines(rows.nth(1))).toEqual([
      'Alma',
      'Season: 2025-26',
      'Sam Roe stays',
      'Previous: Jo Fox 2024-25',
    ]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBe(390);
  });

  test('a small tablet keeps each text inside its column', async ({ page }) => {
    await page.setViewportSize({ width: 601, height: 844 });
    await openPage(page);
    await page.getByLabel('School or coach').fill('hope');
    await expect(page.getByLabel('Season')).toBeDisabled();
    const cells = page.locator('main tbody').locator('th, td');
    await expect(cells).toHaveCount(8);
    expect(
      await cells.evaluateAll(all =>
        all.filter(cell => cell.scrollWidth > cell.clientWidth)
      )
    ).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBe(601);
  });

  test('a file that does not load has an error text', async ({ page }) => {
    await openPage(page, { status: 500, body: '' });
    await expect(page.getByRole('alert')).toHaveText(
      'The head coaching changes did not load. Reload the page.'
    );
    await expect(page.getByLabel('Season')).toBeHidden();
    await expect(page.getByText('Loading head coaching')).toBeHidden();
  });
});
