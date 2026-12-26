/**
 * Team Summary Module
 *
 * Aggregates team data from all data sources and displays it in a modal.
 * Used by the command palette's "Search Team" action.
 *
 * Features:
 * - Searches the names of the schools in data/schools.json
 * - Aggregates data from NPI, Season Simulations, Rankings, and other pages
 * - Displays a modal with the statistics of the school's team in one sport
 * - Has a menu with the sports of the school
 *
 * Dependencies:
 * - data-loader.js (for fetching JSON data)
 * - command-palette.css (for modal styling)
 */

(function () {
  'use strict';

  // ==========================================================================
  // Configuration
  // ==========================================================================

  /**
   * Data sources to aggregate team information from.
   * Maps data source name to display configuration.
   *   year      the name of the table in `years` of data/sports.json, if it is not the source
   *   home      true if only women's basketball has the table
   *   match     a field whose name has the unit of the sport, for example Goal Rating.
   *             The name in the data is then the label.
   *   label     a number in braces is on the scale of women's basketball
   *   optional  true if a sport has the value only while a team has a value that is not zero
   */
  const DATA_SOURCES = {
    npi: {
      title: 'NPI rankings',
      fields: [
        { key: 'NPI Rank', label: 'NPI rank', format: 'rank' },
        { key: 'NPI Value', label: 'NPI value', decimals: 3 },
        { key: 'Bid Type', label: 'Bid type' },
        { key: 'Qual Wins', label: 'Qualifying wins' },
        {
          key: 'Qual Losses',
          label: 'Qualifying losses',
          computed: row => (row['Qual Games'] ?? 0) - (row['Qual Wins'] ?? 0),
        },
        { key: 'QWB', label: 'QWB', decimals: 2 },
        {
          key: 'Lowest Counting Win',
          label: 'Lowest counting win',
          decimals: 3,
        },
        { key: 'Rem Games < 50.00 NPI', label: 'Remaining games < 50 NPI' },
      ],
    },
    seasonSimulations: {
      title: 'Season simulations',
      fields: [
        { key: 'Tourn%', label: 'Tournament %', format: 'chance' },
        { key: 'AQ%', label: 'Auto bid %', format: 'chance' },
        { key: 'ALWYNI%', label: 'ALWYNI', format: 'chance' },
        { key: 'MedW', label: 'Median wins' },
        { key: 'MedL', label: 'Median losses' },
        { key: 'MedT', label: 'Median ties', optional: true },
        { key: 'Med-NPI', label: 'Median NPI', decimals: 3 },
      ],
    },
    currentSeasonRankings: {
      title: 'Current season results model',
      fields: [
        { key: 'Rank', label: 'Current rank', format: 'rank' },
        {
          key: 'Value of Results',
          label: 'Results value',
          decimals: 2,
          format: 'signed',
        },
        { key: 'TOP 50 W', label: 'Top {50} wins' },
        { key: 'OUT OF TOP 30 L', label: 'Losses outside top {30}' },
        {
          key: 'Overall Wins Massey',
          label: 'Overall wins (Massey)',
          decimals: 2,
        },
        {
          match: /^Overall Wins \w+ Rating Rank$/,
          label: 'Overall wins (rating rank)',
          decimals: 2,
        },
      ],
    },
    compositeRankings: {
      title: 'Composite rankings',
      fields: [
        { key: 'OVR_RANK', label: 'Overall rank', format: 'rank' },
        { key: 'MEDIAN', label: 'Median rank', format: 'rank' },
        { key: 'Massey Rank', label: 'Massey', format: 'rank' },
        { key: 'Eff Rank', label: 'Efficiency rank', format: 'rank' },
        { match: /^\w+ Rating Rank$/, format: 'rank' },
        {
          key: 'Strength of Record',
          label: 'Strength of record',
          format: 'rank',
        },
        {
          key: 'Wins Above Bubble',
          label: 'Wins above bubble',
          format: 'rank',
        },
      ],
    },
    teamRatings: {
      title: 'Team ratings',
      fields: [
        { key: 'AdjEM Rank', label: 'AdjEM rank', format: 'rank' },
        { key: 'AdjEM', label: 'AdjEM', decimals: 1, format: 'signed' },
        { key: 'AdjO', label: 'AdjO', decimals: 1 },
        { key: 'AdjD', label: 'AdjD', decimals: 1 },
        { key: 'Pre Rank', label: 'Preseason rank', format: 'rank' },
        { match: /^\w+ Rating Rank$/, format: 'rank' },
        { match: /^\w+ Rating$/, decimals: 2, format: 'signed' },
        { match: /^\w+ For$/, decimals: 2 },
        { match: /^\w+ Against$/, decimals: 2 },
      ],
    },
    strengthOfSchedule: {
      title: 'Strength of schedule',
      fields: [
        { key: 'SOS Rank', label: 'SOS rank', format: 'rank' },
        {
          key: 'NC SOS Rank',
          label: 'Non-conference SOS rank',
          format: 'rank',
        },
        { key: 'Future SOS Rank', label: 'Future SOS rank', format: 'rank' },
      ],
    },
    preseasonRankings: {
      title: 'Preseason rankings',
      home: true,
      year: 'seasonSimulations',
      fields: [
        {
          key: 'Projected Preseason Rank',
          label: 'Preseason rank',
          format: 'rank',
        },
        { key: 'Returning', label: 'Returning scoring', format: 'percent' },
        {
          key: 'Safe Loss Threshold',
          label: 'Safe losses',
          decimals: 2,
          format: 'signed',
        },
      ],
    },
    returners: {
      title: 'Returning minutes',
      home: true,
      year: 'seasonSimulations',
      fields: [
        { key: 'Surp Gone', label: 'Surprise gone' },
        { key: 'Exp Gone', label: 'Expected gone' },
        { key: 'Transfers In', label: 'Transfers in' },
        { key: '5th', label: '5th year' },
      ],
    },
    publishingTracker: {
      title: 'Publishing status',
      home: true,
      year: 'seasonSimulations',
      compact: true, // Use compact grid layout (2 columns, centered)
      fields: [
        { key: 'Schedule Published?', label: 'Schedule' },
        { key: 'Roster Published?', label: 'Roster' },
      ],
    },
    // Conference rankings: loaded for the conference rank lookup. The entry has no fields, so
    // it renders no section, but the data is cached.
    conferenceRankings: {
      title: 'Conference rankings',
      fields: [],
    },
  };

  // ==========================================================================
  // State
  // ==========================================================================

  const HOME_SPORT = 'wbb';
  // The schools and the sports, in the order of data/schools.json and data/sports.json
  let schools = [];
  let allSports = [];
  // The number of the last request. A slow answer for an earlier choice is not shown.
  let request = 0;
  let modal = null;

  // ==========================================================================
  // Icons (same as command-palette.js)
  // ==========================================================================

  const ICONS = {
    close:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  };

  // ==========================================================================
  // Data Loading
  // ==========================================================================

  /** Loads the schools and the sports one time. It is false if a list did not load. */
  let loading = null;
  function loadLists() {
    loading ??= (async () => {
      const [names, seasons] = await Promise.all(
        ['schools', 'sports'].map(source => window.dataLoader.loadData(source))
      );
      schools = names;
      allSports = seasons.flatMap(({ sports }) => sports);
      if (schools.length === 0 || allSports.length === 0) {
        loading = null;
        return false;
      }
      return true;
    })();
    return loading;
  }

  /** The tables of a sport, as [source, rows]. A sport does not have every table. */
  function loadTables(sport) {
    const has = source =>
      ['seasonSimulations', 'conferenceRankings'].includes(source) ||
      sport[source] === true;
    const sources = Object.keys(DATA_SOURCES).filter(source =>
      DATA_SOURCES[source].home ? sport.code === HOME_SPORT : has(source)
    );
    return Promise.all(
      sources.map(async source => {
        // The ratings of women's basketball have their own file name.
        const file = source === 'teamRatings' ? 'efficiencyMargin' : source;
        const path =
          sport.code === HOME_SPORT ? file : `${sport.code}/${source}`;
        return [source, await window.dataLoader.loadData(path)];
      })
    );
  }

  /**
   * Searches for teams matching the query.
   * Returns an array of team names sorted by relevance.
   */
  function searchTeams(query) {
    const normalizedQuery = query.toLowerCase().trim();
    if (normalizedQuery === '') {
      return [];
    }

    const matches = [];

    schools.forEach(({ name: team }) => {
      const normalizedTeam = team.toLowerCase();

      // Exact match gets highest priority
      if (normalizedTeam === normalizedQuery) {
        matches.push({ team, score: 100 });
      }
      // Starts with query gets high priority
      else if (normalizedTeam.startsWith(normalizedQuery)) {
        matches.push({ team, score: 75 });
      }
      // Contains query gets medium priority
      else if (normalizedTeam.includes(normalizedQuery)) {
        matches.push({ team, score: 50 });
      }
    });

    // Sort by score (descending) then alphabetically
    matches.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.team.localeCompare(b.team);
    });

    // Return top 10 matches
    return matches.slice(0, 10).map(m => m.team);
  }

  /** The fields of a table that has a unit in the names, with the name in the data. */
  function fieldsOf(config, rows) {
    return config.fields.flatMap(field => {
      if (field.optional && !rows.some(row => row[field.key])) {
        return [];
      }
      if (!field.match) {
        return [field];
      }
      const key = Object.keys(rows[0]).find(name => field.match.test(name));
      const label = key && key.charAt(0) + key.slice(1).toLowerCase();
      return key ? [{ label, ...field, key }] : [];
    });
  }

  /** The label of a field, with the limits that the page of the sport has. */
  function labelOf(label, row, tables) {
    const ratings = tables.find(([name]) => name === 'teamRatings');
    return label.replace(/\{(\d+)\}/, (_, top) =>
      'Overall Wins Massey' in row
        ? top
        : window.D3Formats.topOnScale(Number(top), ratings[1].length)
    );
  }

  /**
   * The number of at-large bids of the sport. Each simulation has all of them, so it is the
   * sum of the chances of the teams, as in countAtLargeBids() of lib/sport-pages.js.
   */
  function atLargeBids(tables) {
    const simulations = tables.find(([name]) => name === 'seasonSimulations');
    const chances = simulations[1].map(row => parseFloat(row['At-Large%']));
    return Math.round(chances.reduce((sum, chance) => sum + chance, 0) / 100);
  }

  /**
   * Gets the data of a team from the tables of a sport.
   */
  function getTeamData(teamName, sport, tables) {
    const teamData = {
      name: teamName,
      conference: null,
      conferenceRank: null,
      sections: [],
    };
    const conferences = tables.find(([name]) => name === 'conferenceRankings');

    for (const [source, rows] of tables) {
      const config = DATA_SOURCES[source];
      const teamRow = rows.find(row => row.Team === teamName);
      if (!teamRow) {
        continue;
      }
      if (teamData.conference === null && teamRow.Conf) {
        teamData.conference = teamRow.Conf;
        teamData.conferenceRank = conferences?.[1].find(
          row => row.Conf === teamRow.Conf
        )?.Rank;
      }

      const stats = [];
      for (const field of fieldsOf(config, rows)) {
        // Support computed fields (calculated from other fields in the row)
        const value = field.computed
          ? field.computed(teamRow)
          : teamRow[field.key];
        if (
          value !== undefined &&
          value !== null &&
          value !== '' &&
          window.D3Formats.isExcelError(value) === false
        ) {
          stats.push({
            label: labelOf(field.label, teamRow, tables),
            value: formatValue(value, field),
            tier:
              field.key === 'Bid Type'
                ? getBidTier(value, atLargeBids(tables))
                : null,
          });
        }
      }

      if (stats.length > 0) {
        const year = sport.years?.[config.year || source];
        teamData.sections.push({
          title: [config.title, year].filter(Boolean).join(' '),
          compact: config.compact || false,
          stats,
        });
      }
    }

    return teamData;
  }

  /**
   * Formats a value for display with the approved display formats
   * (js/formats.js). field.format picks the kind. The kinds are 'rank' (#54),
   * 'chance' (<1%, 81%, >99%), 'percent' (81%), and 'signed' (+9.9).
   * Without a kind, a number shows field.decimals places. If
   * field.decimals is not set, the number shows as an integer.
   */
  function formatValue(value, field) {
    const F = window.D3Formats;
    const decimals = field.decimals ?? 0;
    if (field.format === 'rank') {
      return String(F.rank(value));
    }
    if (field.format === 'chance') {
      return String(F.chance(value));
    }
    if (field.format === 'percent') {
      return String(F.percent(value, typeof value === 'number' && value <= 1));
    }
    if (field.format === 'signed') {
      return String(F.signed(value, decimals));
    }
    if (typeof value === 'number') {
      return F.fixed(value, decimals);
    }
    return String(value);
  }

  /**
   * Gets the bid status tier for highlighting.
   * Returns: 'green' for an automatic qualifier (AQ) or a projected at-large bid
   *          'orange' for the 15 places after the last at-large bid (bubble)
   *          'red' for all other values (outside looking in)
   */
  function getBidTier(value, lastBid) {
    if (value === 'AQ') {
      return 'green';
    }

    const match = String(value).match(/^AL-(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num >= 1 && num <= lastBid) {
        return 'green';
      }
      if (num > lastBid && num <= lastBid + 15) {
        return 'orange';
      }
    }

    return 'red';
  }

  // ==========================================================================
  // Modal DOM
  // ==========================================================================

  /**
   * Creates the team summary modal if it doesn't exist.
   */
  function ensureModal() {
    if (modal) {
      return;
    }

    modal = document.createElement('div');
    modal.className = 'team-summary-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', 'Team Summary');

    modal.innerHTML = `
      <div class="team-summary-header">
        <h2 class="team-summary-title">Team Summary</h2>
        <button class="team-summary-close" aria-label="Close">${ICONS.close}</button>
      </div>
      <div class="team-summary-sport" hidden>
        <select class="team-summary-select" aria-label="Sport"></select>
      </div>
      <div class="team-summary-content"></div>
    `;

    // Close button handler
    modal
      .querySelector('.team-summary-close')
      .addEventListener('click', hideModal);

    modal
      .querySelector('.team-summary-select')
      .addEventListener('change', e => {
        showSport(modal.dataset.team, e.target.value);
      });

    // Click outside to close
    modal.addEventListener('click', e => {
      if (e.target === modal) {
        hideModal();
      }
    });

    document.body.appendChild(modal);
  }

  /**
   * Shows the modal with loading state.
   */
  function showModal() {
    ensureModal();

    // Reuse the command palette overlay if available, or create one
    let overlay = document.querySelector('.command-palette-overlay');
    if (overlay === null) {
      overlay = document.createElement('div');
      overlay.className = 'command-palette-overlay';
      document.body.appendChild(overlay);
    }

    overlay.classList.add('active');
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
  }

  /**
   * Hides the modal.
   */
  function hideModal() {
    if (modal === null) {
      return;
    }

    const overlay = document.querySelector('.command-palette-overlay');
    if (overlay) {
      overlay.classList.remove('active');
    }

    modal.classList.remove('active');
    document.body.style.overflow = '';
  }

  /**
   * Renders loading state in the modal.
   */
  function renderLoading() {
    const content = modal.querySelector('.team-summary-content');
    content.innerHTML = `
      <div class="team-summary-loading">
        <div class="team-summary-loading-spinner"></div>
        <span>Loading team data...</span>
      </div>
    `;
  }

  /** Says that the data did not load. */
  function renderFailure() {
    modal.querySelector('.team-summary-content').innerHTML =
      '<div class="team-summary-not-found"><p>The team data did not load</p></div>';
  }

  /**
   * Renders the team data in the modal.
   */
  function renderTeamData(teamData) {
    const title = modal.querySelector('.team-summary-title');
    const content = modal.querySelector('.team-summary-content');

    // Update title
    // Use square brackets for conference since some team names contain parentheses
    // Include conference ranking if available, with explicit label for clarity
    let titleText = teamData.name;
    if (teamData.conference) {
      if (teamData.conferenceRank) {
        titleText += ` [${teamData.conference} - Conf Rank #${teamData.conferenceRank}]`;
      } else {
        titleText += ` [${teamData.conference}]`;
      }
    }
    title.textContent = titleText;

    // Check if we have any data
    if (teamData.sections.length === 0) {
      content.innerHTML = `
        <div class="team-summary-not-found">
          <div class="team-summary-not-found-icon">📊</div>
          <p>${teamData.name} has no numbers in this sport yet</p>
        </div>
      `;
      return;
    }

    // Render sections
    let html = '';
    for (const section of teamData.sections) {
      const gridClass = section.compact
        ? 'team-summary-grid compact'
        : 'team-summary-grid';
      html += `
        <div class="team-summary-section">
          <h3 class="team-summary-section-title">${section.title}</h3>
          <div class="${gridClass}">
            ${section.stats
              .map(stat => {
                const statClass = stat.tier
                  ? `team-summary-stat bid-highlight bid-${stat.tier}`
                  : 'team-summary-stat';
                return `
              <div class="${statClass}">
                <div class="team-summary-stat-label">${stat.label}</div>
                <div class="team-summary-stat-value">${stat.value}</div>
              </div>
            `;
              })
              .join('')}
          </div>
        </div>
      `;
    }

    content.innerHTML = html;
  }

  // ==========================================================================
  // Public API
  // ==========================================================================

  /**
   * Shows the summary of a school. It opens in the sport of the page. If the school does
   * not have that sport, it opens in women's basketball, or in the school's first sport.
   */
  async function showSummary(teamName) {
    showModal();
    modal.querySelector('.team-summary-title').textContent = teamName;
    modal.querySelector('.team-summary-sport').hidden = true;
    modal.dataset.team = teamName;
    renderLoading();
    if (!(await loadLists())) {
      renderFailure();
      return;
    }

    const codes = schools.find(({ name }) => name === teamName)?.sports || {};
    const sports = allSports.filter(({ code }) => code in codes);
    const select = modal.querySelector('.team-summary-select');
    select.replaceChildren(
      ...sports.map(({ name, code }) => new Option(name, code))
    );
    modal.querySelector('.team-summary-sport').hidden = false;
    // The page of a sport's last season has a code such as mten-last.
    const here = window.__PAGE_CONFIG__?.sportCode?.replace('-last', '');
    select.value = [here, HOME_SPORT, sports[0]?.code].find(
      code => code && code in codes
    );
    await showSport(teamName, select.value);
  }

  /** Shows the tables of one sport of a school. */
  async function showSport(teamName, code) {
    request += 1;
    const mine = request;
    renderLoading();
    const sport = allSports.find(s => s.code === code);
    const tables = await loadTables(sport);
    if (mine !== request) {
      return;
    }
    if (tables.every(([, rows]) => rows.length === 0)) {
      renderFailure();
      return;
    }
    renderTeamData(getTeamData(teamName, sport, tables));
  }

  // ==========================================================================
  // Initialization
  // ==========================================================================

  /**
   * Initialize the module - preload the lists in the background.
   */
  function init() {
    // Preload the lists after a short delay to not block page load
    setTimeout(loadLists, 1000);

    // Escape key to close modal and return to command palette
    // Use capture phase (true) to intercept before command palette's handler
    document.addEventListener(
      'keydown',
      e => {
        if (e.key === 'Escape' && modal && modal.classList.contains('active')) {
          e.preventDefault();
          e.stopImmediatePropagation(); // Stop all other handlers from running
          hideModal();
          // Reopen command palette after closing team summary
          if (window.commandPalette) {
            window.commandPalette.open();
          }
        }
      },
      true
    ); // Capture phase - runs before bubble phase handlers

    console.log('Team Summary: initialized');
  }

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Expose API
  window.teamSummary = {
    loadLists,
    searchTeams,
    showSummary,
    hideModal,
  };
})();
