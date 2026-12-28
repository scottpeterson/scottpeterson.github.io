/**
 * season-year.js - The season that the numbers of a table page describe: its year, such
 * as 2026-27, and a note if the season has not started or is over.
 *
 * data/sports.json has the year of each table of a sport in `years`. The d3-bball-npi
 * repository writes it with the data. A table with no year there gets none. Its page
 * still builds, so that the other sports are published.
 */
const fs = require('node:fs');
const path = require('node:path');
const { withLastSeasons } = require('./sports');

const HOME_SPORT = 'wbb';
// The data file of each page that states the year, and its name in `years`
const TABLES = {
  seasonSimulations: 'seasonSimulations',
  npi: 'npi',
  efficiencyMargin: 'teamRatings',
  teamRatings: 'teamRatings',
  strengthOfSchedule: 'strengthOfSchedule',
  currentSeasonRankings: 'currentSeasonRankings',
  conferenceRankings: 'conferenceRankings',
  compositeRankings: 'compositeRankings',
  transfers: 'transfers',
};

function readJson(root, file) {
  const name = path.join(root, 'data', `${file}.json`);
  return fs.existsSync(name) ? JSON.parse(fs.readFileSync(name, 'utf8')) : [];
}

const RESULTS = [
  'npi',
  'currentSeasonRankings',
  'conferenceRankings',
  'compositeRankings',
];

const tableOf = ({ dataSource }) => TABLES[dataSource?.split('/').pop()];

// The entry of the page's sport in data/sports.json, or of its last season
function entryOf({ sportCode = HOME_SPORT }, root) {
  return (
    readJson(root, 'sports')
      .flatMap(({ sports }) => withLastSeasons(sports))
      .find(({ code }) => code === sportCode) || {}
  );
}
const yearsOf = (page, root) => entryOf(page, root).years || {};

// The NCAA selected its 2026 tennis teams with other criteria. The source is page 18 of
// its 2025-26 Division III tennis pre-championships manual.
const NO_NCAA_NPI = { mten: '2025-26', wten: '2025-26' };

const every = (rows, isTrue) => rows.length > 0 && rows.every(isTrue);

// Before the first game, the ratings of basketball are a projection from the rosters.
// Each other sport then has the ratings of last season.
function isPreseason(page, root) {
  const ratings = page.sportCode
    ? `${page.sportCode}/teamRatings`
    : 'efficiencyMargin';
  return every(
    readJson(root, ratings),
    row => 'AdjEM' in row && /^0(-0)+$/.test(row.Record)
  );
}

// No team has a game left, so each chance in the simulations is 0% or 100%.
function isOver(page, root) {
  const folder = page.sportCode ? `${page.sportCode}/` : '';
  return (
    every(
      readJson(root, `${folder}strengthOfSchedule`),
      row => row['Games Left'] === 0
    ) &&
    every(readJson(root, `${folder}seasonSimulations`), row =>
      ['0.0%', '100.0%'].includes(row['Tourn%'])
    )
  );
}

// The year after the name of the page: "2026-27", or "2027-28 Preseason"
function seasonYear(page, root) {
  const table = tableOf(page);
  const year = table && yearsOf(page, root)[table];
  return year && table === 'teamRatings' && isPreseason(page, root)
    ? `${year} Preseason`
    : year;
}

// A year as text sorts in the order of the seasons, for example 2026-27 and 2027-28.
function seasonNote(page, root) {
  const table = tableOf(page);
  const { sport, years = {}, lastSeason } = entryOf(page, root);
  if (table === 'npi' && sport && NO_NCAA_NPI[sport] === years.npi) {
    return `The NCAA did not use the NPI for tennis in ${years.npi}. These values are from the ${years.npi} matches and the NCAA\u0027s 2026-27 rules.`;
  }
  // The ratings can be in the sport's last season only.
  const rated = years.teamRatings || lastSeason?.years.teamRatings;
  const next = years.seasonSimulations;
  if (!table || !rated || !next) {
    return undefined;
  }
  const notStarted = `The ${next} season has no Division III results yet.`;
  const isProjection = rated === next && isPreseason(page, root);
  // The NPI and the rankings get the new year with the first result. Another table can be
  // older than that if its export failed.
  const hasStarted = RESULTS.some(t => years[t] >= next);
  // The NPI and the rankings have only results, so they stay on last season's until then.
  if (RESULTS.includes(table)) {
    const year = years[table];
    if (!year || year >= next) {
      return undefined;
    }
    return !hasStarted && (rated < next || isProjection)
      ? `${notStarted} This table has the final ${year} results.`
      : `This table has the ${year} results. The ${next} table is not available yet.`;
  }
  if (rated < next && hasStarted) {
    return table === 'teamRatings'
      ? `These are the final ${rated} ratings. The ${next} ratings are not available yet.`
      : undefined;
  }
  if (rated < next) {
    return {
      teamRatings: `${notStarted} These are the final ${rated} ratings.`,
      seasonSimulations: `${notStarted} The simulations start from the ${rated} ratings.`,
      strengthOfSchedule: `${notStarted} The opponents are from the ${next} schedule, and their ratings are from ${rated}. An opponent with no ${rated} rating counts as an average team.`,
    }[table];
  }
  if (isProjection) {
    return {
      teamRatings: `${notStarted} These ratings are a preseason projection.`,
      seasonSimulations: `${notStarted} The simulations start from a preseason projection.`,
      strengthOfSchedule: `${notStarted} The ratings of the opponents are a preseason projection.`,
    }[table];
  }
  if (table === 'seasonSimulations' && isOver(page, root)) {
    return `No ${next} games are left to simulate.`;
  }
  return undefined;
}

// The Bracket Builder page of a finished season has the teams that played in the NCAA
// Tournament, and its description says so. `isFinalField` and `fieldYear` come from
// lib/sport-pages.js.
function fieldNote(page, root) {
  const next = yearsOf(page, root).seasonSimulations;
  return page.isFinalField && next > page.fieldYear
    ? `The ${next} season has no Division III results yet.`
    : undefined;
}

// The page of a report has the season of its file. That is the finished season until the
// next one has enough results. The entry of a finished season has no simulations.
function reportNote(page, reportSeason, root) {
  const years = yearsOf(page, root);
  const next = years.seasonSimulations;
  return next > reportSeason && !RESULTS.some(t => years[t] >= next)
    ? `The ${next} season has no Division III results yet.`
    : undefined;
}

const CARRY = ' Last season\u0027s rating counts less after each new result.';

// Before the first result of a season, the ratings are the final ones of last season. An
// entry of a finished season has no simulations.
function seasonDescription(page, root) {
  const { sport, years = {} } = entryOf(page, root);
  const { teamRatings: rated, seasonSimulations: next } = years;
  return tableOf(page) === 'teamRatings' && (sport || rated < next)
    ? page.description.replace(CARRY, '')
    : page.description;
}

module.exports = {
  TABLES,
  seasonYear,
  seasonNote,
  seasonDescription,
  fieldNote,
  reportNote,
};
