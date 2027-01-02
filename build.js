#!/usr/bin/env node

// build.js: a simple build system that generates HTML pages from templates.
//
// Data obfuscation: the build encodes the raw JSON files in /data/ into
// obfuscated copies in /data-encoded/. The encoding uses XOR (exclusive or) with
// a rotating key, followed by base64. The encoding deters casual scraping. It
// also makes it harder for LLMs to parse the data from network requests.
//
// The client-side data-loader.js contains the matching decode function.

const fs = require('fs').promises;
const { watch } = require('fs');
const path = require('path');
const prettier = require('prettier');
const {
  sportPages,
  bracketWords,
  dropPagesWithNoSource,
} = require('./lib/sport-pages');
const { siteHead } = require('./lib/site-head');
const { formatUpdated } = require('./js/format-updated.js');
const {
  seasonYear,
  seasonNote,
  fieldNote,
  reportNote,
  seasonDescription,
} = require('./lib/season-year');

// Obfuscation key - used for XOR encoding
// This isn't cryptographic security, just obfuscation to deter casual scraping
const OBFUSCATION_KEY = 'D3StatLab2025';

const SITE_URL = 'https://thed3statlab.com';
// The server also gives a page at its address without .html. Search engines then use this
// address.
const pageAddress = key =>
  key === 'index' ? `${SITE_URL}/` : `${SITE_URL}/${key}.html`;

// The reports of reports/ about more than one sport, with their names in the menu.
// They are below the heading All Sports.
const ALL_SPORTS_REPORTS = {
  'd3hoops_schedule_report.html': 'Basketball Daily Schedule',
};

class TemplateEngine {
  constructor() {
    this.templates = {};
    this.config = {};
  }

  // Write generated HTML, formatted through Prettier first.
  //
  // INTENT, a root-cause fix: the pre-commit hook runs `prettier --write` on
  // committed HTML, so the files in git are Prettier-formatted. If the build
  // emitted RAW HTML, every `npm run build` would show phantom whitespace diffs
  // against those committed files until the hook reformatted them.
  //
  // This function runs the same Prettier, with the project's .prettierrc resolved
  // per file. So the build's output is byte-identical to what the hook produces.
  // Rebuilding is then idempotent and safe to run anytime with zero churn. Always
  // use this for HTML instead of fs.writeFile. If Prettier can't parse the output
  // (a syntax bug in a template), fail loudly instead of shipping malformed HTML
  // without notice.
  async writeHtml(filepath, html) {
    const options = await prettier.resolveConfig(filepath);
    const formatted = await prettier.format(html, { ...options, filepath });
    await fs.mkdir(path.dirname(filepath), { recursive: true });
    await fs.writeFile(filepath, formatted, 'utf8');
  }

  // Encode data using XOR + base64 obfuscation
  // This makes the data unreadable without the decode function
  encodeData(jsonString) {
    const keyBytes = OBFUSCATION_KEY.split('').map(c => c.charCodeAt(0));
    const dataBytes = Buffer.from(jsonString, 'utf8');
    const encoded = Buffer.alloc(dataBytes.length);

    for (let i = 0; i < dataBytes.length; i++) {
      encoded[i] = dataBytes[i] ^ keyBytes[i % keyBytes.length];
    }

    return encoded.toString('base64');
  }

  // Convert the distances CSV to JSON for the data pipeline.
  // It reads data/calculated_distances.csv and writes data/distances.json in this shape:
  //   { teams: [...sorted unique names...], distances: { "SchoolA|SchoolB": { miles, source } } }
  // Keys are sorted alphabetically, so a lookup works in both directions without duplicates.
  async convertDistancesCSV() {
    const csvPath = 'data/calculated_distances.csv';
    try {
      await fs.access(csvPath);
    } catch {
      console.log('ℹ️  No distances CSV found, skipping conversion');
      return;
    }

    const raw = await fs.readFile(csvPath, 'utf8');
    const lines = raw.trim().split('\n');
    // Skip header row
    const teamSet = new Set();
    const distances = {};

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',');
      if (cols.length < 5) {
        continue;
      }

      const schoolA = cols[0].trim();
      const schoolB = cols[1].trim();
      const miles = parseFloat(cols[2]);
      const source = cols[4].trim();

      teamSet.add(schoolA);
      teamSet.add(schoolB);

      // Alphabetically-sorted key ensures bidirectional lookup
      const key = [schoolA, schoolB].sort().join('|');
      distances[key] = { miles, source };
    }

    const teams = Array.from(teamSet).sort();
    const json = JSON.stringify({ teams, distances });
    await fs.writeFile('data/distances.json', json, 'utf8');
    console.log(
      `✓ Converted distances CSV to JSON (${teams.length} teams, ${Object.keys(distances).length} pairs)`
    );
  }

  // Encode all JSON files from /data/ to /data-encoded/. The files of one sport
  // are in a folder, for example data/mbb/seasonSimulations.json.
  async encodeDataFiles() {
    const dataDir = 'data';
    const encodedDir = 'data-encoded';

    try {
      // Ensure encoded directory exists
      await fs.mkdir(encodedDir, { recursive: true });

      // Read all JSON files from data directory
      const files = await fs.readdir(dataDir, { recursive: true });
      const jsonFiles = files.filter(f => f.endsWith('.json'));

      console.log(`\n🔐 Encoding ${jsonFiles.length} data files...`);

      for (const file of jsonFiles) {
        const sourcePath = path.join(dataDir, file);
        const destPath = path.join(encodedDir, file);

        // Read raw JSON
        const rawData = await fs.readFile(sourcePath, 'utf8');

        // Encode the data
        const encodedData = this.encodeData(rawData);

        await fs.mkdir(path.dirname(destPath), { recursive: true });

        // Write encoded version (wrapped in JSON for consistent fetch handling)
        await fs.writeFile(
          destPath,
          JSON.stringify({ _encoded: encodedData }),
          'utf8'
        );

        console.log(`  ✓ Encoded ${file}`);
      }

      console.log('✓ Data encoding complete');
    } catch (error) {
      console.error('Error encoding data files:', error);
      throw error;
    }
  }

  // Load templates
  async loadTemplates() {
    try {
      this.templates.base = await fs.readFile('templates/base.html', 'utf8');
      this.templates.tablePage = await fs.readFile(
        'templates/table-page.html',
        'utf8'
      );
      this.templates.homeContent = await fs.readFile(
        'templates/home-content.html',
        'utf8'
      );
      this.templates.contactPage = await fs.readFile(
        'templates/contact-page.html',
        'utf8'
      );
      this.templates.premiumPage = await fs.readFile(
        'templates/premium-page.html',
        'utf8'
      );
      this.templates.premiumMultiPage = await fs.readFile(
        'templates/premium-multi-page.html',
        'utf8'
      );
      this.templates.premiumAudience = await fs.readFile(
        'templates/premium-audience.html',
        'utf8'
      );
      this.templates.simplePage = await fs.readFile(
        'templates/simple-page.html',
        'utf8'
      );
      this.templates.distancesPage = await fs.readFile(
        'templates/distances-page.html',
        'utf8'
      );
      this.templates.ryanPage = await fs.readFile(
        'templates/ryan-page.html',
        'utf8'
      );
      this.templates.bracketBuilderPage = await fs.readFile(
        'templates/bracket-builder-page.html',
        'utf8'
      );
      this.templates.hometownPage = await fs.readFile(
        'templates/hometown-production-page.html',
        'utf8'
      );
      this.templates.membershipPage = await fs.readFile(
        'templates/membership-page.html',
        'utf8'
      );
      this.templates.coachingChangesPage = await fs.readFile(
        'templates/coaching-changes-page.html',
        'utf8'
      );
      this.templates.privacyPage = await fs.readFile(
        'templates/privacy-page.html',
        'utf8'
      );
      this.templates.referencePage = await fs.readFile(
        'templates/reference-page.html',
        'utf8'
      );
      this.templates.homeHero = await fs.readFile(
        'templates/home-hero.html',
        'utf8'
      );
      this.templates.appHero = await fs.readFile(
        'templates/app-hero.html',
        'utf8'
      );
      this.templates.appContent = await fs.readFile(
        'templates/app-content.html',
        'utf8'
      );
      console.log('✓ Templates loaded');
    } catch (error) {
      console.error('Error loading templates:', error);
      throw error;
    }
  }

  // Load configuration
  async loadConfig() {
    try {
      const configData = await fs.readFile('config/pages.json', 'utf8');
      this.config = JSON.parse(configData);
      // The pages of the other sports, for example 'mbb/season_simulations'
      Object.assign(this.config, sportPages(this.config, '.'));
      dropPagesWithNoSource(this.config, '.');
      console.log('✓ Configuration loaded');
    } catch (error) {
      console.error('Error loading configuration:', error);
      throw error;
    }
  }

  // Get feature flags from config
  getFeatureFlags() {
    return this.config._featureFlags || {};
  }

  // Check if a feature is enabled
  isFeatureEnabled(featureName) {
    const flags = this.getFeatureFlags();
    return flags[featureName] === true;
  }

  // Check if a page should be shown based on feature flags
  shouldShowPage(pageConfig) {
    // If no feature flag is specified, show the page
    if (!pageConfig.featureFlag) {
      return true;
    }
    // Check if the feature flag is enabled
    return this.isFeatureEnabled(pageConfig.featureFlag);
  }

  // True when the site shows the app and its App Store page is open.
  isInAppStore() {
    return this.isFeatureEnabled('appPage') && this.config.app.stores.appStore;
  }

  // The phones of the stores that are open, as the end of a sentence
  appPhones() {
    const { appStore, googlePlay } = this.config.app.stores;
    if (appStore) {
      return googlePlay
        ? ', on iPhone, iPad, and Android'
        : ', on iPhone and iPad';
    }
    return googlePlay ? ', on Android' : '';
  }

  // Generate navigation HTML based on config and feature flags. This list is the
  // single source of truth for the site's top-level navigation. It sets the
  // order, labels, and hrefs, and the config key each item maps to. 'reports' is
  // special. It renders as a dropdown of the files in reports/. An item with
  // `children` renders as a dropdown of those pages (see generateFolderDropdown).
  //
  // The header nav HTML, the reports/index.html nav, and the Command+K command
  // palette all derive from this one list. So the menu can't drift between those
  // surfaces. Add or rename a page here once. Every surface then updates on the
  // next build.
  navConfig() {
    return [
      { key: 'index', label: 'Home', href: '/' },
      { key: 'npi', label: 'NPI', href: 'npi.html' },
      {
        key: 'season_simulations',
        label: 'Season Simulations',
        href: 'season_simulations.html',
      },
      {
        key: 'current_season_rankings',
        label: 'Current Season Rankings',
        href: 'current_season_rankings.html',
      },
      {
        key: 'conference_rankings',
        label: 'Conference Rankings',
        href: 'conference_rankings.html',
      },
      {
        key: 'composite_rankings',
        label: 'Composite Rankings',
        href: 'composite_rankings.html',
      },
      {
        key: 'team_ratings',
        label: 'Team Ratings',
        href: 'team_ratings.html',
      },
      {
        key: 'strength_of_schedule',
        label: 'Strength of Schedule',
        href: 'strength_of_schedule.html',
      },
      { key: 'transfers', label: 'Transfers', href: 'transfers.html' },
      { key: 'distances', label: 'Distances', href: 'distances.html' },
      {
        key: 'bracket_builder',
        label: 'Bracket Builder',
        href: 'bracket_builder.html',
      },
      { key: 'reports', label: 'Reports', href: 'reports/', isDropdown: true },
      // A folder of pages that are out of season. The dropdown has no landing
      // page of its own, so its trigger only opens the menu. Move a page back
      // to the top level when its season starts again.
      {
        key: 'hibernating',
        label: 'Hibernating',
        children: [
          {
            key: 'preseason_rankings',
            label: '26-27 Preseason Rankings',
            href: 'preseason_rankings.html',
          },
          {
            key: 'returners',
            label: 'Returning and Non-Returning',
            href: 'returners.html',
          },
          {
            key: 'publishing_tracker',
            label: 'Publishing Tracker',
            href: 'publishing_tracker.html',
          },
        ],
      },
      { key: 'app', label: 'The App', href: 'app.html' },
      { key: 'premium', label: 'Premium', href: 'premium.html' },
      { key: 'contact', label: 'Contact & About', href: 'contact.html' },
      { key: 'reference', label: 'Reference', href: 'reference.html' },
    ];
  }

  // Flat navigation list for the Command+K command palette, inlined into each
  // page as window.__NAV_ITEMS__. It comes from the SAME navConfig() and the SAME
  // visibility checks as generateNavigation (config present, showInNav, and the
  // feature flag). So the palette always matches the real menu, with no
  // hand-maintained second copy to drift.
  //
  // The Reports dropdown collapses to a single "Reports" entry that points at the
  // index. Individual reports aren't palette destinations. The entry appears only
  // when at least one report exists. The script js/command-palette.js adds an
  // icon, description, and shortcut to each {title, href}.
  async getPaletteNavItems() {
    const items = [];
    for (const item of this.navConfig()) {
      if (item.isDropdown && item.key === 'reports') {
        const reports = await this.getReportsList();
        if (reports.length > 0) {
          items.push({ title: item.label, href: item.href });
        }
        continue;
      }

      // A folder's pages are palette destinations of their own. The folder
      // has no page to open, so it gets no entry.
      for (const page of item.children || [item]) {
        if (this.isNavPageVisible(page)) {
          items.push({ title: page.label, href: page.href });
        }
      }
    }
    return items;
  }

  // `absolute` emits root-relative hrefs (leading /). Pages in a subdirectory
  // (reports/index.html) can then share this exact nav. They don't need a
  // hand-maintained copy that drifts.
  async generateNavigation({ absolute = false, reports = null } = {}) {
    const navItems = [];
    const href = h =>
      !absolute ||
      h.startsWith('/') ||
      h.startsWith('#') ||
      h.startsWith('http')
        ? h
        : '/' + h;

    for (const item of this.navConfig()) {
      // Handle Reports dropdown specially
      if (item.isDropdown && item.key === 'reports') {
        const reportsDropdown = await this.generateReportsDropdown(
          absolute,
          reports
        );
        if (reportsDropdown) {
          navItems.push(reportsDropdown);
        }
        continue;
      }

      if (item.children) {
        const folder = this.generateFolderDropdown(item, href);
        if (folder) {
          navItems.push(folder);
        }
        continue;
      }

      if (!this.isNavPageVisible(item)) {
        continue;
      }

      navItems.push(
        `<li><a href="${href(item.href)}">${this.escapeHtml(item.label)}</a></li>`
      );
    }

    return navItems.join('\n          ');
  }

  // A nav page shows when its config exists, showInNav is not false, and its
  // feature flag (if any) is on. The header nav and the palette both use this.
  isNavPageVisible(item) {
    const pageConfig = this.config[item.key];
    return (
      Boolean(pageConfig) &&
      pageConfig.showInNav !== false &&
      this.shouldShowPage(pageConfig)
    );
  }

  // A navConfig item with `children` renders as a dropdown of those pages. It
  // reuses the Reports dropdown markup and CSS. The trigger has href="#"
  // because the folder has no page of its own: href keeps it focusable, so the
  // desktop :focus-within rule opens the menu from the keyboard, and
  // js/reports-nav.js stops the click from jumping to the top of the page.
  // data-folder marks the trigger for that script. The menu is short, so it
  // takes one column (.dropdown-menu--single) instead of the Reports menu's two.
  generateFolderDropdown(item, href) {
    const pages = item.children.filter(page => this.isNavPageVisible(page));
    if (pages.length === 0) {
      return null;
    }
    const links = pages
      .map(
        page =>
          `              <li><a href="${href(page.href)}">${this.escapeHtml(page.label)}</a></li>`
      )
      .join('\n');
    return `<li class="nav-dropdown">
            <a href="#" class="dropdown-trigger" data-folder aria-haspopup="true">${this.escapeHtml(item.label)} <span class="dropdown-arrow">▾</span></a>
            <ul class="dropdown-menu dropdown-menu--single">
${links}
            </ul>
          </li>`;
  }

  // Render the complete <nav class="main-nav"> block: the chrome wrapper plus
  // the canonical nav items from generateNavigation. This function is the SINGLE
  // source for the header markup of every JS-generated page. Those pages are
  // reports/index.html (through regenerateReportsIndex) and each wrapped report
  // page (through wrap-reports.js, which imports this engine). Keep this wrapper
  // byte-identical to the one in templates/base.html, so root pages and report
  // pages share one header. A caller can pass `reports` explicitly, as
  // wrap-reports.js does. The dropdown is then built from an in-memory list
  // instead of the reports/ dir while it is mid-write.
  async renderNavShell({ absolute = false, reports = null } = {}) {
    const navItems = await this.generateNavigation({ absolute, reports });
    return `<nav class="main-nav">
      <div class="nav-container">
        <div class="logo"><a href="/"><img src="/images/mark.svg" alt="" width="30" height="30" />The D3 Stat Lab</a></div>

        <!-- Hamburger Menu Toggle (only appears on mobile) -->
        <div class="menu-toggle" id="menuToggle">
          <span></span>
          <span></span>
          <span></span>
        </div>

        <!-- Navigation Links -->
        <ul class="nav-links" id="navMenu">
          <!-- Close button placed separately at the top of the menu -->
          <div class="menu-close" id="menuClose"></div>

          ${navItems}
        </ul>
      </div>

      <!-- Overlay for mobile -->
      <div class="nav-overlay" id="navOverlay"></div>
    </nav>`;
  }

  // Get list of reports from the reports directory
  // Returns array of { slug, title, file } objects
  async getReportsList() {
    const reportsDir = 'reports';

    try {
      const files = await fs.readdir(reportsDir);
      const htmlFiles = files.filter(
        f => f.endsWith('.html') && f !== 'index.html'
      );

      const reports = [];
      for (const file of htmlFiles) {
        const slug = path.basename(file, '.html');
        // Try to extract title from the HTML file
        let title;
        try {
          const content = await fs.readFile(
            path.join(reportsDir, file),
            'utf8'
          );
          // Match multiline titles
          const titleMatch = content.match(/<title>([\s\S]*?)<\/title>/i);
          if (titleMatch) {
            // Normalize whitespace and delete the " - The D3 Stat Lab" suffix if present
            title = titleMatch[1]
              .replace(/\s+/g, ' ')
              .trim()
              .replace(/\s*-\s*The D3 Stat Lab$/i, '')
              .trim();
          }
        } catch (e) {
          // Ignore read errors, fall back to slug-based title
        }
        // Fall back to slug-based title if no title found
        if (!title) {
          title = slug
            .replace(/_/g, ' ')
            .replace(/-/g, ' ')
            .replace(/\b\w/g, c => c.toUpperCase());
        }
        reports.push({ slug, title, file });
      }

      // Deterministic order: fs.readdir order is filesystem-defined and varies
      // by machine. That order made the main-page Reports dropdown (this list)
      // and reports/index.html disagree. It could also reorder on a fresh clone.
      // Sort by title once here so every consumer shares one stable order.
      reports.sort((a, b) => a.title.localeCompare(b.title));

      return reports;
    } catch (error) {
      console.warn('Could not read reports directory:', error.message);
      return [];
    }
  }

  // The reports of reports/ are about women's basketball, except those of
  // ALL_SPORTS_REPORTS. The menu and the Reports page name the sport once, above the
  // list, so each name leaves it out.
  shortReportTitles(reports) {
    return reports
      .map(r => ({
        ...r,
        title: r.title.replace(/^(D3 )?Women's Basketball /, ''),
      }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  // Divides the reports of reports/ into the two lists of the menu and of the Reports
  // page. The reports of ALL_SPORTS_REPORTS get their names from it.
  divideReports(reports) {
    return {
      womens: reports.filter(r => !Object.hasOwn(ALL_SPORTS_REPORTS, r.file)),
      allSports: Object.entries(ALL_SPORTS_REPORTS).flatMap(([file, title]) =>
        reports.filter(r => r.file === file).map(r => ({ ...r, title }))
      ),
    };
  }

  // The pages with a `reportSource`: [{ href, title }]. They are in the Reports menu and
  // on the Reports page, below the reports of reports/. Each one has a page for every
  // sport, so the list has only the first of them.
  sourceReports() {
    return Object.entries(this.config)
      .filter(([, page]) => page.reportSource && !page.sportCode)
      .map(([key, { title }]) => ({ href: `${key}.html`, title }));
  }

  // Generate Reports dropdown menu by reading reports directory.
  // `absolute` prefixes hrefs with / so the dropdown works from a subdirectory
  // page (reports/index.html) as well as the root pages.
  async generateReportsDropdown(absolute = false, reports = null) {
    // Callers may pass an explicit reports list to avoid a disk read while the
    // wrapped files are mid-write. The script wrap-reports.js does this, from
    // its in-memory set. Otherwise read the current reports/ directory.
    const reportList = this.shortReportTitles(
      reports || (await this.getReportsList())
    );

    if (reportList.length === 0) {
      return null;
    }

    const pfx = absolute ? '/' : '';

    // Build dropdown items from report files
    const { womens, allSports: sharedReports } = this.divideReports(reportList);
    const dropdownItems = womens
      .map(
        r =>
          `              <li><a href="${pfx}reports/${r.file}">${this.escapeHtml(r.title)}</a></li>`
      )
      .join('\n');
    const links = [
      ...sharedReports.map(r => ({
        href: `reports/${r.file}`,
        title: r.title,
      })),
      ...this.sourceReports(),
    ].map(
      ({ href, title }) => `
              <li><a href="${pfx}${href}">${this.escapeHtml(title)}</a></li>`
    );
    const allSports = links.length
      ? `
              <li class="dropdown-divider"></li>
              <li class="dropdown-heading">All Sports</li>${links.join('')}`
      : '';

    return `<li class="nav-dropdown">
            <a href="${pfx}reports/" class="dropdown-trigger">Reports <span class="dropdown-arrow">▾</span></a>
            <ul class="dropdown-menu">
              <li><a href="${pfx}reports/">All Reports</a></li>
              <li class="dropdown-divider"></li>
              <li class="dropdown-heading">Women's Basketball</li>
${dropdownItems}${allSports}
            </ul>
          </li>`;
  }

  // Regenerate reports/index.html based on current reports directory contents
  // The rebuild keeps the reports index in sync when files are added or deleted
  async regenerateReportsIndex() {
    const reports = this.shortReportTitles(await this.getReportsList());

    if (reports.length === 0) {
      console.log(
        'ℹ️  No reports found, skipping reports/index.html generation'
      );
      return;
    }

    // Generate the report cards
    const { womens, allSports } = this.divideReports(reports);
    const card = r => ({ href: `${r.slug}.html`, title: r.title });
    const grids = [
      ['Women\u0027s Basketball', womens.map(card)],
      [
        'All Sports',
        [
          ...allSports.map(card),
          ...this.sourceReports().map(p => ({ ...p, href: `/${p.href}` })),
        ],
      ],
    ]
      .filter(([, pages]) => pages.length > 0)
      .map(([sport, pages]) => {
        const cards = pages
          .map(
            ({ href, title }) => `        <div class="report-card">
          <h3><a href="${href}">${this.escapeHtml(title)}</a></h3>
          <span class="report-card-arrow" aria-hidden="true"></span>
        </div>`
          )
          .join('\n');
        return `      <h2>${this.escapeHtml(sport)}</h2>
      <div class="reports-grid">
${cards}
      </div>`;
      })
      .join('\n');

    // Reuse the canonical nav shell, with absolute hrefs because
    // reports/index.html is one dir down. The index then stays in step with
    // every other page. It gets new nav items, feature-flag checks, and label
    // changes automatically, with no hand-maintained copy that drifts.
    const navShell = await this.renderNavShell({ absolute: true });
    const description = 'Reports on Division III sports from The D3 Stat Lab.';

    const html = `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <!-- One light theme, as on every other page (templates/base.html). -->
    <meta name="color-scheme" content="light" />
    <meta name="theme-color" content="#2c3e50" />
    <meta name="darkreader-lock" />
    <title>Reports - The D3 Stat Lab</title>
    <meta name="description" content="${description}" />
    <!-- Abbreviations every reader of the site knows, as in templates/base.html. -->
    <meta name="ste-allow" content="III,NPI,WBB,NCAA,EST,EDT,ET,AQ,AL,QWB,SOS,SOR,STAT,STDEV,ALWYNI" />

    <!-- Block AI/LLM crawlers from using content for training -->
    <meta name="robots" content="noai, noimageai" />
    <meta name="googlebot" content="noai, noimageai" />

    ${siteHead({
      title: 'Reports',
      description,
      address: `${SITE_URL}/reports/`,
      appStore: this.isInAppStore(),
    })}
    <link rel="stylesheet" href="/styles.css" />
    <link rel="stylesheet" href="/css/reports.css" />

    <!-- GoatCounter Analytics -->
    <script
      data-goatcounter="https://thed3statlab.goatcounter.com/count"
      async
      src="https://gc.zgo.at/count.js"
    ></script>
  </head>
  <body>
    ${navShell}

    <main>
      <header>
        <h1>Reports</h1>
      </header>

${grids}
    </main>

    <footer>
      <p>&copy; <span id="currentYear">2026</span> The D3 Stat Lab. All rights reserved.</p>
    </footer>
    <script>document.getElementById('currentYear').textContent = new Date().getFullYear();</script>

    <!-- JavaScript for navigation -->
    <script src="/js/navigation.js"></script>
    <script src="/js/reports-nav.js"></script>
    <script src="/js/sport-dropdown.js"></script>
    <!-- These pages do not load main.js, which starts the mobile menu on the
         other pages. Without this call the menu icon does nothing (iOS Safari
         report, 2026-12-14). -->
    <script>initMobileNav();</script>
  </body>
</html>`;

    await this.writeHtml('reports/index.html', html);
    console.log('✓ Generated reports/index.html');
  }

  // Simple template replacement.
  //
  // Turn a standalone HTML document into a page body for the site shell.
  //
  // Output order matters. The scoped <style> comes first, so the report's own
  // rules apply on first paint. Then comes the report body inside its scope
  // wrapper, then the report's scripts. Scripts go after the markup they query
  // because they are appended to <main> instead of <head>. Most reports run
  // their init code at parse time instead of waiting for DOMContentLoaded.
  async renderEmbeddedHtml(pageKey, pageConfig) {
    const {
      extractStyles,
      extractBody,
      extractExternalScripts,
      extractInlineScripts,
      scopeCSS,
    } = require('./lib/embed-html.js');

    const html = await fs.readFile(pageConfig.embedHtml, 'utf8');
    const scopeClass = `.embed-${pageKey}`;
    // The site shell already has the page's <main>. An embedded document's own
    // <main> becomes a div, so the page keeps one main landmark. Its scoped
    // CSS follows it to the .embed-main class.
    const styles = scopeCSS(extractStyles(html), scopeClass).replace(
      new RegExp(`(\\${scopeClass} )main\\b`, 'g'),
      '$1.embed-main'
    );
    const body = extractBody(html)
      .replace(/<main\b([^>]*)>/g, '<div class="embed-main"$1>')
      .replace(/<\/main>/g, '</div>');
    const externalScriptTags = extractExternalScripts(html)
      .map(src => `<script src="${this.escapeHtml(src)}"></script>`)
      .join('\n');
    const inlineScriptTags = extractInlineScripts(html)
      .map(({ attrs, content }) => `<script${attrs}>\n${content}\n</script>`)
      .join('\n');

    return [
      `<style>\n${styles}\n</style>`,
      '<section class="table-section table-section--embed">',
      `<div class="${scopeClass.slice(1)}">\n${body}\n</div>`,
      '</section>',
      externalScriptTags,
      inlineScriptTags,
    ]
      .filter(Boolean)
      .join('\n');
  }

  // The ste-allow meta and ste-keep comments of an embedded document, as
  // comments for the site page's <head>.
  async embeddedSteDirectives(embedPath) {
    const html = await fs.readFile(embedPath, 'utf8');
    const head = (html.match(/<head[^>]*>([\s\S]*?)<\/head>/i) || [])[1] || '';
    const directives = [];
    const allow = head.match(
      /<meta\s+name=["']ste-allow["']\s+content=["']([^"']*)["'][^>]*>/i
    );
    if (allow) {
      directives.push(`<!-- ste-allow: ${allow[1]} -->`);
    }
    for (const m of head.matchAll(/<!--\s*(ste-keep:[\s\S]*?)-->/g)) {
      directives.push(`<!-- ${m[1].trim()} -->`);
    }
    return directives;
  }

  renderTemplate(template, data) {
    let result = template;

    // Handle conditional sections first
    result = this.handleConditionals(result, data);

    // Handle arrays
    result = this.handleArrays(result, data);

    // Plain-text values (from config/page data). They are HTML-escaped on
    // interpolation, so a literal "<" or "&" in copy can't break or inject
    // markup.
    const textMappings = {
      PAGE_TITLE: data.title,
      PAGE_HEADING: data.heading,
      PAGE_SPORT: data.sport,
      PAGE_DESCRIPTION: data.description,
      PAGE_YEAR: data.year,
      SEASON_NOTE: data.seasonNote,
      SECTION_TITLE: data.sectionTitle,
      FINAL_SITE: data.finalSite
        ? `The ${data.finalSite.season} semifinals and final are at the ${data.finalSite.arena} in ${data.finalSite.place}, ${data.finalSite.dates}. `
        : '',
      FIELD_SIZE: String(data.fieldSize || ''),
      BYES: data.byes,
      CONTEST: data.contest,
      CONTESTS: data.contests,
      TOP_SEEDS: String(data.topSeeds || ''),
      NEXT_GAME: data.nextGame,
      FIELD_NOTE: data.fieldNote,
      SEARCH_PLACEHOLDER: data.searchPlaceholder,
      LAST_UPDATED: data.lastUpdated,
      TOP_FILTER_LABEL: data.topFilter ? data.topFilter.label : '',
      SPORT_CODE: data.sportSelect,
      CANONICAL: data.canonical,
      REPORT_TEAM: data.reportTeam,
      ROBOTS: data.robots,
      APP_PHONES: data.appPhones,
    };

    // Pre-rendered, build-generated markup, inserted verbatim. These are
    // trusted HTML and inline-script fragments that the build assembled itself.
    // Escaping them would corrupt the intended markup.
    const markupMappings = {
      CONTENT: data.content || '',
      NAV_ITEMS: data.navItems || '',
      PREMIUM_BAND: data.premiumBand || '',
      HERO: data.hero || '',
      HEAD_PRELOAD: data.headPreload || '',
      SITE_HEAD: data.canonical
        ? siteHead({
            // The title of the home page is only Home.
            title: this.escapeHtml(
              data.isHome ? 'The D3 Stat Lab' : data.title || ''
            ),
            description: this.escapeHtml(data.description || ''),
            address: data.canonical,
            appStore: this.isInAppStore(),
          })
        : '',
      // A page with hideDescription has no text below its title. Search engines
      // still get the description.
      PAGE_INTRO: data.hideDescription
        ? ''
        : `<p>${this.escapeHtml(data.description || '')}</p>\n`,
      BODY_CLASS: data.bodyClass || '',
      STE_DIRECTIVES: data.steDirectives || '',
      SELECTS_HTML: this.renderSelects(data.selects),
      TOP_FILTER_OPTIONS: data.topFilterOptions || '',
      SPORT_OPTIONS: data.sportOptions || '',
    };

    for (const [key, value] of Object.entries(textMappings)) {
      const regex = new RegExp(`{{${key}}}`, 'g');
      const escaped = this.escapeHtml(value || '');
      result = result.replace(regex, () => escaped);
    }

    for (const [key, value] of Object.entries(markupMappings)) {
      const regex = new RegExp(`{{${key}}}`, 'g');
      // Replacer function, so any `$` in the markup (for example,
      // inline-script dollar signs) is inserted literally instead of read as
      // a $-pattern.
      result = result.replace(regex, () => value || '');
    }

    return result;
  }

  // One option for each sport of data/sports.json, in alphabetical order
  sportOptions(groups) {
    return groups
      .flatMap(({ sports }) => sports)
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map(
        ({ code, name }) =>
          `<option value="${this.escapeHtml(code)}">${this.escapeHtml(name)}</option>`
      )
      .join('\n');
  }

  // The dropdowns of a table page that choose rows by the value of one field, such as the
  // season. js/table-controls.js fills them from the data. config selects has these keys:
  //   field   the field of the data
  //   label   the accessible name of the dropdown
  //   all     the text of the first option, which chooses every row. Without it, the
  //           first option is the first value in the data.
  //   option  the text of each other option. {value} becomes the value.
  renderSelects(selects) {
    return (selects || [])
      .map(
        ({ field, label }) => `<div class="filter-container" hidden>
      <select class="filter-select" data-field="${this.escapeHtml(field)}" aria-label="${this.escapeHtml(label)}"></select>
    </div>`
      )
      .join('\n    ');
  }

  // Options for a table page's top-N filter. config topFilter has these keys:
  //   source  the data file that ranks the teams (seasonSimulations)
  //   field   the field to rank by, highest first (Med-NPI)
  //   sizes   the top-N choices, for example [4, 8, 16]
  //   label   the accessible name of the select
  //   option  the option text, with N where the size goes
  // The first option keeps every team.
  renderTopFilterOptions(topFilter) {
    if (!topFilter) {
      return '';
    }
    const options = ['<option value="">All teams</option>'].concat(
      topFilter.sizes.map(
        size =>
          `<option value="${size}">${this.escapeHtml(topFilter.option.replace('N', String(size)))}</option>`
      )
    );
    return options.join('\n        ');
  }

  // HTML-escape a dynamic text value before it goes into generated markup.
  //
  // INTENT: config/pages.json (and report metadata) is plain text that a person
  // writes. Without escaping, a literal "<", ">", or "&" in a value would emit
  // invalid markup or, worse, inject tags. This function escapes the characters
  // that matter in the only contexts where build.js interpolates these values:
  // HTML text and double-quoted attributes.
  //
  // Apostrophes are DELIBERATELY not escaped. Every attribute in the templates
  // is double-quoted (Prettier enforces this), so a bare ' can never break out.
  // Escaping it would only fill readable copy like "Women's" with numeric
  // entities. The config has no pre-existing entities or tags, so there is no
  // double-encoding risk. Use this only for TEXT, and never on build-generated
  // markup, which it would corrupt.
  escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Guard against shipping a page with unrendered template syntax. It scans for
  // any remaining mustache token, either a section ({{#X}}/{{^X}}/{{/X}}) or a
  // plain variable ({{X}}), and throws if it finds one. No generated page should
  // contain "{{". So a hit is always a build bug. It can be a typo'd token, a
  // conditional missing from the flags map in handleConditionals, or a new {{X}}
  // with no entry in renderTemplate's mappings. Throwing here makes the
  // bug loud at build time, instead of leaving literal braces visible on the
  // live page.
  assertNoUnresolvedTokens(html, filename) {
    const leftover = html.match(/{{[^}]*}}/g);
    if (leftover) {
      const unique = [...new Set(leftover)];
      throw new Error(
        `Unresolved template token(s) in ${filename}: ${unique.join(', ')}`
      );
    }
  }

  // Handle conditional sections {{#X}} content {{/X}} (and the inverted
  // {{^X}} content {{/X}}).
  //
  // INTENT: one data-driven pass over a single source-of-truth table instead of
  // 11 copy-pasted if/else blocks. To add a conditional, add ONE row here and use
  // the token in a template. Nothing else changes. The map key is the literal
  // token name as written in the template ({{#TOKEN}}). The value is the data
  // property that decides truthiness. Each token is handled in both forms:
  //   {{#TOKEN}}…{{/TOKEN}}  keep when truthy, strip when falsy
  //   {{^TOKEN}}…{{/TOKEN}}  keep when falsy,  strip when truthy (mustache inverse)
  handleConditionals(template, data) {
    // token-as-written-in-template -> deciding data flag
    const flags = {
      HAS_SEARCH: data.hasSearch,
      SHOW_PROGRESS: data.showProgress,
      CONFERENCE_BIDS: data.conferenceBids,
      CONFERENCE_FILTER: !data.selects,
      SELECTS: data.selects,
      TOP_FILTER: data.topFilter,
      PAGE_SPORT: data.sport,
      PAGE_YEAR: data.year,
      SEASON_NOTE: data.seasonNote,
      SPORT_SELECT: data.sportSelect,
      LAST_UPDATED: data.lastUpdated,
      LEGEND: data.legend,
      salesEnabled: data.salesEnabled,
      IS_PREMIUM_PAGE: data.isPremiumPage,
      IS_DISTANCES_PAGE: data.isDistancesPage,
      IS_APP_PAGE: data.isAppPage,
      APP_ON: data.appOn,
      APP_STORE: data.stores?.appStore,
      GOOGLE_PLAY: data.stores?.googlePlay,
      HAS_STORE: data.stores?.appStore || data.stores?.googlePlay,
      IS_RYAN_PAGE: data.isRyanPage,
      IS_HOMETOWN_PAGE: data.isHometownPage,
      IS_MEMBERSHIP_PAGE: data.isMembershipPage,
      IS_COACHING_CHANGES_PAGE: data.isCoachingChangesPage,
      IS_BRACKET_BUILDER_PAGE: data.isBracketBuilderPage,
      BRACKET_PODS: data.bracketFormat === 'pods',
      BRACKET_SITES: data.bracketFormat === 'sites',
      BRACKET_GAMES: data.bracketFormat === 'games',
      CONFERENCE_RULE: data.conferenceRule,
      SHOW_DEFAULT_HEADER: data.showDefaultHeader,
      SHOW_BUY_BUTTON: data.showBuyButton,
      COMMAND_PALETTE: data.commandPaletteEnabled,
    };

    let result = template;
    for (const [token, value] of Object.entries(flags)) {
      const truthy = Boolean(value);
      // Positive section: {{#token}}…{{/token}}
      result = result.replace(
        new RegExp(`{{#${token}}}([\\s\\S]*?){{/${token}}}`, 'g'),
        truthy ? '$1' : ''
      );
      // Inverted section: {{^token}}…{{/token}}
      result = result.replace(
        new RegExp(`{{\\^${token}}}([\\s\\S]*?){{/${token}}}`, 'g'),
        truthy ? '' : '$1'
      );
    }

    return result;
  }

  // Handle array iterations {{#ARRAY}} {{.}} {{/ARRAY}}
  handleArrays(template, data) {
    let result = template;

    // Handle COLUMNS array
    if (data.columns && Array.isArray(data.columns)) {
      const columnHtml = data.columns
        .map(col => `<th>${this.escapeHtml(col)}</th>`)
        .join('\n          ');
      result = result.replace(/{{#COLUMNS}}[\s\S]*?{{\/COLUMNS}}/g, columnHtml);
    }

    // Handle LEGEND_ITEMS array
    if (data.legend && typeof data.legend === 'object') {
      const legendItems = Object.entries(data.legend)
        .map(
          ([column, description]) =>
            `          <div class="legend-item">
            <strong class="legend-column">${this.escapeHtml(column)}</strong>
            <span class="legend-description">${this.escapeHtml(description)}</span>
          </div>`
        )
        .join('\n');
      result = result.replace(
        /{{#LEGEND_ITEMS}}[\s\S]*?{{\/LEGEND_ITEMS}}/g,
        legendItems
      );
    }

    return result;
  }

  // "Last updated" for a data file is the file's own modification time, that is,
  // when the data changed on disk. The author's data pipeline writes each JSON
  // when its data changes. So the mtime is the real "data changed" moment, which
  // is what this line must show.
  //
  // The only change from a bare mtime is a fixed timezone for the display string.
  // The formatted date then doesn't shift with the build machine's locale. The
  // instant is the same. Only the rendering uses Eastern time.
  //
  // NOTE: this is deliberately the filesystem mtime. The git commit date records
  // when the data was committed, which lags the real change, so it is wrong here.
  // The tradeoff: a fresh `git clone` doesn't keep the mtime, so this line is not
  // reproducible in a clean CI checkout. That cost is accepted in exchange for
  // the true data-change time.
  async getDataUpdatedDate(filePath) {
    try {
      const stats = await fs.stat(filePath);
      return formatUpdated(stats.mtime);
    } catch (error) {
      console.warn(`Could not stat ${filePath}:`, error.message);
      return null;
    }
  }

  // Feature-card icon set (design system phase 5). It is one deliberate icon
  // system: a small Feather-style set of line icons. Each icon uses stroke =
  // currentColor, colored through the .feature-icon CSS token. The set replaced
  // the emoji that used to be in config/pages.json.
  //
  // The config stores a semantic KEY (for example "chart"). This map turns it
  // into inline SVG. Unknown keys fall through to the raw value, so nothing
  // breaks.
  //
  // NOTE: templates/premium-page.html (the single-product fallback) inlines the
  // same four glyphs. Keep them in sync with this map if you change them.
  featureIcon(name) {
    const attrs =
      'viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true" focusable="false"';
    const paths = {
      chart:
        '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
      target:
        '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
      trending:
        '<polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/>',
      users:
        '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
      alert:
        '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
      trophy:
        '<circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/>',
      clipboard:
        '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/>',
      award:
        '<circle cx="12" cy="8" r="6"/><path d="M15.5 13 17 22l-5-3-5 3 1.5-9"/>',
      sliders:
        '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
      filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
      columns:
        '<path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7m0-18H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7m0-18v18"/>',
    };
    if (!paths[name]) {
      // Unknown key: fall through to the raw config value (for example, an
      // emoji), but escape it. It is untrusted text that goes into markup.
      // Known keys below return trusted inline SVG and must NOT be escaped.
      return this.escapeHtml(name);
    }
    return `<svg ${attrs}>${paths[name]}</svg>`;
  }

  // Build the renderable pieces for a single product: the centered header block
  // and the body (sample, features, and pricing). They are returned separately,
  // so callers can put the header in a <summary> (the collapsed area) and the
  // body in the disclosure. The flag globalSalesEnabled is the master kill
  // switch. A product's purchase form shows only when both it AND
  // product.salesEnabled are true.
  buildProductPieces(product, globalSalesEnabled) {
    const isActive = product.active;
    const sectionClass = isActive
      ? 'product-section product-section--active'
      : 'product-section product-section--inactive';
    const badgeClass = isActive
      ? 'product-badge product-badge--active'
      : 'product-badge product-badge--upcoming';
    // Allow per-product badge text override, fall back to defaults
    const badgeText =
      product.badgeText || (isActive ? 'Available Now' : 'Returns Next Season');
    const canPurchase = globalSalesEnabled && product.salesEnabled;

    // Build sample section
    let sampleHtml = '';
    const defaultSampleHeading = 'Sample report';
    if (product.sports) {
      const buttons = product.sports
        .map(
          s => `
          <a href="${s.samplePdf}" target="_blank" rel="noopener noreferrer" class="sample-button">${this.escapeHtml(`${s.name}: ${s.sampleTeam}`)}</a>`
        )
        .join('');
      sampleHtml = `
      <section class="premium-sample">
        <h3>${this.escapeHtml(product.sampleHeading || defaultSampleHeading)}</h3>
        <p class="sample-description">${this.escapeHtml(product.sampleDescription || '')}</p>
        <div class="sample-buttons">${buttons}
        </div>
      </section>`;
    } else if (product.samplePdf) {
      sampleHtml = `
      <section class="premium-sample">
        <h3>${this.escapeHtml(product.sampleHeading || defaultSampleHeading)}</h3>
        <p class="sample-description">${this.escapeHtml(product.sampleDescription || '')}</p>
        <a href="${product.samplePdf}" target="_blank" rel="noopener noreferrer" class="sample-button">
          ${this.escapeHtml(product.sampleButtonText || 'View Sample')}
        </a>
      </section>`;
    } else if (product.sampleHeading) {
      sampleHtml = `
      <section class="premium-sample">
        <h3>${this.escapeHtml(product.sampleHeading)}</h3>
        <p class="sample-description">${this.escapeHtml(product.sampleDescription || '')}</p>
      </section>`;
    }

    // Build features grid
    let featuresHtml = '';
    if (product.features && product.features.length > 0) {
      const featureCards = product.features
        .map(
          f => `
            <div class="feature-card">
              <div class="feature-icon">${this.featureIcon(f.icon)}</div>
              <h3>${this.escapeHtml(f.title)}</h3>
              <p>${this.escapeHtml(f.description)}</p>
            </div>`
        )
        .join('');

      featuresHtml = `
      <section class="premium-features">
        <h3>Contents</h3>
        <div class="features-grid">
          ${featureCards}
        </div>
      </section>`;
    }

    // Build pricing features list
    const pricingFeaturesHtml = (product.pricingFeatures || [])
      .map(f => `              <li>✓ ${this.escapeHtml(f)}</li>`)
      .join('\n');

    // Build price display
    const priceOriginalHtml = product.priceOriginal
      ? `<span class="price-original">${this.escapeHtml(product.priceOriginal)}</span>`
      : '';

    // Build urgency note
    const urgencyHtml = product.urgencyNote
      ? `<p class="urgency-note">${this.escapeHtml(product.urgencyNote)}</p>`
      : '';

    // Build the form or call-to-action (CTA) based on sales status. A product
    // with externalUrl sells on its own site, so the CTA is a link there
    // instead of the Stripe form.
    let formHtml;
    if (product.emailSignup) {
      // Free report sent by email. The form posts to signupEndpoint when
      // signupEnabled is true. Otherwise the card shows signupClosedMessage.
      // premium.js ignores this form because it has no data-stripe-link.
      if (product.signupEnabled && product.signupEndpoint) {
        formHtml = `
          <form class="premium-form premium-form--signup" method="post" action="${product.signupEndpoint}">
            <div class="form-group">
              <label for="email-${product.id}">Email Address</label>
              <input
                type="email"
                id="email-${product.id}"
                name="email"
                required
                placeholder="your@email.com"
                class="form-input"
              />
              <span class="form-hint">The report goes to this address. Check spam if it does not arrive.</span>
            </div>

            <div class="form-group">
              <label for="team-${product.id}">Your Team</label>
              <input
                type="text"
                id="team-${product.id}"
                name="team"
                required
                placeholder="School name"
                class="form-input"
              />
            </div>

            ${urgencyHtml}

            <button type="submit" class="premium-button">
              ${this.escapeHtml(product.buttonText || 'Send Me the Report')}
            </button>
          </form>`;
      } else {
        formHtml = `
          <p class="sales-disabled-message">
            ${this.escapeHtml(product.signupClosedMessage || 'Sign-up is closed.')}
          </p>`;
      }
    } else if (canPurchase && product.externalUrl) {
      formHtml = `
          ${urgencyHtml}
          <a href="${product.externalUrl}" target="_blank" rel="noopener" class="premium-button product-external-button">
            ${this.escapeHtml(product.buttonText || 'Open the site')}
          </a>
          <p class="trust-signal"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> Secure payment through Stripe</p>`;
    } else if (canPurchase) {
      formHtml = `
          <form class="premium-form" data-stripe-link="${product.stripePaymentLink}">
            <div class="form-group">
              <label for="email-${product.id}">Email Address</label>
              <input
                type="email"
                id="email-${product.id}"
                name="email"
                required
                placeholder="your@email.com"
                class="form-input product-email"
              />
              <span class="form-hint">We send your report to this email. If it does not arrive, check your spam folder. At checkout, enter your school and the sport, for example Hope Women's Basketball.</span>
            </div>

            <div class="form-group form-checkbox-group">
              <label class="checkbox-label">
                <input
                  type="checkbox"
                  id="honor-${product.id}"
                  name="honor-agreement"
                  required
                  class="form-checkbox product-honor"
                />
                <span class="checkbox-text">I understand this report is for my personal use</span>
              </label>
            </div>

            ${urgencyHtml}

            <button type="submit" class="premium-button product-checkout-button" disabled>
              ${this.escapeHtml(product.buttonText || 'Get Access')}
            </button>
            <p class="trust-signal"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> Secure payment through Stripe</p>
          </form>`;
    } else {
      formHtml = `
          <p class="sales-disabled-message">
            This report is not available for purchase.
          </p>`;
    }

    // Build pricing section
    const pricingHtml = `
      <section class="premium-pricing">
        <h3>${this.escapeHtml(product.pricingHeading || 'Access')}</h3>
        <div class="pricing-card">
          <div class="price">
            ${priceOriginalHtml}
            <span class="price-amount">${this.escapeHtml(product.price)}</span>
            <span class="price-period">${this.escapeHtml(product.pricePeriod || '')}</span>
          </div>
          <p class="pricing-clarification">${this.escapeHtml(product.pricingClarification || '')}</p>
          <ul class="pricing-features">
${pricingFeaturesHtml}
          </ul>
          ${formHtml}
        </div>
      </section>`;

    // Countdown element: rendered as a placeholder. The page script writes
    // the number.
    const countdownHtml = product.countdownDate
      ? `<p class="product-countdown" data-countdown-date="${product.countdownDate}">
              <span class="countdown-label">${this.escapeHtml(product.countdownLabel || 'Returns in')}</span>
              <span class="countdown-days"></span>
            </p>`
      : '';

    const headerHtml = `
      <div class="product-header">
        <h2>${this.escapeHtml(product.name)}</h2>
        <span class="${badgeClass}">${this.escapeHtml(badgeText)}</span>
        ${countdownHtml}
        <p class="product-tagline">${this.escapeHtml(product.tagline)}</p>
      </div>`;

    const bodyHtml = `
      ${sampleHtml}
      ${featuresHtml}
      ${pricingHtml}`;

    return { sectionClass, headerHtml, bodyHtml };
  }

  // Render a flat list of products as standalone (always-expanded) sections,
  // separated by dividers. Used for active products at the top of the page.
  renderProductSections(products, globalSalesEnabled) {
    return products
      .map((product, index) => {
        const { sectionClass, headerHtml, bodyHtml } = this.buildProductPieces(
          product,
          globalSalesEnabled
        );
        const divider =
          index < products.length - 1 ? '<hr class="product-divider" />' : '';
        return `
    <section class="${sectionClass}" id="product-${product.id}">
      ${headerHtml}${bodyHtml}
    </section>
    ${divider}`;
      })
      .join('\n');
  }

  // Render the collapsible "secondary" area. It contains inactive or upcoming
  // products plus the shared audience ("Readers") section, all under ONE
  // large caret in a native <details> that defaults closed. An out-of-season
  // product, and the appeal copy after it, then can't fill a full screen above
  // the FAQ. The lead inactive product's header is the <summary>, so the
  // collapsed state still shows what's inside. If there are no inactive
  // products, the audience section is returned on its own (not collapsed),
  // which keeps the layout.
  renderOffseasonArea(inactiveProducts, audienceHtml, globalSalesEnabled) {
    if (!inactiveProducts || inactiveProducts.length === 0) {
      return audienceHtml;
    }

    const [lead, ...rest] = inactiveProducts;
    const leadPieces = this.buildProductPieces(lead, globalSalesEnabled);

    // Any additional inactive products render as full sections inside the body.
    const restHtml = rest
      .map(product => {
        const { sectionClass, headerHtml, bodyHtml } = this.buildProductPieces(
          product,
          globalSalesEnabled
        );
        return `
        <section class="${sectionClass}" id="product-${product.id}">
          ${headerHtml}${bodyHtml}
        </section>`;
      })
      .join('\n');

    // Large chevron caret (Feather-style), rotated by CSS from the [open] state.
    const caret =
      '<svg class="offseason-collapse__caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="6 9 12 15 18 9"/></svg>';

    return `
    <details class="offseason-collapse">
      <summary class="offseason-collapse__summary">
        ${caret}
        <div class="offseason-collapse__heading">
          ${leadPieces.headerHtml}
        </div>
      </summary>
      <div class="offseason-collapse__body">
        <section class="${leadPieces.sectionClass}" id="product-${lead.id}">
          ${leadPieces.bodyHtml}
        </section>
        ${restHtml}
        ${audienceHtml}
      </div>
    </details>`;
  }

  // Build the home page premium teaser band from the ACTIVE premium product.
  // Pulls copy/price straight from config.premium.products so the home funnel
  // never drifts from the Premium page. Returns '' when the premium feature
  // flag is off or no product is active, so the home page simply omits it.
  renderHomePremium() {
    if (!this.isFeatureEnabled('premium')) {
      return '';
    }

    // One card per product on sale, side by side (Scott, 2026-11-17: "two cards
    // side-by-side ... one for the pdf reports and one for the school report
    // cards"). Each card reads its copy from config/pages.json. The home* fields
    // override the Premium page copy where the card needs a shorter version.
    const premium = this.config.premium;
    const products = ((premium && premium.products) || []).filter(
      p => p.active && p.salesEnabled
    );
    if (products.length === 0) {
      return '';
    }

    const cards = products.map(product => {
      // Original price shown struck through when present (for example, $49
      // -> $39)
      const originalPrice = product.priceOriginal
        ? `<span class="home-premium__price-original">${this.escapeHtml(product.priceOriginal)}</span>`
        : '';
      // Up to three short selling points
      const features = (product.homeFeatures || product.pricingFeatures || [])
        .slice(0, 3)
        .map(f => `<li>${this.escapeHtml(f)}</li>`)
        .join('\n          ');
      const featuresHtml = features
        ? `<ul class="home-premium__features">\n          ${features}\n        </ul>`
        : '';
      // The PDF report sells on premium.html itself. A product sold on its own
      // site (externalUrl) links to its section of the Premium page.
      const href = product.externalUrl
        ? `premium.html#product-${product.id}`
        : 'premium.html';
      const buttonText = product.homeButtonText || product.buttonText;
      const eyebrow = product.homeEyebrow || 'Premium';
      return `  <div class="home-premium__card">
    <span class="home-premium__eyebrow">${this.escapeHtml(eyebrow)}</span>
    <h2 class="home-premium__title">${this.escapeHtml(product.name)}</h2>
    <p class="home-premium__tagline">${this.escapeHtml(product.homeTagline || product.tagline)}</p>
    ${featuresHtml}
    <div class="home-premium__buy">
      <div class="home-premium__price">
        ${originalPrice}<span class="home-premium__price-now">${this.escapeHtml(product.price)}</span>
        <span class="home-premium__price-period">${this.escapeHtml(product.pricePeriod)}</span>
      </div>
      <a href="${href}" class="btn btn--primary btn--lg btn--arrow">${this.escapeHtml(buttonText)}</a>
    </div>
  </div>`;
    });

    return `<section class="home-premium">
${cards.join('\n')}
</section>`;
  }

  // Generate a single page
  async generatePage(pageKey, pageConfig) {
    try {
      if (pageConfig.redirectTo) {
        await this.writeHtml(
          `${pageKey}.html`,
          this.renderRedirect(pageKey, pageConfig)
        );
        console.log(`✓ Generated ${pageKey}.html`);
        return;
      }
      const field =
        pageConfig.fieldSource &&
        JSON.parse(
          await fs.readFile(`data/${pageConfig.fieldSource}.json`, 'utf8')
        );
      // The site of last season's final does not go with a new field.
      const finalSite =
        field && pageConfig.finalSite?.season === field.season
          ? pageConfig.finalSite
          : undefined;
      // Handle special home page content
      let tableContent = '';
      if (pageKey === 'index') {
        // Use the home content template for the index page. It renders through
        // renderTemplate. The hero reads {{PAGE_HEADING}}/{{PAGE_DESCRIPTION}}
        // from config/pages.json. It also
        // gets the {{PREMIUM_BAND}} teaser, built from the active premium
        // product so its copy and price match the Premium page. Config stays
        // the single source of truth for home copy.
        tableContent = this.renderTemplate(this.templates.homeContent, {
          heading: pageConfig.heading,
          description: pageConfig.description,
          premiumBand: this.renderHomePremium(),
          appOn: this.isFeatureEnabled('appPage'),
          appPhones: this.appPhones(),
        });
      } else if (pageConfig.isContactPage) {
        // Combined Contact + About page: contact form/connect links up top, then
        // the "About the Data" reference content (sources, inspiration, media,
        // D3 links). Both live in templates/contact-page.html now.
        tableContent = this.renderTemplate(this.templates.contactPage, {
          sectionTitle: pageConfig.sectionTitle,
        });
      } else if (pageConfig.isPremiumPage) {
        const premiumSalesEnabled = this.isFeatureEnabled(
          'premiumSalesEnabled'
        );
        const multiProductEnabled = this.isFeatureEnabled(
          'multiProductPremium'
        );

        if (
          multiProductEnabled &&
          pageConfig.products &&
          pageConfig.products.length > 0
        ) {
          // Multi-product mode: active products render expanded at the top.
          // Inactive or upcoming products, plus the shared "Readers" appeal,
          // go into one large-caret collapse below. So an out-of-season product
          // doesn't bury the FAQ. Order keeps config order within each group.
          const activeProducts = pageConfig.products.filter(p => p.active);
          const inactiveProducts = pageConfig.products.filter(p => !p.active);

          const productSectionsHtml = this.renderProductSections(
            activeProducts,
            premiumSalesEnabled
          );
          const secondaryAreaHtml = this.renderOffseasonArea(
            inactiveProducts,
            this.templates.premiumAudience,
            premiumSalesEnabled
          );

          tableContent = this.templates.premiumMultiPage
            .replace('{{PRODUCT_SECTIONS}}', productSectionsHtml)
            .replace('{{SECONDARY_AREA}}', secondaryAreaHtml);
          // Override heading/description with umbrella branding when multi-product
          if (pageConfig.multiProductHeading) {
            pageConfig = {
              ...pageConfig,
              heading: pageConfig.multiProductHeading,
              description:
                pageConfig.multiProductDescription || pageConfig.description,
            };
          }
        } else {
          // Single-product fallback: existing premium template (unchanged)
          tableContent = this.renderTemplate(this.templates.premiumPage, {
            salesEnabled: premiumSalesEnabled,
          });
        }
      } else if (pageConfig.isSimplePage) {
        // Use simple page template for success/cancel pages
        tableContent = this.templates.simplePage;
      } else if (pageConfig.isDistancesPage) {
        // Use distances page template for the distance calculator
        tableContent = this.renderTemplate(this.templates.distancesPage, {
          sectionTitle: pageConfig.sectionTitle,
        });
      } else if (pageConfig.isRyanPage) {
        // Use ryan page template
        tableContent = this.renderTemplate(this.templates.ryanPage, {
          sectionTitle: pageConfig.sectionTitle,
        });
      } else if (pageConfig.isHometownPage) {
        tableContent = this.renderTemplate(this.templates.hometownPage, {});
      } else if (pageConfig.isMembershipPage) {
        tableContent = this.renderTemplate(this.templates.membershipPage, {});
      } else if (pageConfig.isCoachingChangesPage) {
        const file = await fs.readFile('data/sports.json', 'utf8');
        tableContent = this.renderTemplate(this.templates.coachingChangesPage, {
          sportOptions: this.sportOptions(JSON.parse(file)),
        });
      } else if (pageConfig.isBracketBuilderPage) {
        // Bracket builder: drag-and-drop field with committee checks
        tableContent = this.renderTemplate(this.templates.bracketBuilderPage, {
          sectionTitle: pageConfig.sectionTitle,
          finalSite,
          bracketFormat: pageConfig.bracketFormat || 'pods',
          fieldSize: field.teams.length,
          byes: pageConfig.byes,
          conferenceRule: field.no_conference_first_game !== false,
          ...bracketWords(pageConfig, field, pageConfig.fieldYear),
        });
      } else if (pageConfig.embedHtml) {
        // Embedded standalone HTML (for example, odac.html). The config
        // points at a self-contained document under data/embedded_html/. The
        // build pulls its <style>, <body>, and scripts apart and puts them
        // into the site shell. This code path is the hidden-page twin of
        // wrap-reports.js, with the same extraction and CSS scoping
        // (lib/embed-html.js).
        //
        // The difference is the output. Here it is a root-level destination
        // page with showInNav false. From wrap-reports.js it is a reports/
        // entry that appears in the Reports dropdown.
        tableContent = await this.renderEmbeddedHtml(pageKey, pageConfig);
      } else if (pageConfig.isAppPage) {
        tableContent = this.renderTemplate(this.templates.appContent, {
          stores: pageConfig.stores,
        });
      } else if (pageConfig.isPrivacyPage) {
        tableContent = this.renderTemplate(this.templates.privacyPage, {});
      } else if (pageConfig.isReferencePage) {
        // Static reference page with evergreen notes. It has neither a data
        // source nor a search box. The template is plain markup. Render it
        // through renderTemplate anyway, so it gets the same token substitution
        // as every other page.
        tableContent = this.renderTemplate(this.templates.referencePage, {});
      } else if (pageConfig.dataSource) {
        // Render table page content for data-driven pages
        tableContent = this.renderTemplate(this.templates.tablePage, {
          sectionTitle: pageConfig.sectionTitle,
          hasSearch: pageConfig.hasSearch,
          showProgress: pageConfig.showProgress,
          conferenceBids: pageConfig.conferenceBids,
          selects: pageConfig.selects,
          topFilter: pageConfig.topFilter,
          topFilterOptions: this.renderTopFilterOptions(pageConfig.topFilter),
          searchPlaceholder: pageConfig.searchPlaceholder,
          columns: pageConfig.columns,
        });
      }

      // Get the last-updated date for the data file. That is the data file's
      // own mtime, when the data changed (see getDataUpdatedDate).
      let lastUpdated = null;
      if (pageConfig.dataSource) {
        const dataFilePath = `data/${pageConfig.dataSource}.json`;
        lastUpdated = await this.getDataUpdatedDate(dataFilePath);
      } else if (pageConfig.isDistancesPage) {
        // The distances page's data comes from a CSV. The file
        // data/distances.json is regenerated every build, so its mtime is
        // always "now" and useless. Use the source CSV's mtime, which is the
        // real "distance data changed" signal.
        lastUpdated = await this.getDataUpdatedDate(
          'data/calculated_distances.csv'
        );
      }
      // The data of a page with the projected field has the time of the field. The
      // file time is not that time: a new result changes the file, not the field.
      // Data without the time gives a page without an "Updated" line.
      let fieldYear;
      if (field) {
        if (field.field_updated) {
          lastUpdated = formatUpdated(new Date(field.field_updated));
        }
        fieldYear =
          pageConfig.fieldYear ||
          `${field.season - 1}-${field.season.slice(-2)}`;
      }

      // Render full page
      const navItems = await this.generateNavigation();

      // Determine if buy button should show (feature flagged).
      // Suppressed on the home page, which has its own richer .home-premium band
      // (showing both would stack two redundant premium CTAs above the footer).
      const premiumEnabled = this.isFeatureEnabled('premium');
      const reportSports = this.config.premium.products
        .flatMap(product => product.sports || [])
        .map(sport => sport.code);
      const showBuyButton =
        premiumEnabled &&
        !pageConfig.isPremiumPage &&
        !pageConfig.isSimplePage &&
        // The app opens this page, so it has nothing to buy.
        !pageConfig.isPrivacyPage &&
        // This page sells the subscription of the app. The banner sells the PDF reports.
        !pageConfig.isAppPage &&
        // The report is on sale for these sports only. A women's basketball page has no
        // sportCode, and a page of last season has another one, for example mten-last.
        (!pageConfig.sportCode ||
          reportSports.includes(pageConfig.sportCode)) &&
        pageKey !== 'index';

      // The build always includes the command palette. The feature flag
      // check happens client-side, through a URL parameter. The URL
      // parameter allows testing without a rebuild.
      const commandPaletteEnabled = true;

      // Per-page runtime config inlined into <head>. The client only reads
      // dataSource, columnMappings, columnFormats, topFilter, sportCode, and
      // atLargeBids. So we inline only those, and do not ship or fetch the whole
      // multi-page config.
      // When a dataSource exists, we also start its (cacheable) fetch here. The
      // download then overlaps document parsing instead of starting after
      // DOMContentLoaded. The script data-loader.js consumes both globals.
      const runtimeConfig = {};
      if (pageConfig.dataSource) {
        runtimeConfig.dataSource = pageConfig.dataSource;
      }
      if (pageConfig.sportCode) {
        runtimeConfig.sportCode = pageConfig.sportCode;
        // The NPI page colors the names of the projected at-large bids.
        runtimeConfig.atLargeBids = pageConfig.atLargeBids;
      }
      if (pageConfig.reportSource) {
        runtimeConfig.reportSource = pageConfig.reportSource;
      }
      if (pageConfig.isBracketBuilderPage) {
        runtimeConfig.sport = pageConfig.sport;
        runtimeConfig.finalSite = finalSite;
        runtimeConfig.bracketFormat = pageConfig.bracketFormat;
        runtimeConfig.bracketSlots = pageConfig.bracketSlots;
        runtimeConfig.siteSize = pageConfig.siteSize;
        runtimeConfig.fieldYear = fieldYear;
      }
      if (pageConfig.columnMappings) {
        runtimeConfig.columnMappings = pageConfig.columnMappings;
      }
      if (pageConfig.columnFormats) {
        runtimeConfig.columnFormats = pageConfig.columnFormats;
      }
      for (const name of ['searchColumns', 'selects', 'textColumns']) {
        if (pageConfig[name]) {
          runtimeConfig[name] = pageConfig[name];
        }
      }
      if (pageConfig.topFilter) {
        runtimeConfig.topFilter = {
          source: pageConfig.topFilter.source,
          field: pageConfig.topFilter.field,
        };
      }

      // Inline the canonical nav list so the Command+K command palette renders
      // the exact same menu as the header (see getPaletteNavItems). The list is
      // identical on every page, but cheap to embed. It keeps the palette's
      // source of truth on the server instead of in a hand-maintained
      // client-side copy.
      const paletteNavItems = await this.getPaletteNavItems();
      const headPreload = `<script>
        window.__PAGE_CONFIG__ = ${JSON.stringify(runtimeConfig)};
        window.__NAV_ITEMS__ = ${JSON.stringify(paletteNavItems)};
        (function () {
          var ds = window.__PAGE_CONFIG__.dataSource;
          if (ds) {
            window.__DATA_PREFETCH__ = {
              source: ds,
              promise: fetch('${pageConfig.sportCode ? '/' : ''}data-encoded/' + ds + '.json'),
            };
          }
        })();
      </script>`;

      // The page of a report has the season of its source file. The membership page and
      // the coaching changes page have many seasons.
      const report =
        pageConfig.reportSource &&
        !pageConfig.isMembershipPage &&
        !pageConfig.isCoachingChangesPage &&
        JSON.parse(await fs.readFile(pageConfig.reportSource, 'utf8'));
      const year = fieldYear || report?.season || seasonYear(pageConfig, '.');
      let fullPage = this.renderTemplate(this.templates.base, {
        // A page about one sport has the sport, with the gender, in its config.
        // The name comes first in the browser title and the heading. The year of the
        // season comes last.
        title: [pageConfig.sport, pageConfig.title, year]
          .filter(Boolean)
          .join(' '),
        sport: pageConfig.sport,
        heading: pageConfig.heading,
        year,
        // The file of a report says what production is in the sport.
        description: [seasonDescription(pageConfig, '.'), report?.production]
          .filter(Boolean)
          .join(' '),
        seasonNote:
          fieldNote(pageConfig, '.') ||
          (report && reportNote(pageConfig, report.season, '.')) ||
          seasonNote(pageConfig, '.'),
        // The sport that the dropdown starts with, on a page that has one
        sportSelect:
          pageConfig.sportCode || (pageConfig.sportPages ? 'wbb' : ''),
        canonical: pageAddress(pageKey),
        isHome: pageKey === 'index',
        // Home page renders its own full-bleed hero (in the {{HERO}} slot above
        // <main>) instead of the generic header.
        // An embedded document (odac) has its own h1 and intro, so
        // the site header would repeat the title.
        // The App page has its own hero too.
        showDefaultHeader:
          pageKey !== 'index' && !pageConfig.embedHtml && !pageConfig.isAppPage,
        // The home page body has the class home, for the transparent-over-hero
        // nav. Other pages have no body class and use the default solid sticky
        // nav.
        bodyClass:
          pageKey === 'index' ? 'home' : pageConfig.isAppPage ? 'app-page' : '',
        hero:
          pageKey === 'index'
            ? this.renderTemplate(this.templates.homeHero, {
                heading: pageConfig.heading,
                description: pageConfig.description,
              })
            : pageConfig.isAppPage
              ? this.renderTemplate(this.templates.appHero, {
                  heading: pageConfig.heading,
                  description: pageConfig.description,
                  stores: pageConfig.stores,
                })
              : '',
        // A page whose flag is off is in no list, so search engines must not list it.
        robots: this.shouldShowPage(pageConfig)
          ? 'noai, noimageai'
          : 'noindex, noai, noimageai',
        isAppPage: pageConfig.isAppPage || false,
        lastUpdated: lastUpdated,
        content: tableContent,
        legend: pageConfig.legend,
        isPremiumPage: pageConfig.isPremiumPage || false,
        isDistancesPage: pageConfig.isDistancesPage || false,
        isRyanPage: pageConfig.isRyanPage || false,
        isHometownPage: pageConfig.isHometownPage || false,
        isMembershipPage: pageConfig.isMembershipPage || false,
        isCoachingChangesPage: pageConfig.isCoachingChangesPage || false,
        hideDescription: pageConfig.hideDescription || false,
        isBracketBuilderPage: pageConfig.isBracketBuilderPage || false,
        showBuyButton: showBuyButton,
        // The banner names the sport of the page
        reportTeam: `your ${pageConfig.sport ? pageConfig.sport.toLowerCase() : 'basketball or ice hockey'} team`,
        commandPaletteEnabled: commandPaletteEnabled,
        navItems: navItems,
        headPreload: headPreload,
        // Keep entries for the prose style checker (check_page.py), from the
        // page's steKeep list in config/pages.json.
        // An embedded document's own allow list and keep entries sit in its
        // <head>, which the build drops, so they are carried over here.
        steDirectives: [
          ...(pageConfig.steKeep || []).map(
            entry => `<!-- ste-keep: ${entry} -->`
          ),
          ...(pageConfig.embedHtml
            ? await this.embeddedSteDirectives(pageConfig.embedHtml)
            : []),
        ].join('\n    '),
      });

      // The templates and the menu have links from the main folder. The page of
      // a sport is in its own folder, so its links start with /.
      if (pageConfig.sportCode) {
        fullPage = fullPage.replace(
          /(\s(?:href|src)=")(?![a-z]+:|[/#])/g,
          '$1/'
        );
      }

      // Determine output filename
      const filename = `${pageKey}.html`;

      // Fail loudly on any unresolved mustache token. A remaining {{...}} means a
      // template references a conditional or variable that the build never set.
      // It can be a typo'd token, a missing flags-map row, or a new {{X}}
      // variable with no mapping. Catching it here turns a silent broken-page bug
      // into a build failure.
      this.assertNoUnresolvedTokens(fullPage, filename);

      // Write file (Prettier-formatted so output matches the committed files)
      await this.writeHtml(filename, fullPage);
      console.log(`✓ Generated ${filename}`);
    } catch (error) {
      console.error(`Error generating ${pageKey}:`, error);
      throw error;
    }
  }

  // An old address of a page. GitHub Pages cannot answer with a redirect, so the page
  // sends the visitor on. The script leaves no entry for the Back button.
  //
  // A page of the browser's cache can send the visitor back here for 10 minutes after a
  // rollback. The reload then gets the page that the server has now, and ends the circle.
  renderRedirect(from, { redirectTo, sport, title }) {
    const target = `/${redirectTo}.html`;
    const name = this.escapeHtml(`${sport} ${title}`);
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name} - The D3 Stat Lab</title>
    <link rel="canonical" href="${pageAddress(redirectTo)}" />
    <script>
      const target = '${target}';
      // Team Ratings sends its visitors here while it is hidden. A visitor from there has
      // an old copy of one of the two pages. First get a new copy of this page. Then open
      // Team Ratings at an address that no browser has a copy of. If the server still
      // hides it, or does not answer, stop at the link below.
      if (document.referrer !== location.origin + target) {
        location.replace(target + location.search + location.hash);
      } else if (
        performance.getEntriesByType('navigation')[0].type !== 'reload'
      ) {
        location.reload();
      } else {
        fetch(target + '?new', { cache: 'reload' })
          .then(response => response.text())
          .then(html => {
            if (!html.includes('/${from}.html')) {
              location.replace(target + '?new');
            }
          })
          .catch(() => {});
      }
    </script>
    <noscript><meta http-equiv="refresh" content="0; url=${target}" /></noscript>
  </head>
  <body>
    <p><a href="${target}">${name}</a></p>
  </body>
</html>`;
  }

  // The list of pages for search engines: the pages of the menu, and the page of each
  // sport. No page links to every sport, because the dropdown is not a set of links.
  async generateSitemap(pages) {
    const addresses = pages
      .filter(
        key =>
          this.config[key].showInNav !== false &&
          this.shouldShowPage(this.config[key])
      )
      .map(pageAddress);
    const entries = [...addresses, `${SITE_URL}/reports/`]
      .sort()
      .map(address => `  <url><loc>${address}</loc></url>`);
    await fs.writeFile(
      'sitemap.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('\n')}
</urlset>
`
    );
    console.log(`✓ Generated sitemap.xml with ${entries.length} pages`);
  }

  // Generate all pages
  async generateAll() {
    console.log('🔨 Starting build process...\n');

    try {
      await this.loadTemplates();
      await this.loadConfig();

      // Skip special config keys that start with "_"
      const pages = Object.keys(this.config).filter(
        key => !key.startsWith('_')
      );
      console.log(`📄 Generating ${pages.length} pages...\n`);

      for (const pageKey of pages) {
        await this.generatePage(pageKey, this.config[pageKey]);
      }

      // Regenerate reports/index.html based on current reports directory
      // The rebuild keeps the nav in sync when report files are added or deleted
      await this.regenerateReportsIndex();
      await this.generateSitemap(pages);

      // Convert distances CSV to JSON before encoding
      await this.convertDistancesCSV();

      // Encode data files for obfuscation
      await this.encodeDataFiles();

      console.log(`\n✅ Build complete! Generated ${pages.length} pages.`);
    } catch (error) {
      console.error('\n❌ Build failed:', error);
      process.exit(1);
    }
  }

  // Delete every file the build generates, so the next build starts clean. This
  // function is the exact inverse of generateAll's outputs. Those are one
  // <pageKey>.html per config page and sport, reports/index.html, the whole data-encoded/
  // dir, and the generated data/distances.json. It never touches source files
  // (templates, config, styles, js, raw data, hand-authored reports/*.html).
  // Missing files are ignored, so clean is safe to run repeatedly.
  async clean() {
    console.log('🧹 Cleaning generated files...\n');
    await this.loadConfig();

    const targets = Object.keys(this.config)
      .filter(key => !key.startsWith('_'))
      .map(key => `${key}.html`);
    targets.push('reports/index.html', 'sitemap.xml', 'data/distances.json');

    let removed = 0;
    const tryUnlink = async file => {
      try {
        await fs.unlink(file);
        console.log(`  ✓ Removed ${file}`);
        removed++;
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error;
        }
      }
    };

    for (const file of targets) {
      await tryUnlink(file);
    }

    // The entire data-encoded/ dir is build output. Clear it.
    try {
      const encoded = await fs.readdir('data-encoded', { recursive: true });
      for (const file of encoded.filter(f => f.endsWith('.json'))) {
        await tryUnlink(path.join('data-encoded', file));
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }

    console.log(
      `\n✅ Clean complete — removed ${removed} generated files. Run 'npm run build' to regenerate.`
    );
  }

  // Watch source files and rebuild on change. It watches ONLY pure source
  // locations on purpose. Those are templates, config, js, and styles.css. The
  // build writes into data/ and reports/ (data/distances.json,
  // reports/index.html). Watching them would retrigger the watcher in an
  // infinite loop.
  //
  // Edits to data or reports during a dev session need a manual `npm run build`.
  // Node's built-in fs.watch is recursive on macOS, Windows, and Node 20+ Linux,
  // so there's no watcher dependency.
  async dev() {
    await this.generateAll();

    const watchPaths = ['templates', 'config', 'js', 'styles.css'];
    let timer = null;
    const scheduleRebuild = filename => {
      clearTimeout(timer);
      // Debounce: editors fire several events per save. A recursive watch can
      // also echo. Coalesce them into one rebuild.
      timer = setTimeout(async () => {
        console.log(`\n♻️  Change detected (${filename}) — rebuilding...`);
        try {
          await this.generateAll();
        } catch (error) {
          console.error('Rebuild failed:', error);
        }
        console.log('\n👀 Watching for changes (Ctrl+C to stop)...');
      }, 150);
    };

    for (const p of watchPaths) {
      try {
        watch(p, { recursive: true }, (_event, filename) =>
          scheduleRebuild(filename || p)
        );
      } catch (error) {
        console.warn(`Could not watch ${p}:`, error.message);
      }
    }

    console.log('\n👀 Watching for changes (Ctrl+C to stop)...');
  }
}

// CLI usage
if (require.main === module) {
  const engine = new TemplateEngine();

  const command = process.argv[2];

  switch (command) {
    case 'build':
    case undefined:
      engine.generateAll();
      break;
    case 'dev':
      console.log('🚀 Development mode - watching for changes...');
      engine.dev();
      break;
    case 'clean':
      engine.clean();
      break;
    default:
      console.log('Usage: node build.js [build|dev|clean]');
      process.exit(1);
  }
}

module.exports = TemplateEngine;
