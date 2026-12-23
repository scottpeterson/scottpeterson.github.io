// Compare every page of the working tree with a git ref. Same data, clock and browser on both sides.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  http = require('node:http');
const { execFileSync } = require('node:child_process');
const { chromium } = require('@playwright/test');
const { PNG } = require('pngjs');
const { pageKeys, reports, ROOT } = require('../tests/helpers');
const git = (...args) =>
  execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).trim();
const ref = process.argv[2] || git('merge-base', 'HEAD', 'origin/main');
const TRIES = 5;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'site-base-'));
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};
const serve = root =>
  new Promise(res => {
    const s = http.createServer((q, r) => {
      const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
      const base = p.startsWith('/data') ? tmp : root;
      const f = path.join(base, p.endsWith('/') ? p + 'index.html' : p);
      if (!f.startsWith(base) || !fs.existsSync(f)) {
        r.writeHead(404);
        return r.end();
      }
      r.writeHead(200, {
        'content-type': TYPES[path.extname(f)] || 'application/octet-stream',
      });
      fs.createReadStream(f).pipe(r);
    });
    s.listen(0, '127.0.0.1', () => res(s));
  });
const firstChange = (a, b, label) => {
  const x = a.split('\n'),
    y = b.split('\n');
  const i = x.findIndex((line, n) => line !== y[n]);
  const n = i < 0 ? x.length : i;
  return `${label} line ${n}: ${JSON.stringify(x[n])} -> ${JSON.stringify(y[n])}`;
};
// Returns the difference between two views of a page, or an empty string.
const difference = (a, b) => {
  if (a.status !== b.status) {
    return `status ${a.status} -> ${b.status}`;
  }
  if (a.text !== b.text) {
    return firstChange(a.text, b.text, 'text');
  }
  if (a.code !== b.code) {
    return firstChange(a.code, b.code, 'html');
  }
  if (a.png.equals(b.png)) {
    return '';
  }
  const p = PNG.sync.read(a.png),
    q = PNG.sync.read(b.png);
  if (p.width !== q.width || p.height !== q.height) {
    return `size ${p.width}x${p.height} -> ${q.width}x${q.height}`;
  }
  let n = 0,
    max = 0;
  for (let i = 0; i < p.data.length; i++) {
    const d = Math.abs(p.data[i] - q.data[i]);
    // Gradients vary by 1 level between runs.
    if (d > 1) {
      n++;
      max = Math.max(max, d);
      i |= 3;
    }
  }
  return n > 100 || max > 3 ? `${n} pixels, largest change ${max}` : '';
};
(async () => {
  let servers = [],
    browser;
  try {
    execFileSync('/bin/sh', [
      '-c',
      'git -C "$1" archive "$2" | tar -x -C "$3"',
      'sh',
      ROOT,
      ref,
      tmp,
    ]);
    servers = [await serve(tmp), await serve(ROOT)];
    browser = await chromium.launch();
    const ls = f =>
      fs.existsSync(path.join(tmp, f)) || fs.existsSync(path.join(ROOT, f));
    const jobs = [
      ...pageKeys.map(k => `${k}.html`),
      ...reports.map(r => `reports/${r}`),
    ]
      .filter(ls)
      .filter(u => new RegExp(process.env.ONLY || '').test(u))
      .flatMap(u => [
        [u, 1280],
        [u, 390],
      ]);
    const out = [];
    const shot = async (width, port, url) => {
      const ctx = await browser.newContext({
        viewport: { width, height: 900 },
        reducedMotion: 'reduce',
        timezoneId: 'America/New_York',
      });
      const page = await ctx.newPage();
      await page.route(
        u => u.hostname !== '127.0.0.1',
        r => r.fulfill({ status: 200, contentType: 'text/css', body: '' })
      );
      await page.clock.setFixedTime(new Date('2026-12-23T17:00:00Z'));
      const resp = await page.goto(`http://127.0.0.1:${port}/${url}`, {
        waitUntil: 'networkidle',
      });
      // odac.html averages random draws after it loads.
      await page.waitForFunction(
        () =>
          !document
            .getElementById('avg-note')
            ?.textContent.startsWith('Averaging')
      );
      await page.evaluate(() => {
        for (const e of document.querySelectorAll('.last-updated')) {
          e.textContent = 'Updated DATE';
        }
      });
      const text = await page.evaluate(() => document.body.innerText);
      const code = (
        await page.evaluate(() => document.documentElement.outerHTML)
      )
        .replace(/\s+/g, ' ')
        .replace(/ ?([<>]) ?/g, '$1')
        .replace(/></g, '>\n<');
      const height = Math.min(
        4000,
        await page.evaluate(() => document.documentElement.scrollHeight)
      );
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(300);
      const png = await page.screenshot({ animations: 'disabled' });
      await ctx.close();
      return { status: resp.status(), text, code, png };
    };
    await Promise.all(
      [0, 1, 2].map(async () => {
        for (let j; (j = jobs.shift());) {
          const [url, width] = j;
          // Chromium can draw an unchanged page in two ways, 1px apart. Compare
          // each view with every view of the other side.
          const before = [],
            after = [];
          let found = '';
          for (let n = 0; n < TRIES; n++) {
            const [a, b] = await Promise.all(
              servers.map(s => shot(width, s.address().port, url))
            );
            before.push(a);
            after.push(b);
            found = difference(a, b);
            if (
              !found ||
              before.some(x => !difference(x, b)) ||
              after.some(x => !difference(a, x))
            ) {
              found = '';
              break;
            }
          }
          if (found) {
            out.push(`${url} ${width}: ${found}`);
          }
        }
      })
    );
    console.log(out.length ? out.sort().join('\n') : 'no page changed');
    process.exitCode = out.length ? 1 : 0;
  } finally {
    if (browser) {
      await browser.close();
    }
    servers.forEach(s => s.close());
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})();
