/**
 * Team Summary Module
 *
 * Aggregates team data from all data sources and displays it in a modal.
 * Used by the command palette's "Search Team" action.
 *
 * Features:
 * - Searches team names across all data sources
 * - Aggregates data from NPI, Season Simulations, Rankings, and other pages
 * - Displays a modal with all relevant team statistics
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
        { key: 'TOP 50 W', label: 'Top 50 wins' },
        { key: 'OUT OF TOP 30 L', label: 'Losses outside top 30' },
        {
          key: 'Overall Wins Massey',
          label: 'Overall wins (Massey)',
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
    efficiencyMargin: {
      title: 'Efficiency margin',
      fields: [
        { key: 'AdjEM Rank', label: 'AdjEM rank', format: 'rank' },
        { key: 'AdjEM', label: 'AdjEM', decimals: 1, format: 'signed' },
        { key: 'AdjO', label: 'AdjO', decimals: 1 },
        { key: 'AdjD', label: 'AdjD', decimals: 1 },
        { key: 'Pre Rank', label: 'Preseason rank', format: 'rank' },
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
      fields: [
        { key: 'Surp Gone', label: 'Surprise gone' },
        { key: 'Exp Gone', label: 'Expected gone' },
        { key: 'Transfers In', label: 'Transfers in' },
        { key: '5th', label: '5th year' },
      ],
    },
    publishingTracker: {
      title: 'Publishing status',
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

  const allTeams = new Set();
  const dataCache = {};
  let isDataLoaded = false;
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

  /**
   * Loads all data sources and builds the team list.
   * Uses the existing dataLoader if available.
   */
  async function loadAllData() {
    if (isDataLoaded) {
      return;
    }

    console.log('Team Summary: Loading all data sources...');

    const sources = Object.keys(DATA_SOURCES);

    for (const source of sources) {
      try {
        let data;

        // Use dataLoader if available, otherwise fetch directly
        if (window.dataLoader) {
          data = await window.dataLoader.loadData(source);
        } else {
          const response = await fetch(`data/${source}.json`);
          if (response.ok) {
            data = await response.json();
          } else {
            data = [];
          }
        }

        dataCache[source] = data;

        // Add teams to the set
        if (Array.isArray(data)) {
          data.forEach(row => {
            if (row.Team) {
              allTeams.add(row.Team);
            }
          });
        }
      } catch (error) {
        console.warn(`Team Summary: Could not load ${source}:`, error.message);
        dataCache[source] = [];
      }
    }

    isDataLoaded = true;
    console.log(
      `Team Summary: Loaded ${allTeams.size} teams from ${sources.length} sources`
    );
  }

  /**
   * Searches for teams matching the query.
   * Returns an array of team names sorted by relevance.
   */
  function searchTeams(query) {
    if (isDataLoaded === false) {
      // Trigger async load but return empty for now
      loadAllData();
      return [];
    }

    const normalizedQuery = query.toLowerCase().trim();
    if (normalizedQuery === '') {
      return [];
    }

    const matches = [];

    allTeams.forEach(team => {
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

  /**
   * Gets the conference ranking for a given conference abbreviation.
   */
  function getConferenceRank(confAbbrev) {
    const confData = dataCache.conferenceRankings || [];
    const confRow = confData.find(row => row.Conf === confAbbrev);
    return confRow ? confRow.Rank : null;
  }

  /**
   * Gets all data for a specific team across all data sources.
   */
  function getTeamData(teamName) {
    const teamData = {
      name: teamName,
      conference: null,
      conferenceRank: null,
      sections: [],
    };

    for (const [source, config] of Object.entries(DATA_SOURCES)) {
      const data = dataCache[source] || [];
      const teamRow = data.find(row => row.Team === teamName);

      if (teamRow) {
        // Extract conference from first available source
        if (teamData.conference === null && teamRow.Conf) {
          teamData.conference = teamRow.Conf;
          teamData.conferenceRank = getConferenceRank(teamRow.Conf);
        }

        const stats = [];
        for (const field of config.fields) {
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
              label: field.label,
              value: formatValue(value, field),
            });
          }
        }

        if (stats.length > 0) {
          teamData.sections.push({
            title: config.title,
            compact: config.compact || false,
            stats,
          });
        }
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
   * Returns: 'green' for an automatic qualifier (AQ) or AL-01 through AL-21 (tournament bound)
   *          'orange' for AL-22 through AL-36 (bubble)
   *          'red' for all other values (outside looking in)
   */
  function getBidTier(value) {
    if (value === 'AQ') {
      return 'green';
    }

    const match = String(value).match(/^AL-(\d{2})$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num >= 1 && num <= 21) {
        return 'green';
      }
      if (num >= 22 && num <= 36) {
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
      <div class="team-summary-content"></div>
    `;

    // Close button handler
    modal
      .querySelector('.team-summary-close')
      .addEventListener('click', hideModal);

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
          <p>No data found for ${teamData.name}</p>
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
                // Check if this is a Bid Type cell - apply tier-based highlighting
                let statClass = 'team-summary-stat';
                if (stat.label === 'Bid type') {
                  const tier = getBidTier(stat.value);
                  statClass = `team-summary-stat bid-highlight bid-${tier}`;
                }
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
   * Shows the team summary modal for a specific team.
   */
  async function showSummary(teamName) {
    showModal();
    renderLoading();

    // Ensure data is loaded
    await loadAllData();

    // Get and render team data
    const teamData = getTeamData(teamName);
    renderTeamData(teamData);
  }

  // ==========================================================================
  // Initialization
  // ==========================================================================

  /**
   * Initialize the module - preload data in the background.
   */
  function init() {
    // Preload data after a short delay to not block page load
    setTimeout(() => {
      loadAllData();
    }, 1000);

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
    searchTeams,
    showSummary,
    hideModal,
  };
})();
