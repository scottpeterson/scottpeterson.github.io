# CLAUDE.md

<!-- ste-allow: IBM -->

Claude Code (claude.ai/code) reads these instructions when it works with code in this repository.

## Project Overview

This is a static HTML website for a D3 Women's Basketball Statistics Warehouse. The site is hosted on GitHub Pages and provides basketball statistics across multiple pages with data visualization tables.

## Architecture

- **Static Site**: `build.js` generates the HTML pages from `config/pages.json` and `templates/`. The pages use plain CSS and JavaScript.
- **Pages**: one root HTML file for each entry in `config/pages.json`, plus the wrapped reports in `reports/`
- **Shared Components**: Common navigation, styling, and JavaScript functionality across all pages
- **Mobile-first Design**: Responsive navigation with hamburger menu for mobile devices

### Key Files

- `config/pages.json` - Page content, table columns, legends, and metadata
- `templates/` - Page templates. `templates/base.html` is the shell for every page.
- `build.js` - Generates the root HTML pages and `reports/index.html`. `navConfig()` is the list of nav items.
- `wrap-reports.js` - Wraps the standalone reports in `data/static_reports_html/` into `reports/`
- `styles.css` - Global CSS with responsive design and mobile navigation
- `js/` - JavaScript for navigation, table search and filters, and the page tools
- `README.md` - Basic project description

### Page Structure

- Shared navigation header with logo and menu links
- Mobile hamburger menu with overlay
- Main content area with page-specific statistics tables
- Shared footer
- Common JavaScript functionality

### Navigation System

- **Desktop**: Horizontal navigation bar with all page links visible
- **Mobile**: Hamburger menu that slides in from the right with overlay
- **Active Page**: JavaScript automatically highlights the current page in navigation
- **Menu Behavior**: Closes automatically when links are clicked or overlay is tapped

### Table Functionality

Pages include interactive data tables with:

- Search functionality to filter teams by name
- Conference dropdown filter
- Sticky headers and first columns for better data visibility
- Responsive design for mobile viewing
- "No results" message when filters return empty results

## Design System

**Before any UI, CSS, or template change, read `docs/design-system.md`**. It is the catalog of
components and the design-token reference. The look & feel is intentional. Keep it consistent.

Rules (these override convenience):

- **Use the design tokens** defined in `:root` at the top of `styles.css`:
  - colors: `--chrome`, `--brand`, `--accent`, and the text ramp `--text-1..4`
  - gradients: `--grad-brand`, `--grad-chrome`, `--grad-accent`
  - elevation: `--elev-1..3`
  - radius: `--r-sm/md/lg/pill`
  - type: `--font-sans`, `--font-mono`, and the `--fs-caption..h1` scale of 12, 14, 16, 20, 24, 32 px
  - spacing: `--space-1..5`

  **Never introduce a raw hex/rgb color, px radius, or one-off gradient/shadow when a token
  exists.** If a new value is needed, add a token instead of a literal.
- **Reuse components, don't fork them.** There is one button system (`.btn` + `.btn--*`), one
  card system (`.card` + modifiers), one `.eyebrow`. Do not create a new button/card class for a
  one-off. Use or extend the shared component.
- **Strokes are signal, used sparingly.** Rounded elements use the `background-clip`
  padding-box/border-box gradient technique (see `header` in `styles.css`), **never
  `border-image`** (it can't follow `border-radius`). Reserve left-border accents for genuine
  callouts (alerts/warnings), not default card chrome.
- **Match the type scale and the 8px spacing rhythm.** Do not add ad-hoc font sizes. Type is IBM
  Plex Sans (Plex Mono for code) at weights 400, 500, and 600. Use only that family and those weights.
- After CSS, template, or config changes, run `npm run build` and check the result locally. The
  build emits raw HTML. The pre-commit hook then formats it with prettier.

## Development Workflow

### Build System

This project uses a Node.js build system to generate HTML files from configuration:

- Run `npm run build` to regenerate all HTML files from `config/pages.json`
- The build system reads page configurations and generates corresponding HTML files
- Always run the build after you change `config/pages.json`

### Testing Changes

This is a static site. Test changes by:

1. Opening HTML files directly in a browser, or
2. Using a local web server: `python -m http.server 8000` or `npx serve`
3. Testing mobile responsiveness using browser dev tools

### Making Changes

- **Styling**: Edit `styles.css` for visual changes
- **JavaScript**: Edit the files in `js/` for interactive functionality
- **Page Configuration**: Edit `config/pages.json` for page-specific content, columns, legends, and metadata
- **Content**: The build overwrites the generated HTML files (index.html, preseason_rankings.html, and the others). Edit `config/pages.json` or `templates/` instead.
- **Navigation**: Edit `navConfig()` in `build.js`. The header nav, the `reports/index.html` nav, and the Command+K palette all use that list.

**IMPORTANT**: The build regenerates the HTML files and overwrites any direct edit. So change page content, table columns, legends, and metadata in `config/pages.json`.

### Mobile Navigation

The mobile navigation system includes:

- Hamburger icon that transforms into a slide-out menu
- Aggressive hiding of hamburger during menu transitions to prevent visual glitches
- Overlay system to close menu when clicking outside
- Responsive design that switches between desktop and mobile layouts at 768px breakpoint

## Common Tasks

### Adding New Pages

1. Add an entry for the page to `config/pages.json`.
2. If the page belongs in the nav, add it to `navConfig()` in `build.js`.
3. Run `npm run build`.

### Modifying Table Data

1. Update the JSON file in `data/` that the page's `dataSource` names, for example `data/npi.json`.
2. Run `npm run build`. The build encodes the file into `data-encoded/`.
3. Test search and filter functionality with the new data.

### Updating Styles

1. Edit `styles.css` for visual changes
2. Test responsive behavior across different screen sizes
3. Check that mobile navigation still works

## Regression checks

Before you change code, templates, config, or styles, run `npm run check:files` and `npm run check:pages`. Both must pass. After the change, run both again, then run `npm run check:compare`. It compares every page with the commit where the branch started and lists each page whose text or look changed. Every page on the list must be one that you meant to change.

A change must never break these:

- The addresses of the pages and the reports.
- `data/gameLeverages.json`, `data/newcomers.json`, `data/regulars.json`, and `data/seasonSimulations.json`. Other sites read them.
- Table search, conference filter, and sorting.

Do not loosen a check to make it pass. If a check conflicts with an approved change, report the conflict.

## Deployment

GitHub Pages serves the committed HTML directly, so the **hosting** needs no build step or CI
pipeline. Pushing to `main` publishes whatever HTML is in the repository.

That does **not** mean you can skip the build locally. The HTML files are generated artifacts.

After you edit `config/pages.json`, `templates/`, `build.js`, `styles.css`, or any input under
`data/`, run `npm run build`. When report inputs change, also run `npm run wrap-reports`. Then
commit the regenerated HTML. Nothing rebuilds in CI, so **the commit is the build**. If you
forget, the published site lags your source changes without any warning.

After `npm run wrap-reports`, check the wrapped report pages before you commit:

```bash
cd ../d3-bball-npi && uv run python scripts/check_site_reports.py --design --only REPORT_NAME
```

`--design` also runs the five `/design` skill scripts on the wrapped page, as the site serves it.
A report that passes them on its own file can fail them inside the site. Drop `--only` to check
every report page (about 10 minutes).

A report can look right on its own and break inside the site's content column. The check opens
each page in `reports/` at 1280px and 390px, in light and dark. It fails a page in these cases:

- A table scrolls sideways at 1280px.
- The report box has under 16px of space above or below its content.
- The dark background is gray instead of navy.
- A short value, such as a date, wraps onto two lines.

Fix a failure in the report's generator in `d3-bball-npi`, not in the wrapped HTML.

---

## Code comments

### Add Comments on Tricky Parts

When you work in this codebase, **comment the code that is hard to follow**. The comments help you and future agents (including Claude) understand:

- Why certain approaches were chosen
- What edge cases are being handled
- Why seemingly redundant code is actually necessary
- Browser-specific workarounds or quirks
- Complex logic that isn't immediately obvious

Comments should explain **why** the code does something. The code already shows **what** it does.

### Document Intent to Protect Against Misguided Refactors

When creating new files or making significant changes, **add a section that explains the intent**. This protects the work from misguided refactors by:

- Clarifying the purpose of the file or feature
- Explaining what problem it solves
- Setting boundaries on when/how it should be used
- Preventing well-intentioned but incorrect "improvements"

This is especially important for:
- Configuration files
- Design system documents
- Build scripts
- Complex CSS that might look "redundant" but serves a purpose
