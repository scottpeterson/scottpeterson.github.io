// table-controls.js - Search, filter, and sorting functionality

// The strongest red in the gradient is rgb(255, 100, 100). Pure red is a
// mid-tone fill: white text fails 4.5:1 on it and black text stays under 7:1.
// At rgb(255, 100, 100), black text is 7.3:1.
const RED_FLOOR = 100;

class TableController {
  constructor() {
    this.table = null;
    this.searchInput = null;
    this.conferenceFilter = null;
    this.currentData = [];
  }

  // Initialize table controls
  init() {
    try {
      // Get DOM elements
      this.searchInput = document.getElementById('teamSearch');
      this.conferenceFilter = document.getElementById('conferenceFilter');
      this.topFilter = document.getElementById('topFilter');
      this.table = document.getElementById('statsTable');

      // Table is required, but search/filter elements are optional
      if (!this.table) {
        console.log('Stats table not found on this page');
        return false;
      }

      // Hide the table until it's populated so the first visible paint already
      // has its final, content-sized columns (avoids the load-time width blip).
      this.table.classList.add('is-loading');

      // Add event listeners for search and filter if they exist
      if (this.searchInput) {
        this.searchInput.addEventListener('input', () => this.filterTable());
      }

      if (this.conferenceFilter) {
        this.conferenceFilter.addEventListener('change', () =>
          this.filterTable()
        );
      }

      if (this.topFilter) {
        this.topFilter.addEventListener('change', () => this.filterTable());
      }

      // Initialize table sorting
      this.initTableSorting();

      return true;
    } catch (error) {
      console.error('Error in TableController.init:', error);
      return false;
    }
  }

  // Load and display data
  async loadData(dataSource) {
    try {
      this.currentData = await window.dataLoader.loadData(dataSource);

      // Get page config for column mappings
      const pageConfig = window.dataLoader.getCurrentPageConfig();
      this.columnMappings = pageConfig ? pageConfig.columnMappings : {};
      this.columnFormats =
        pageConfig && pageConfig.columnFormats ? pageConfig.columnFormats : {};
      if (pageConfig && pageConfig.topFilter && this.topFilter) {
        await this.loadTopRanks(pageConfig.topFilter);
      }

      if (this.currentData && this.currentData.length > 0) {
        this.populateTable(this.currentData);
        this.populateConferenceFilter();
        this.populateSelects(pageConfig?.selects);
        this.updateProgressIndicators();
      } else {
        // Fallback: show a message if no data loaded
        this.showDataLoadingError(dataSource);
      }
    } catch (error) {
      console.error('Error loading table data:', error);
      this.showDataLoadingError(dataSource);
    } finally {
      // Reveal the fully rendered table, on success or error, so the user
      // never sees the intermediate empty or narrow state.
      this.revealTable();
    }
  }

  // Rank every team by a field of another data file, for the top-N filter
  // (config topFilter). The highest value is rank 1, and tied values share a
  // rank, so a Top 16 can show more than 16 teams when teams tie at 16th. A
  // team missing from that file, or with no value, is outside every top N.
  // If the file fails to load, the select is disabled instead of hiding every
  // row.
  async loadTopRanks(topFilter) {
    const rows = await window.dataLoader.loadData(topFilter.source);
    const values = (rows || [])
      .map(row => ({
        team: row.Team,
        value: window.D3Formats.toNumber(row[topFilter.field]),
      }))
      .filter(entry => isNaN(entry.value) === false)
      .sort((a, b) => b.value - a.value);
    this.topRanks = new Map();
    values.forEach((entry, index) => {
      const tiedAbove =
        index > 0 && values[index - 1].value === entry.value
          ? this.topRanks.get(values[index - 1].team)
          : index + 1;
      this.topRanks.set(entry.team, tiedAbove);
    });
    if (this.topRanks.size === 0) {
      this.topFilter.disabled = true;
    }
  }

  // Fade the table in once its rows are in the DOM (paired with is-loading set
  // in init()). Done in one place so every load path reveals exactly once.
  revealTable() {
    if (!this.table) {
      return;
    }
    this.table.classList.remove('is-loading');
    this.table.classList.add('is-loaded');
  }

  // Show error message when data fails to load
  showDataLoadingError(dataSource) {
    const tbody = this.table.querySelector('tbody');
    if (tbody) {
      tbody.innerHTML = `
        <tr>
          <td colspan="100%" class="table-load-error">
            Unable to load data for ${dataSource}. Please ensure you're viewing this page through a web server.
            <br><small>Try running: <code>npm start</code> or <code>python -m http.server</code></small>
          </td>
        </tr>
      `;
    }
  }

  // Populate table with data
  populateTable(data) {
    const tbody = this.table.querySelector('tbody');
    if (!tbody) {
      console.error('No tbody found in table');
      return;
    }

    tbody.innerHTML = '';

    // Get column names from table headers
    const headers = Array.from(this.table.querySelectorAll('th'));

    data.forEach((row, dataIndex) => {
      const tr = document.createElement('tr');

      // Store the original data index on the row element, so we can always
      // find the correct data, even after sorting
      tr.setAttribute('data-index', dataIndex);

      headers.forEach((header, _headerIndex) => {
        const td = document.createElement('td');
        const headerText = header.textContent;
        this.alignCell(td, headerText);

        // Map header text to data property
        let value = this.getValueFromRow(row, headerText);

        // Keep the raw value for sorting: the display text ("#54", "<1%",
        // "5'8.1") does not parse as the number it stands for.
        if (value !== null && value !== undefined) {
          td.dataset.sort = String(value);
        }

        // Apply number formatting for specific columns
        value = this.formatValue(value, headerText);

        td.textContent = value !== null && value !== undefined ? value : '';

        // Apply red font color for negative values on specific columns
        this.applyNegativeValueStyling(td, value, headerText);

        // Apply bid type coloring to team name (first column) on NPI page
        this.applyBidTypeColoring(td, row, headerText);

        tr.appendChild(td);
      });

      tbody.appendChild(tr);
    });

    // Apply initial alternating row colors
    this.reapplyRowColors();

    // Apply gradient coloring to Value Diff column on NPI page
    this.applyValueDiffGradient();
  }

  // Map header text to data property
  getValueFromRow(row, headerText) {
    // Clean header text by removing sorting arrows and extra spaces
    const cleanHeaderText = headerText.replace(/[↕↑↓]/g, '').trim();

    // Priority 1: Use explicit column mapping if defined (use clean header text)
    if (this.columnMappings && this.columnMappings[cleanHeaderText]) {
      const mappedKey = this.columnMappings[cleanHeaderText];
      if (Object.prototype.hasOwnProperty.call(row, mappedKey)) {
        const value = row[mappedKey];
        return value !== null && value !== undefined ? value : '';
      }
    }

    // Priority 1.5: Try exact header match in mappings (handles special characters)
    if (this.columnMappings) {
      for (const [configHeader, jsonKey] of Object.entries(
        this.columnMappings
      )) {
        if (configHeader === cleanHeaderText) {
          const value = row[jsonKey];
          return value !== undefined ? value : '';
        }
      }
    }

    const normalizedHeader = cleanHeaderText.toLowerCase().trim();

    // Priority 2: Direct property mapping for common cases
    const directMapping = {
      team: row.team,
      conference: row.conference,
      conf: row.conf,
      adjem: row.adjEm,
      rank: row.rank,
      teams: row.teams,
      'avg rating': row.avgRating,
      'top team': row.topTeam,
      'win %': row['Win%'],
      'win%': row['Win%'], // Handle without space
      'w-l': row.record,
      sos: row.sos,
      ppg: row.ppg,
      'fg%': row.fgPct,
      '3p%': row.threePct,
      'ft%': row.ftPct,
      oppg: row.oppg,
      'def fg%': row.defFgPct,
      steals: row.steals,
      blocks: row.blocks,
      rpg: row.rpg,
      apg: row.apg,
      player: row.player,
      'conf w-l': row.confRecord,
      streak: row.streak,
      2023: row.year2023,
      2022: row.year2022,
      2021: row.year2021,
      trend: row.trend,
      seed: row.seed,
      result: row.result,
      coach: row.coach,
      years: row.years,
      momentum: row.momentum,
      'last 10': row.last10,
      description: row.description,
      status: row.status,
      feature: row.feature,
    };

    if (directMapping[normalizedHeader] !== undefined) {
      return directMapping[normalizedHeader];
    }

    // Priority 3: Smart fallback methods
    const rowKeys = Object.keys(row);

    // Method 1: Exact match (case insensitive)
    for (const key of rowKeys) {
      if (key.toLowerCase() === normalizedHeader) {
        return row[key];
      }
    }

    // Method 2: Convert header to camelCase and try to match
    const camelCaseHeader = this.toCamelCase(normalizedHeader);
    if (row[camelCaseHeader] !== undefined) {
      return row[camelCaseHeader];
    }

    // Method 3: Fuzzy matching - remove spaces/symbols and compare
    const cleanHeader = normalizedHeader.replace(/[^a-z0-9]/g, '');
    for (const key of rowKeys) {
      const cleanKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (cleanKey === cleanHeader) {
        return row[key];
      }
    }

    // Method 4: Partial matching
    for (const key of rowKeys) {
      const cleanKey = key.toLowerCase();
      if (
        cleanKey.includes(normalizedHeader) ||
        normalizedHeader.includes(cleanKey)
      ) {
        return row[key];
      }
    }

    return '';
  }

  // Convert string to camelCase
  toCamelCase(str) {
    return str
      .replace(/(?:^\w|[A-Z]|\b\w)/g, (word, index) => {
        return index === 0 ? word.toLowerCase() : word.toUpperCase();
      })
      .replace(/\s+/g, '')
      .replace(/[^a-zA-Z0-9]/g, '');
  }

  // Format values based on column type. The formats follow the approved
  // display formats in js/formats.js. Those are ranks (#54), whole
  // percentages, <1% and >99% for simulation chances, signed values that
  // can go below zero, and heights (5'8.1). The raw value stays in the
  // cell's data-sort attribute.
  formatValue(value, headerText) {
    // Handle null/undefined/empty values but preserve zero
    if (value === null || value === undefined || value === '') {
      return '';
    }
    // Excel errors in the workbook exports ("#N/A" before a team's first
    // game, "#DIV/0!" for a team with no wins) show as a blank cell. The JSON
    // keeps the error, so a formula that breaks for every team stays visible
    // in the data.
    if (window.D3Formats.isExcelError(value)) {
      return '';
    }

    const F = window.D3Formats;

    // A page can name the format of each column in config/pages.json
    // (columnFormats): "rank", "percent", "signed:N", or "fixed:N", where N
    // is the decimals. "percent" takes a 0-100 number and shows up to one
    // decimal, so 37.5 shows as 37.5% and 100 as 100%. The setting wins over the header lists below. Those lists
    // match a header name on every page, and the same name can mean different
    // values: "SOS" is a 0-1 fraction on the preseason page and an average
    // efficiency margin on the Strength of Schedule page.
    const pageFormat = this.columnFormats
      ? this.columnFormats[headerText.replace(/[↕↑↓]/g, '').trim()]
      : undefined;
    if (pageFormat) {
      const [kind, decimals] = pageFormat.split(':');
      if (kind === 'rank') {
        return F.rank(value);
      }
      if (kind === 'percent') {
        const n = F.toNumber(value);
        return isNaN(n) ? value : String(parseFloat(F.fixed(n, 1))) + '%';
      }
      if (kind === 'signed') {
        return F.signed(value, Number(decimals));
      }
      if (kind === 'fixed') {
        return F.fixed(value, Number(decimals));
      }
    }

    // Clean header text by removing sort indicators and other symbols
    const cleanHeader = headerText.replace(/[↕↑↓]/g, '').toLowerCase().trim();
    const path = window.location.pathname;
    const currentPage =
      path.substring(path.lastIndexOf('/') + 1).replace('.html', '') || 'index';

    // Each column here is a rank. On the composite page, "Strength of
    // Record" and "Wins Above Bubble" are ranks, and the metric values are
    // elsewhere.
    const rankColumns = [
      'rank',
      'npi rank',
      'rank old',
      'projected preseason rank',
      'massey rank',
      'eff rank',
      'curr season results rank',
      'strength of record',
      'wins above bubble',
      'preseason rank',
      'median',
      'ovr_rank',
    ];
    // Season simulation chances.
    const chanceColumns = [
      'tourn%',
      'aq%',
      'at-large%',
      'alwyni',
      'f-al%',
      'sf-al%',
      'qf-al%',
      'bye%',
      'top4%',
      'top8%',
      'top16%',
    ];
    // Values that can go below zero, with their decimals. `STDEV` on the
    // current season page goes below zero. The composite page's `Stdev` does not.
    const signedColumns = {
      'value diff': 3,
      'rank diff': 0,
      'value of results': 2,
      eff: 1,
      stat: 2,
      'safe losses threshold': 2,
      dangerous: 2,
    };
    if (currentPage === 'current_season_rankings') {
      signedColumns.stdev = 2;
    }
    const fixedColumns = {
      npi: 3,
      'npi value': 3,
      'value old': 3,
      'lowest counting win': 3,
      'next game win npi': 3,
      'potential increase': 3,
      'next game loss npi': 3,
      'med-npi': 3,
      min: 3,
      max: 3,
      sos: 3,
      qwb: 2,
      'overall wins massey': 2,
      underlying: 2,
      stdev: 2,
    };

    if (rankColumns.includes(cleanHeader)) {
      return F.rank(value);
    }
    if (chanceColumns.includes(cleanHeader)) {
      return F.chance(value);
    }
    // Returning is stored as "68.62%". Preseason Win% as a fraction (0.75),
    // conference Win% as "75.0%".
    if (cleanHeader === 'returning' || cleanHeader === 'win%') {
      const isFraction =
        typeof value === 'number' && (cleanHeader === 'win%' || value <= 1);
      return F.percent(value, isFraction);
    }
    if (cleanHeader === 'height') {
      return F.height(value);
    }
    if (signedColumns[cleanHeader] !== undefined) {
      return F.signed(value, signedColumns[cleanHeader]);
    }
    if (fixedColumns[cleanHeader] !== undefined) {
      return F.fixed(value, fixedColumns[cleanHeader]);
    }
    // Integer formatting with thousand separators for returners columns
    if (
      cleanHeader === 'surp gone' ||
      cleanHeader === 'exp gone' ||
      cleanHeader === 'transfers in' ||
      cleanHeader === '5th'
    ) {
      // If the original value is already a formatted string, return it as-is
      if (typeof value === 'string' && value.includes(',')) {
        return value.trim();
      }
      const numericValue = parseFloat(value);
      if (isNaN(numericValue) === false) {
        return Math.round(numericValue).toLocaleString();
      }
    }

    // Return original value if no formatting rules apply
    return value;
  }

  // Apply red font color for negative values on specific columns
  applyNegativeValueStyling(td, value, headerText) {
    // Clean header text by removing sort indicators and other symbols
    const cleanHeader = headerText.replace(/[↕↑↓]/g, '').toLowerCase().trim();

    // Columns that show negative values in red font
    // Format: { 'page-identifier': ['column1', 'column2'] }
    // Note: 'value diff' uses gradient coloring instead, so it's not listed here
    const negativeValueColumns = {
      npi: ['rank diff'],
      current_season_rankings: ['value of results', 'stat'],
      conference_rankings: ['stat'],
    };

    // Get current page identifier
    const path = window.location.pathname;
    const currentPage =
      path.substring(path.lastIndexOf('/') + 1).replace('.html', '') || 'index';

    // Check whether this column shows negative values in red font
    const pageColumns = negativeValueColumns[currentPage];
    if (pageColumns && pageColumns.includes(cleanHeader)) {
      // Parse the value and check if it's negative
      // Handle both standard negative notation (-5) and accounting notation (5)
      let isNegative;

      if (typeof value === 'string') {
        const trimmed = value.trim();
        // Check for accounting notation: (number) means negative
        if (/^\(\d+\.?\d*\)$/.test(trimmed)) {
          isNegative = true;
        } else {
          // Standard negative check
          const numericValue = parseFloat(trimmed.replace(/[^\d.-]/g, ''));
          isNegative = !isNaN(numericValue) && numericValue < 0;
        }
      } else {
        isNegative = typeof value === 'number' && value < 0;
      }

      if (isNegative) {
        td.style.color = 'var(--danger)';
      }
    }
  }

  // Apply bid type coloring to team name on NPI page
  // Green is an automatic bid, and blue is a projected at-large bid. Orange is for the
  // next 15 teams in women's basketball. The other sports have no such group.
  applyBidTypeColoring(td, row, headerText) {
    // Clean header text
    const cleanHeader = headerText.replace(/[↕↑↓]/g, '').toLowerCase().trim();

    // Only apply to Team column on NPI page
    if (cleanHeader !== 'team') {
      return;
    }

    // Check if we're on the NPI page
    const path = window.location.pathname;
    const currentPage =
      path.substring(path.lastIndexOf('/') + 1).replace('.html', '') || 'index';

    if (currentPage !== 'npi') {
      return;
    }

    // Get bid type from row data
    const bidType = row['Bid Type'] || row['bid type'] || row.bidType || '';

    // NOTE: these are intentional data-visualization colors (categorical bid
    // types), NOT theme chrome, so they do not map to the design tokens.
    // Each clears Web Content Accessibility Guidelines (WCAG) AA (4.5:1) on
    // both the white and the striped row (#e9ecef). The 2026-11-07 contrast sweep measured the former forest
    // green, dodger blue, and dark orange at 4.4, 3.2, and 2.3.
    if (bidType === 'AQ') {
      // Green for automatic qualifier
      td.style.color = '#1A701A';
      td.style.fontWeight = 'bold';
    } else if (/^AL-\d{2}$/.test(bidType)) {
      const bidNumber = parseInt(bidType.split('-')[1], 10);
      // The build counts the at-large bids of each other sport. A sport with no
      // count has no blue names.
      const { sportCode, atLargeBids = 0 } = window.__PAGE_CONFIG__ || {};
      const lastBid = sportCode ? atLargeBids : 21;
      const lastOrange = sportCode ? 0 : 36;
      if (bidNumber >= 1 && bidNumber <= lastBid) {
        // Blue for the projected at-large bids
        td.style.color = '#1259A8';
        td.style.fontWeight = 'bold';
      } else if (bidNumber > lastBid && bidNumber <= lastOrange) {
        // Orange for at-large bids AL-22 through AL-36
        td.style.color = '#9C4D00';
        td.style.fontWeight = 'bold';
      }
    }
  }

  // Apply gradient coloring to specified columns on NPI page
  applyValueDiffGradient() {
    // Only apply on NPI page
    const path = window.location.pathname;
    const currentPage =
      path.substring(path.lastIndexOf('/') + 1).replace('.html', '') || 'index';

    if (currentPage !== 'npi') {
      return;
    }

    // Columns to apply gradient to, with their gradient direction
    // 'standard' = for columns with positive and negative values, centered on 0 (green for positive, red for negative)
    // 'range' = for all-positive columns, green for max, red for min (higher is better)
    // 'inverted' = for all-positive columns, red for max, green for min (lower is better)
    const gradientColumns = {
      'value diff': 'standard',
      'rem games < 50.00 npi': 'inverted',
      'lowest counting win': 'range',
    };

    const headers = Array.from(this.table.querySelectorAll('th'));
    const tbody = this.table.querySelector('tbody');
    const rows = tbody.querySelectorAll('tr');

    // Process each gradient column
    Object.entries(gradientColumns).forEach(([columnName, direction]) => {
      let columnIndex = -1;

      headers.forEach((header, index) => {
        const headerText = header.textContent.replace(/[↕↑↓]/g, '').trim();
        if (headerText.toLowerCase() === columnName) {
          columnIndex = index;
        }
      });

      if (columnIndex === -1) {
        return;
      }

      // Get all values from the column
      const values = [];

      rows.forEach(row => {
        const cell = row.cells[columnIndex];
        if (cell) {
          const value = this.parseNumericValue(cell.textContent);
          if (!isNaN(value)) {
            values.push({ cell, value });
          }
        }
      });

      if (values.length === 0) {
        return;
      }

      // Find min and max values
      const allValues = values.map(v => v.value);
      const maxValue = Math.max(...allValues);
      const minValue = Math.min(...allValues);

      // Apply gradient colors
      values.forEach(({ cell, value }) => {
        const color = this.getGradientColor(
          value,
          minValue,
          maxValue,
          direction
        );
        cell.style.backgroundColor = color;
        // Use dark text for readability
        cell.style.color = '#000';
      });
    });
  }

  // Calculate the gradient color.
  // direction: 'standard' = green for high/positive, red for low/negative
  //            'inverted' = red for high, green for low (for columns where lower is better)
  getGradientColor(value, min, max, direction = 'standard') {
    // Handle edge case where all values are the same
    if (min === max) {
      return '#ffffff';
    }

    let r, g, b;

    if (direction === 'range') {
      // Range: red (min) -> white (middle) -> green (max)
      // Uses the column's own min/max range
      const ratio = (value - min) / (max - min);

      if (ratio <= 0.5) {
        // Lower half: red to white
        const subRatio = ratio * 2; // 0 to 1 within this half
        r = 255; // stays 255
        g = Math.round(RED_FLOOR + (255 - RED_FLOOR) * subRatio); // RED_FLOOR -> 255
        b = Math.round(RED_FLOOR + (255 - RED_FLOOR) * subRatio); // RED_FLOOR -> 255
      } else {
        // Upper half: white to green
        const subRatio = (ratio - 0.5) * 2; // 0 to 1 within this half
        r = Math.round(255 - 255 * subRatio); // 255 -> 0
        g = Math.round(255 - (255 - 180) * subRatio); // 255 -> 180
        b = Math.round(255 - 255 * subRatio); // 255 -> 0
      }
    } else if (direction === 'inverted') {
      // Inverted: green (min) -> white (middle) -> red (max)
      // Uses the column's own min/max range (lower is better)
      const ratio = (value - min) / (max - min);

      if (ratio <= 0.5) {
        // Lower half: green to white
        const subRatio = ratio * 2; // 0 to 1 within this half
        r = Math.round(subRatio * 255); // 0 -> 255
        g = Math.round(180 + (255 - 180) * subRatio); // 180 -> 255
        b = Math.round(subRatio * 255); // 0 -> 255
      } else {
        // Upper half: white to red
        const subRatio = (ratio - 0.5) * 2; // 0 to 1 within this half
        r = 255; // stays 255
        g = Math.round(255 - (255 - RED_FLOOR) * subRatio); // 255 -> RED_FLOOR
        b = Math.round(255 - (255 - RED_FLOOR) * subRatio); // 255 -> RED_FLOOR
      }
    } else {
      // Standard: handle positive/negative values
      if (value >= 0) {
        // Positive values: white to bright green
        // Normalize to 0-1 range (0 = white, 1 = green)
        const ratio = max > 0 ? value / max : 0;
        r = Math.round(255 - 255 * ratio); // 255 -> 0
        g = Math.round(255 - (255 - 180) * ratio); // 255 -> 180 (bright green)
        b = Math.round(255 - 255 * ratio); // 255 -> 0
      } else {
        // Negative values: white to bright red
        // Normalize to 0-1 range (0 = white, 1 = red)
        const ratio = min < 0 ? value / min : 0;
        r = 255; // stays at 255
        g = Math.round(255 - (255 - RED_FLOOR) * ratio); // 255 -> RED_FLOOR
        b = Math.round(255 - (255 - RED_FLOOR) * ratio); // 255 -> RED_FLOOR
      }
    }

    return `rgb(${r}, ${g}, ${b})`;
  }

  // Populate conference filter with unique values
  populateConferenceFilter() {
    try {
      // Skip if no conference filter exists on this page
      if (!this.conferenceFilter) {
        return;
      }

      const conferences = new Set();

      this.currentData.forEach(row => {
        const conf = row.conf || row.conference || row.Conf;
        if (conf) {
          conferences.add(conf);
        }
      });

      // Clear existing options except "All Conferences"
      this.conferenceFilter.innerHTML =
        '<option value="">All Conferences</option>';

      // Add conference options
      Array.from(conferences)
        .sort()
        .forEach(conf => {
          const option = document.createElement('option');
          option.value = conf;
          option.textContent = conf;
          this.conferenceFilter.appendChild(option);
        });
    } catch (error) {
      console.error('Error populating conference filter:', error);
    }
  }

  // A page with config textColumns aligns those columns left and its numbers right. Each
  // other page keeps the alignment of styles.css.
  alignCell(cell, name) {
    const { textColumns } = window.dataLoader.getCurrentPageConfig() || {};
    if (textColumns) {
      cell.classList.add(textColumns.includes(name) ? 'is-text' : 'is-number');
    }
  }

  // Fill the dropdowns of config selects, and choose the rows of their first options. A
  // dropdown with one value stays hidden.
  populateSelects(selects = []) {
    if (selects.length === 0) {
      return;
    }
    this.selects = selects.map(({ field, all, option = '{value}' }) => {
      const select = document.querySelector(`select[data-field="${field}"]`);
      // The seasons keep the order of the data, with the newest first.
      const values = [...new Set(this.currentData.map(row => row[field]))];
      if (all) {
        select.add(new Option(all, ''));
        values.sort();
      }
      for (const value of values.filter(Boolean)) {
        select.add(new Option(option.replace('{value}', value), value));
      }
      select.parentElement.hidden = values.length < 2;
      select.addEventListener('change', () => this.filterTable());
      return select;
    });
    this.table.querySelectorAll('th').forEach(th => {
      this.alignCell(th, th.textContent.trim());
    });
    this.filterTable();
  }

  // Filter table based on search and conference filter
  filterTable() {
    try {
      const searchTerm = this.searchInput
        ? this.searchInput.value.toLowerCase()
        : '';
      const conference = this.conferenceFilter
        ? this.conferenceFilter.value
        : '';
      const topN =
        this.topFilter && this.topRanks ? Number(this.topFilter.value) : 0;

      const tbody = this.table.querySelector('tbody');
      if (!tbody) {
        return;
      }

      const { searchColumns } = window.dataLoader.getCurrentPageConfig() || {};
      const season = this.selects?.find(s => s.dataset.field === 'Season');
      const year = document.querySelector('.page-year');
      if (season && year) {
        document.title = document.title.replace(year.textContent, season.value);
        year.textContent = season.value;
      }

      const rows = tbody.querySelectorAll('tr');
      let visibleRows = 0;

      rows.forEach(row => {
        if (!row.cells || row.cells.length === 0) {
          return;
        }

        // Get team name (usually first column)
        const teamCell = row.cells[0];
        let teamName = teamCell ? teamCell.textContent.toLowerCase() : '';

        // Get conference from data using the stored data index
        // This works correctly even after sorting because we store the original index
        let rowConference = '';
        let rowTeam = '';
        const dataIndex = parseInt(row.getAttribute('data-index'));
        if (
          this.currentData &&
          !isNaN(dataIndex) &&
          this.currentData[dataIndex]
        ) {
          rowConference =
            this.currentData[dataIndex].conf ||
            this.currentData[dataIndex].conference ||
            this.currentData[dataIndex].Conf ||
            '';
          rowTeam = this.currentData[dataIndex].Team || '';
        }
        const values = this.currentData?.[dataIndex] || {};
        if (searchColumns) {
          teamName = searchColumns
            .map(name => values[name] || '')
            .join('\n')
            .toLowerCase();
        }
        const matchesSelects = (this.selects || []).every(
          select =>
            !select.value || values[select.dataset.field] === select.value
        );

        // Check matches
        const matchesSearch = teamName.includes(searchTerm);
        const matchesConference =
          conference === '' || rowConference === conference;
        const teamRank = topN > 0 ? this.topRanks.get(rowTeam) : undefined;
        const matchesTop =
          topN === 0 || (teamRank !== undefined && teamRank <= topN);

        if (
          matchesSearch &&
          matchesConference &&
          matchesTop &&
          matchesSelects
        ) {
          row.style.display = '';
          visibleRows++;
        } else {
          row.style.display = 'none';
        }
      });

      // Restripe only the visible rows
      this.reapplyRowColors();

      this.showNoResults(visibleRows === 0);
    } catch (error) {
      console.error('Error in filterTable:', error);
    }
  }

  // Reapply alternating row colors to visible rows only
  reapplyRowColors() {
    try {
      const tbody = this.table.querySelector('tbody');
      if (!tbody) {
        return;
      }

      const allRows = tbody.querySelectorAll('tr');
      const visibleRows = Array.from(allRows).filter(
        row => row.style.display !== 'none'
      );

      // Reset all row colors first
      allRows.forEach(row => {
        const cells = row.querySelectorAll('td');
        cells.forEach(cell => {
          // Reset background color for all cells except first column (which has special styling)
          if (cell !== row.cells[0]) {
            cell.style.backgroundColor = '';
          }
        });
        // Reset row background
        row.style.backgroundColor = '';
      });

      // Apply alternating colors to visible rows only
      visibleRows.forEach((row, visibleIndex) => {
        const isEven = visibleIndex % 2 === 1; // 0-based index, so second row (index 1) is "even" in display
        const cells = row.querySelectorAll('td');

        if (isEven) {
          // Apply gray background for even rows
          row.style.backgroundColor = '#e9ecef';
          cells.forEach(cell => {
            cell.style.backgroundColor = '#e9ecef';
          });
        } else {
          // Apply white background for odd rows
          row.style.backgroundColor = '#fff';
          cells.forEach(cell => {
            cell.style.backgroundColor = '#fff';
          });
        }
      });
    } catch (error) {
      console.error('Error in reapplyRowColors:', error);
    }
  }

  // Show/hide "No results" message
  showNoResults(show) {
    try {
      let noResultsMsg = document.querySelector('.no-results');

      if (noResultsMsg) {
        noResultsMsg.remove();
      }

      if (show && this.table) {
        noResultsMsg = document.createElement('div');
        noResultsMsg.className = 'no-results';
        noResultsMsg.textContent = 'No matching results found';

        if (this.table.parentNode) {
          this.table.parentNode.insertBefore(
            noResultsMsg,
            this.table.nextSibling
          );
        }
      }
    } catch (error) {
      console.error('Error in showNoResults:', error);
    }
  }

  // Initialize table sorting functionality
  initTableSorting() {
    try {
      const headers = this.table.querySelectorAll('th');
      headers.forEach((header, index) => {
        header.style.cursor = 'pointer';
        header.style.userSelect = 'none';
        // Don't override position - let CSS sticky positioning work

        // Add sorting indicator. The `<span>` is empty on purpose: styles.css
        // draws the icon (an SVG mask) from th[data-sort]. With no glyph text,
        // header.textContent stays clean for the column-name lookups below.
        // aria-sort gives screen readers the state instead.
        const sortIndicator = document.createElement('span');
        sortIndicator.className = 'sort-indicator';
        sortIndicator.setAttribute('aria-hidden', 'true');
        header.appendChild(sortIndicator);

        header.addEventListener('click', () => this.sortTable(index, header));
        // Keyboard access: Tab reaches each header, and Enter or Space sorts.
        header.tabIndex = 0;
        header.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            this.sortTable(index, header);
          }
        });
      });
    } catch (error) {
      console.error('Error in initTableSorting:', error);
    }
  }

  // Parse bid type value for sorting. AQ (automatic qualifier) returns 0.
  // AL-01 returns 1, AL-02 returns 2, and so on. Non-bid values return a high
  // number so they sort last.
  parseBidTypeValue(value) {
    if (typeof value !== 'string') {
      return 9999;
    }

    const trimmed = value.trim();

    // "AQ" (automatic qualifier) sorts first
    if (trimmed === 'AQ') {
      return 0;
    }

    // AL-XX values sort by their numeric portion. In the other sports, a place can
    // have three digits.
    const alMatch = trimmed.match(
      window.__PAGE_CONFIG__?.sportCode ? /^AL-(\d+)$/ : /^AL-(\d{2})$/
    );
    if (alMatch) {
      return parseInt(alMatch[1], 10);
    }

    // Everything else sorts last
    return 9999;
  }

  // Parse a numeric value, handling accounting notation where parentheses denote negatives
  // For example, "(5.2)" becomes -5.2, and "5.2" stays 5.2
  parseNumericValue(value) {
    if (typeof value !== 'string') {
      return parseFloat(value);
    }

    const trimmed = value.trim();

    // Skip spreadsheet error values such as "#DIV/0!", "#N/A", and "#VALUE!".
    if (trimmed.startsWith('#') || trimmed === '' || trimmed === '-') {
      return NaN;
    }

    // Check for accounting notation: (number) means negative
    // Match pattern like "(123.45)" or "(123)"
    const accountingMatch = trimmed.match(/^\((\d+\.?\d*)\)$/);
    if (accountingMatch) {
      return -parseFloat(accountingMatch[1]);
    }

    // Standard parsing: remove non-numeric characters except minus and decimal
    return parseFloat(trimmed.replace(/[^\d.-]/g, ''));
  }

  // Sort table by column
  sortTable(columnIndex, header) {
    try {
      const tbody = this.table.querySelector('tbody');
      if (!tbody) {
        return;
      }

      // Also the hidden rows, because a filter can show them after the sort.
      const rows = Array.from(tbody.querySelectorAll('tr'));
      const isAscending = header.getAttribute('data-sort') !== 'asc';

      // Clear all sort indicators. CSS swaps the icon from data-sort. See
      // "Sort indicators" in styles.css.
      this.table.querySelectorAll('th .sort-indicator').forEach(indicator => {
        indicator.parentElement.removeAttribute('data-sort');
        indicator.parentElement.removeAttribute('aria-sort');
      });

      // Set current sort indicator
      header.setAttribute('data-sort', isAscending ? 'asc' : 'desc');
      header.setAttribute(
        'aria-sort',
        isAscending ? 'ascending' : 'descending'
      );

      // Check if sorting Bid Type column
      const headerText = header.textContent.replace(/[↕↑↓]/g, '').trim();
      const isBidTypeColumn = headerText.toLowerCase() === 'bid type';

      // Sort rows
      rows.sort((a, b) => {
        // Sort on the raw value that populateTable stored in data-sort. If
        // data-sort is missing, use the display text.
        const sortText = cell => (cell.dataset.sort ?? cell.textContent).trim();
        const aVal = sortText(a.cells[columnIndex]);
        const bVal = sortText(b.cells[columnIndex]);

        // A blank cell (no value yet, such as Conf SOS before a team's first
        // conference game) sorts last in both directions. Otherwise blanks
        // would fall back to text comparison and land at the top of an
        // ascending rank sort.
        if (aVal === '' || bVal === '') {
          return (aVal === '') - (bVal === '');
        }

        let result;

        // Use special sorting for Bid Type column
        if (isBidTypeColumn) {
          const aBid = this.parseBidTypeValue(aVal);
          const bBid = this.parseBidTypeValue(bVal);
          result = aBid - bBid;
        } else {
          // Try to parse as numbers, handling parentheses as negative values
          const aNum = this.parseNumericValue(aVal);
          const bNum = this.parseNumericValue(bVal);

          if (!isNaN(aNum) && !isNaN(bNum)) {
            result = aNum - bNum;
          } else {
            result = aVal.localeCompare(bVal);
          }
        }

        return isAscending ? result : -result;
      });

      // Reorder rows in DOM
      rows.forEach(row => tbody.appendChild(row));

      // Reapply alternating row colors after sorting
      this.reapplyRowColors();

      // Reapply Value Diff gradient after sorting
      this.applyValueDiffGradient();
    } catch (error) {
      console.error('Error in sortTable:', error);
    }
  }

  // Update progress indicators for Publishing Tracker
  updateProgressIndicators() {
    try {
      // Check if progress indicators exist on this page
      const scheduleProgressElement =
        document.getElementById('scheduleProgress');
      const rosterProgressElement = document.getElementById('rosterProgress');

      if (
        !scheduleProgressElement ||
        !rosterProgressElement ||
        !this.currentData
      ) {
        return; // Not the Publishing Tracker page or no data
      }

      const totalTeams = this.currentData.length;
      if (totalTeams === 0) {
        return;
      }

      // Count TRUE values for Schedule Published
      const schedulePublished = this.currentData.filter(
        row =>
          row['Schedule Published?'] === 'TRUE' ||
          row['Schedule Published?'] === true
      ).length;

      // Count TRUE values for Roster Published
      const rosterPublished = this.currentData.filter(
        row =>
          row['Roster Published?'] === 'TRUE' ||
          row['Roster Published?'] === true
      ).length;

      // Whole-number percentages (approved display formats, js/formats.js)
      const schedulePercentage = window.D3Formats.fixed(
        (schedulePublished / totalTeams) * 100,
        0
      );
      const rosterPercentage = window.D3Formats.fixed(
        (rosterPublished / totalTeams) * 100,
        0
      );

      // Update text displays
      scheduleProgressElement.textContent = `${schedulePercentage}%`;
      rosterProgressElement.textContent = `${rosterPercentage}%`;

      // Update progress bars
      const scheduleProgressFill = document.getElementById(
        'scheduleProgressFill'
      );
      const rosterProgressFill = document.getElementById('rosterProgressFill');

      if (scheduleProgressFill) {
        scheduleProgressFill.style.width = `${schedulePercentage}%`;
      }

      if (rosterProgressFill) {
        rosterProgressFill.style.width = `${rosterPercentage}%`;
      }

      console.log(
        `Progress updated: Schedules ${schedulePercentage}% (${schedulePublished}/${totalTeams}), Rosters ${rosterPercentage}% (${rosterPublished}/${totalTeams})`
      );
    } catch (error) {
      console.error('Error updating progress indicators:', error);
    }
  }
}

// Create global instance
window.tableController = new TableController();
