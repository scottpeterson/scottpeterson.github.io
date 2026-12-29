const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, reports, isolate } = require('./helpers');

const hasButton = file =>
  fs.readFileSync(path.join(ROOT, file), 'utf8').includes('data-copy=');
const rankings = [
  'npi',
  'season_simulations',
  'current_season_rankings',
  'conference_rankings',
  'composite_rankings',
  'team_ratings',
  'strength_of_schedule',
  'transfers',
  'mbb/npi',
  'wvb/team_ratings',
].map(key => `${key}.html`);
const copied = reports.map(r => `reports/${r}`).filter(hasButton);

// Record each text and each box of the picture, and the size of the PNG file.
async function visit(page, url, canCopy = true) {
  await page.addInitScript(can => {
    window.drawn = [];
    window.squeezed = [];
    window.inks = {};
    window.outside = [];
    window.logos = 0;
    const fill = CanvasRenderingContext2D.prototype.fillRect;
    CanvasRenderingContext2D.prototype.fillRect = function (...rect) {
      window.ground ??= this.fillStyle;
      fill.apply(this, rect);
    };
    const draw = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
      window.drawn.push(text);
      window.inks[text] = this.fillStyle;
      const { x, y } = this.getTransform().transformPoint(
        new DOMPoint(...rest)
      );
      const { width, height } = this.canvas;
      if (x < 0 || y < 0 || x >= width || y >= height) {
        window.outside.push(text);
      }
      const room = rest[2] ?? Infinity;
      if (this.measureText(text).width > room * 1.03 + 1) {
        window.squeezed.push(text);
      }
      draw.call(this, text, ...rest);
    };
    const drawImage = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...image) {
      window.logos += 1;
      drawImage.apply(this, image);
    };
    navigator.clipboard.write = async items => {
      if (can === false) {
        throw new Error('not allowed');
      }
      const blob = await items[0].getType('image/png');
      const { width, height } = await createImageBitmap(blob);
      window.picture = { width, height, bytes: blob.size };
    };
  }, canCopy);
  const problems = await isolate(page);
  await page.goto(url, { waitUntil: 'load' });
  if (url.startsWith('reports/') === false) {
    await page.locator('#statsTable.is-loaded').waitFor();
  }
  return problems;
}

async function copy(page, label = 'Copied') {
  await page.evaluate(() => {
    window.drawn = [];
  });
  await page.locator('.copy-image').click();
  await expect(page.locator('.copy-image')).toHaveText(label);
  return page.evaluate(() => window.drawn);
}

test('copy image: each report has the button, but not a tool', () => {
  expect(
    reports.filter(r => copied.includes(`reports/${r}`) === false)
  ).toEqual([
    'index.html',
    'npi_calculator.html',
    'schedule_builder.html',
    'tournament_field_infographic.html',
  ]);
});

for (const url of [...rankings, ...copied]) {
  test(`copy image: ${url} makes a picture with its title and the address`, async ({
    page,
  }) => {
    const problems = await visit(page, url);
    // The games of this report are of one day. The other days have no rows.
    const hasRows = await page.evaluate(() => {
      const area = document.querySelector(
        document.querySelector('.copy-image').dataset.copy
      );
      return (
        area.querySelector('table') === null ||
        area.querySelector('tbody tr') !== null
      );
    });
    if (hasRows === false) {
      expect(await copy(page, 'No rows')).toEqual([]);
      return;
    }
    const drawn = await copy(page);
    const title = await page.locator('h1').innerText();
    expect(drawn[0]).toBe(title.replace(/\s+/g, ' ').trim());
    expect(drawn.at(-1)).toBe('thed3statlab.com');
    expect(drawn.length).toBeGreaterThan(40);
    const { width, height } = await page.evaluate(() => window.picture);
    expect(width).toBeGreaterThan(1200);
    expect(width).toBeLessThan(3200);
    expect(height).toBeGreaterThan(800);
    expect(await page.evaluate(() => window.squeezed)).toEqual([]);
    expect(await page.evaluate(() => window.outside)).toEqual([]);
    const season = (await page.locator('main').innerText()).match(
      /\d{4}-\d\d(?= season)/
    );
    if (season) {
      expect(`${title} ${drawn[1]}`).toContain(season[0]);
    }
    await expect(page.locator('iframe')).toHaveCount(0);
    expect(problems).toEqual([]);
  });
}

test('copy image: the picture has the filter, the sort, and at most 25 rows', async ({
  page,
}) => {
  await visit(page, 'npi.html');
  const everyTeam = await copy(page);
  expect(everyTeam[1]).toMatch(/^First 25 of \d+\. Updated /);
  const conferences = await page
    .locator('#statsTable tbody tr')
    .evaluateAll(rows => rows.slice(0, 25).map(r => r.cells[1].textContent));
  expect(everyTeam.filter(t => t === 'NESCAC')).toHaveLength(
    conferences.filter(c => c.trim() === 'NESCAC').length
  );

  await expect(page.locator('.copy-image')).toHaveText('Copy image', {
    timeout: 3000,
  });
  await page.locator('#conferenceFilter').selectOption('MIAA');
  await page.locator('#statsTable th').first().click();
  const shown = await page
    .locator('#statsTable tbody tr')
    .evaluateAll(rows =>
      rows
        .filter(r => r.getClientRects().length > 0)
        .map(r => r.cells[0].textContent.trim())
    );
  await expect(page.locator('.copy-image')).toHaveText('Copy image');
  const oneConference = await copy(page);
  expect(oneConference[1]).toMatch(/^MIAA\. Updated /);
  expect(oneConference.filter(t => shown.includes(t))).toEqual(shown);
  expect(oneConference).not.toContain('NESCAC');
});

test('copy image: a wide table keeps its last columns', async ({ page }) => {
  await visit(page, 'composite_rankings.html');
  const composite = await copy(page);
  expect(composite).toContain('OVR_RANK');
  expect(composite).toContain('Stdev');
  await visit(page, 'season_simulations.html');
  expect(await copy(page)).toContain('Top16%');
});

for (const url of ['npi.html', 'reports/bubble_watch.html']) {
  test(`copy image: ${url} makes the same picture on a phone`, async ({
    browser,
  }) => {
    const pictures = [];
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      await visit(page, url);
      const drawn = await copy(page);
      pictures.push({ drawn, ...(await page.evaluate(() => window.picture)) });
      await page.close();
    }
    expect(pictures[1]).toEqual(pictures[0]);
  });
}

test('copy image: a browser that cannot copy saves the file', async ({
  page,
}) => {
  await visit(page, 'mbb/npi.html', false);
  const download = page.waitForEvent('download');
  await copy(page, 'Saved');
  expect((await download).suggestedFilename()).toBe('npi.png');
});

test('copy image: a dark report makes a dark picture that is readable', async ({
  page,
}) => {
  await visit(page, 'reports/bubble_watch.html');
  await page.locator('button[data-theme="dark"]').click();
  await copy(page);
  const names = page.locator('.report-bubble_watch tbody td:nth-child(2)');
  const [name] = await names
    .first()
    .innerText()
    .then(text => text.split('\n'));
  const color = await names
    .first()
    .evaluate(cell => getComputedStyle(cell).color);
  expect(color).toBe('rgb(255, 255, 255)');
  expect(await page.evaluate(text => window.inks[text], name)).toBe('#ffffff');
  expect(await page.evaluate(() => window.ground)).toBe('#1a1a2e');
});

test('copy image: a search with no team copies nothing', async ({ page }) => {
  await visit(page, 'npi.html');
  await page.locator('#teamSearch').fill('zzzz');
  expect(await copy(page, 'No rows')).toEqual([]);
});

test('copy image: a ballot has the logos of its teams', async ({ page }) => {
  await visit(page, 'reports/d3hoops_ballots.html');
  const logos = await page.locator('.ballot-cols img').count();
  expect(logos).toBeGreaterThan(20);
  await copy(page);
  expect(await page.evaluate(() => window.logos)).toBe(logos);
});

test('copy image: the picture names the search', async ({ page }) => {
  await visit(page, 'npi.html');
  await page.locator('#teamSearch').fill('Hope');
  expect((await copy(page))[1]).toMatch(/^"Hope"\. Updated /);
});

const reportFilters = [
  [
    'best_nonconference_games',
    async page => {
      await page.locator('#search').fill('Hope');
      await page.locator('#lev-presets button').nth(1).click();
    },
    '"Hope", Minimum average leverage: 3+',
  ],
  [
    'best_nonconference_games',
    page => page.locator('#date-from').fill('2027-01-01'),
    'From 2027-01-01, First 25 of',
  ],
  [
    'bubble_watch',
    page => page.locator('[data-filter="must"]').click(),
    'Games today: Must-win',
  ],
  [
    '16th_win_countdown',
    page => page.locator('#low-alwyni-chip').click(),
    'NPI top 70, ALWYNI under 15%',
  ],
  ['top25_schedule_quality', () => {}, 'Teams #1-#10'],
];
reportFilters.forEach(([name, choose, expected], i) => {
  test(`copy image: ${name} names its filter or its part ${i}`, async ({
    page,
  }) => {
    await visit(page, `reports/${name}.html`);
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await choose(page);
    const rows = await page
      .locator('.report-wrapper tbody tr')
      .evaluateAll(all => all.some(row => row.getClientRects().length > 0));
    const drawn = await copy(page, rows ? 'Copied' : 'No rows');
    if (rows) {
      expect(drawn[1]).toContain(expected);
      expect(drawn[1]).not.toMatch(/Theme|Dark|Light/);
    }
  });
});

test('copy image: the season is in the picture one time', async ({ page }) => {
  await visit(page, 'transfers.html');
  await page.locator('.table-controls select').first().selectOption('2025-26');
  await expect(page.locator('h1')).toContainText('2025-26');
  const drawn = (await copy(page)).join(' ');
  expect(drawn.match(/2025-26/g)).toHaveLength(1);
});

test('copy image: the picture has the time of the sport on the screen', async ({
  page,
}) => {
  await visit(page, 'reports/d3hoops_schedule_report.html');
  await page.selectOption('#scheduleSport', 'mbb');
  await page.evaluate(() => {
    const line = document.querySelector('.tourney-update[data-sport="mbb"]');
    line.textContent = 'Updated January 2, 2026, 3:04 AM ET';
  });
  expect((await copy(page))[1]).toMatch(/Updated January 2, 2026, 3:04 AM ET$/);
});

test('copy image: two quick clicks make one picture', async ({ page }) => {
  await visit(page, 'npi.html');
  const count = await page.evaluate(async () => {
    const button = document.querySelector('.copy-image');
    button.click();
    button.click();
    return document.querySelectorAll('iframe').length;
  });
  expect(count).toBe(1);
});

test('copy image: a font that never arrives does not stop the picture', async ({
  page,
}) => {
  await visit(page, 'npi.html');
  const body = [400, 600]
    .map(
      weight => `@font-face { font-family: "IBM Plex Sans"; font-weight: ${weight};
        src: url("https://fonts.gstatic.com/slow.woff2"); }`
    )
    .join('');
  await page.route('https://fonts.googleapis.com/**', r =>
    r.fulfill({ status: 200, contentType: 'text/css', body })
  );
  await page.route('**/slow.woff2', () => {});
  await page.reload({ waitUntil: 'commit' });
  await page.locator('#statsTable.is-loaded').waitFor();
  await page.locator('.copy-image').click();
  await expect(page.locator('.copy-image')).toHaveText('Copying');
  await expect(page.locator('.copy-image')).toHaveText('Copied', {
    timeout: 12000,
  });
  await expect(page.locator('iframe')).toHaveCount(0);
});

test('copy image: a table that did not load is not copied', async ({
  page,
}) => {
  await visit(page, 'npi.html');
  await page.evaluate(() => {
    document.querySelector('#statsTable tbody').innerHTML =
      '<tr><td class="table-load-error">Unable to load</td></tr>';
  });
  expect(await copy(page, 'Not copied')).toEqual([]);
});
