const { test, expect } = require('@playwright/test');
const { config, isolate } = require('./helpers');

// The Division III Membership Changes page, with rows that do not change
const SOURCE = { name: 'NCAA', url: 'https://ncaa.example/a' };
const row = (sport, conference, teams, nextTeams, rest = {}) => ({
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
const FILE = {
  season: '2026-27',
  sports: {
    wbb: 'Women\u0027s Basketball',
    mbb: 'Men\u0027s Basketball',
    fb: 'Football',
    sb: 'Softball',
    wsoc: 'Women\u0027s Soccer',
    msoc: 'Men\u0027s Soccer',
    wvb: 'Women\u0027s Volleyball',
  },
  moves: [
    {
      season: '2027-28',
      school: 'Penn St. Brandywine',
      kind: 'conference',
      from: 'Division II',
      to: 'MAC Commonwealth',
      sports: ['wbb', 'mbb', 'wsoc'],
      note: 'New teams',
      source: SOURCE,
    },
  ],
  path: [
    {
      school: 'Johnson & Wales Charlotte',
      stages: { '2026-27': '2', '2027-28': '3', '2028-29': 'member' },
      source: SOURCE,
    },
  ],
  watch: [
    row('wbb', 'SAA', 7, 6),
    row('mbb', 'SAA', 7, 6),
    row('mbb', 'C2C', 5, 7, {
      bid: false,
      official: false,
      unannounced: ['Keuka'],
      note: 'A note',
      source: SOURCE,
    }),
  ],
  history: [],
  bidLists: [{ sport: 'mbb', season: '2025-26', url: SOURCE.url }],
};
const C2C = 'C2C, Men\u0027s Basketball: 7 teams, No bid now';
const SAA = 'SAA, Women\u0027s Basketball: 6 teams, At 6';

async function openPage(page, answer = { json: FILE }) {
  await isolate(page);
  await page.route('**/data/membership.json', r => r.fulfill(answer));
  await page.goto('membership.html');
}

test.describe('membership page', () => {
  test.skip(!('membership' in config), 'the source file is absent');

  test('the bid history opens, switches, and closes', async ({ page }) => {
    await openPage(page);
    const c2c = page.getByRole('button', { name: C2C });
    const saa = page.getByRole('button', { name: SAA });
    const history = page.locator('.membership-history');
    await c2c.click();
    await expect(history).toHaveCount(1);
    await expect(history.locator('h3')).toHaveText('C2C Men\u0027s Basketball');
    await expect(c2c).toHaveAttribute('aria-expanded', 'true');
    await saa.click();
    await expect(history.locator('h3')).toHaveText(
      'SAA Women\u0027s Basketball'
    );
    await expect(c2c).toHaveAttribute('aria-expanded', 'false');
    await saa.click();
    await expect(history).toHaveCount(0);
    await c2c.click();
    await history.getByRole('link', { name: 'NCAA list' }).focus();
    await page.keyboard.press('Escape');
    await expect(history).toHaveCount(0);
    await expect(c2c).toBeFocused();
  });

  test('a sport has its own table and closes the history', async ({ page }) => {
    await openPage(page);
    await page.getByRole('button', { name: C2C }).click();
    await page.locator('#membership-sport').selectOption('mbb');
    await expect(page.locator('.membership-history')).toHaveCount(0);
    await expect(page.locator('#membership-watch tr')).toHaveText([
      'Conference2026-272027-28',
      'SAA7SAA, Men\u0027s Basketball: 6 teams, At 6',
      'C2C5C2C, Men\u0027s Basketball: 7 teams, No bid now',
    ]);
  });

  test('a phone does not scroll the page to the side', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPage(page);
    await page.getByRole('button', { name: C2C }).click();
    await expect(page.locator('.membership-history')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBe(390);
  });

  test('a file that does not load has an error text', async ({ page }) => {
    await openPage(page, { status: 500, body: '' });
    await expect(page.getByRole('alert')).toHaveText(
      'The membership data did not load. Reload the page.'
    );
    await expect(page.locator('#membership-content')).toBeHidden();
  });
});
