/**
 * sport-pages.js - The pages of each sport, from one page in config/pages.json.
 *
 * A page with a `sportPages` field also has one page for each other sport that has
 * data for it: /mbb/season_simulations.html reads data/mbb/seasonSimulations.json. The
 * page without a folder is women's basketball.
 *
 * data/sports.json has the names of the sports. The d3-bball-npi repository writes it.
 *
 * `sportPages` has these fields:
 *   description   The page description. {sport} becomes the sport's name.
 *   columns       The columns that women's basketball does not have. `after` is the
 *                 column on the left. `sports` is the list of sports with the column.
 *                 Without it, a sport has the column if a team has a value above zero.
 *   dataSource    The data file of the other sports, if it has another name.
 *   field         A sport has the page only if this field is true in data/sports.json.
 *   otherTable    The table of each sport whose data does not have the columns of women's
 *                 basketball. It has a description, columns, columnFormats, and a legend.
 *                 `omit` lists groups of sports with the columns that they do not have.
 *   legend        The legend, if the one of women's basketball is not true for the others.
 *   columnFormats The formats that women's basketball does not have.
 *   optional      The columns that a sport has only while a team has a value in them
 *                 that is not zero. After the season, no team has a next game, and
 *                 the table of last season has no Bid Type.
 *   atLargeBids   True if the page needs the number of at-large bids.
 *   columnNames   The columns are then the ones in the sport's data, in the same order.
 *                 This field has the names that differ from the data. The legend can
 *                 have entries for columns that a sport does not have.
 *   hidden        With columnNames, the fields of the data that are not columns.
 *   finalSites    Bracket Builder only. The site of each sport's semifinals and final, as in
 *                 `finalSite` of the page. The page shows it only with the field of the
 *                 same season.
 *   formats       Bracket Builder only. The format of each sport whose bracket is not one
 *                 of 64 teams in pods. js/bracket-builder.js has the formats. `slots` is
 *                 the size of the bracket (64 if absent, and 16 for `games`). `siteSize` is
 *                 the number of slots at one site (8 if absent). `contest` is the word for
 *                 one game, if it is not "game". A sport with no
 *                 `description` gets the one of its format in `descriptions`.
 *   descriptions  Bracket Builder only. The description of a projected field, for each
 *                 format. {size} becomes the number of teams.
 *   finalDescriptions  Bracket Builder only. The description of the real field of a
 *                 finished season (`final` in the data). {year} becomes its year.
 *
 * A page with a `reportSource` reads reportData/hometownProduction.json. Each other sport has
 * the file in its own folder: reportData/mbb/hometownProduction.json.
 *
 * The description and the legend can have the tokens of sportTokens.
 */
const fs = require('node:fs');
const path = require('node:path');
const { topOnScale } = require('../js/formats.js');
const { sportFacts } = require('./sport-facts');
const { baseCode, withLastSeasons } = require('./sports');

const HOME_SPORT = 'wbb';

function readJson(root, file) {
  return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
}

function readSports(root) {
  if (!fs.existsSync(path.join(root, 'data/sports.json'))) {
    return [];
  }
  return readJson(root, 'data/sports.json').flatMap(group =>
    withLastSeasons(group.sports)
  );
}

function hasColumn(column, code, rows) {
  return column.sports
    ? column.sports.includes(code)
    : rows.some(row => parseFloat(row[column.field]) > 0);
}

// The columns of women's basketball, with the ones that only this sport has.
function addColumns(page, sport, rows) {
  const columns = [...page.columns];
  const columnMappings = { ...page.columnMappings };
  const legend = Object.entries(page.legend);
  for (const column of page.sportPages.columns || []) {
    if (!hasColumn(column, baseCode(sport), rows)) {
      continue;
    }
    columns.splice(columns.indexOf(column.after) + 1, 0, column.name);
    columnMappings[column.name] = column.field;
    const left = legend.findIndex(([name]) => name === column.after);
    legend.splice(left + 1, 0, [column.name, column.legend]);
  }
  return {
    description: page.sportPages.description,
    columns,
    columnMappings,
    columnFormats: page.columnFormats,
    legend: Object.fromEntries(legend),
  };
}

// The number of at-large bids in the sport's NCAA Tournament. Each simulation has all of
// them, so it is the sum of the teams' chances. Without simulations, it is undefined.
function countAtLargeBids(sport, root) {
  const file = `data/${sport.code}/seasonSimulations.json`;
  if (!fs.existsSync(path.join(root, file))) {
    return undefined;
  }
  const chances = readJson(root, file).map(row => parseFloat(row['At-Large%']));
  return Math.round(chances.reduce((sum, chance) => sum + chance, 0) / 100);
}

function readRatings(sport, root) {
  const file = `data/${sport.code}/teamRatings.json`;
  return fs.existsSync(path.join(root, file)) ? readJson(root, file) : [];
}

function listNames(names) {
  return `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`;
}

// The parts of a text that depend on the sport:
//   {sport}         The name of the sport, such as women's ice hockey
//   {Unit}, {unit}  Goal and goal. The data has the unit: the column "Goals For" or
//                   "Opp Goals For" is in a file that counts goals.
//   {record}        The parts of a record. Ties are in it when a team has one.
//   {limit}         The sentence in `limits` of otherTable, if the sport has one
//   {automatic}, {atLarge}   The sentences about the colors of the bids. A table of a
//                   finished season can have no bids.
//   {rank}          The rank of an opponent: Massey rank or Goal Rating Rank
//   {topWin}, {topLoss}   The two top groups in the sport, for example 10 and 6
//   {ranks}         The ranks in the median of the composite rankings
// The others are in lib/sport-facts.js.
function sportTokens(sport, rows, limits, atLargeBids, ratings, isFinal2026) {
  const unit = Object.keys({ ...rows[0], ...ratings[0] })
    .map(field => field.match(/^(?:Opp )?(\w+)s For$/)?.[1])
    .find(Boolean);
  const { hasMassey, ...facts } = sportFacts(baseCode(sport), isFinal2026);
  const ranks = Object.keys(rows[0])
    .filter(field => / Rank$/.test(field) && field !== 'Preseason Rank')
    .map(field => field.replace(/ Rank$/, ''));
  const hasTies = rows.some(row => row.Record?.split('-').length === 3);
  const lastBid = `AL-${String(atLargeBids).padStart(2, '0')}`;
  return {
    ...facts,
    '{sport}': sport.name.toLowerCase(),
    '{Unit}': unit,
    '{unit}': unit?.toLowerCase(),
    '{record}': hasTies ? 'wins, losses, and ties' : 'wins and losses',
    '{rank}': hasMassey ? 'Massey rank' : `${unit} Rating Rank`,
    '{ratingName}': hasMassey ? 'Eff' : `${unit} Rating`,
    '{winsName}': hasMassey
      ? 'Overall Wins Massey'
      : `Overall Wins ${unit} Rating Rank`,
    '{topWin}': hasMassey ? 50 : topOnScale(50, ratings.length),
    '{topLoss}': hasMassey ? 30 : topOnScale(30, ratings.length),
    '{ranks}': listNames(ranks),
    '{limit}': limits?.[baseCode(sport)] || '',
    '{automatic}': rows.some(row => row['Bid Type'])
      ? 'The name of a team with a projected automatic bid is green.'
      : '',
    '{atLarge}': atLargeBids
      ? ` The NCAA Tournament has ${atLargeBids} at-large bids, so the names of AL-01 through ${lastBid} are blue.`
      : '',
  };
}

// The sports of each group in `omit` do not have the columns of that group.
function otherTable(template, sport) {
  const omitted = (template.omit || [])
    .filter(({ sports }) => sports.includes(baseCode(sport)))
    .flatMap(({ columns }) => columns);
  const isShown = name => !omitted.includes(name);
  const shownOf = entries =>
    Object.fromEntries(
      Object.entries(entries).filter(([name]) => isShown(name))
    );
  const columns = template.columns.filter(isShown);
  return {
    description: template.description,
    columns,
    columnMappings: Object.fromEntries(columns.map(name => [name, name])),
    columnFormats: shownOf(template.columnFormats),
    legend: shownOf(template.legend),
  };
}

// The columns of the sport's data
function dataTable(spec, rows) {
  const columns = Object.keys(rows[0]).filter(
    field => !spec.hidden?.includes(field)
  );
  const nameOf = field => spec.columnNames[field] || field;
  return {
    description: spec.description,
    columns: columns.map(nameOf),
    columnMappings: Object.fromEntries(
      columns.map(field => [nameOf(field), field])
    ),
  };
}

// Fill the tokens in each text and column name, and omit the optional columns that have
// no value.
function finishTable(table, tokens, optional, rows) {
  const fill = text =>
    Object.entries(tokens).reduce(
      (filled, [token, value]) => filled.replaceAll(token, value),
      text
    );
  const empty = optional.map(fill).filter(name => {
    const field = fill(table.columnMappings[name] || name);
    return rows.every(row => !row[field]);
  });
  const columns = table.columns.map(fill).filter(name => !empty.includes(name));
  const fillAll = entries =>
    Object.fromEntries(
      Object.entries(entries || {})
        .map(([name, text]) => [fill(name), fill(text)])
        .filter(([name, text]) => text && columns.includes(name))
    );
  return {
    description: fill(table.description),
    columns,
    columnMappings: fillAll(table.columnMappings),
    ...(table.columnFormats && { columnFormats: fillAll(table.columnFormats) }),
    legend: fillAll(table.legend),
  };
}

// The "top N" filter reads the simulations of the sport. A finished season has none, so it
// reads the final NPI. A size that is not smaller than the number of teams would keep
// every team.
function sportFilter(topFilter, sport, rows, root) {
  const final = sport.sport && {
    source: 'npi',
    field: 'NPI Value',
    label: 'Limit to the top teams by NPI',
    option: 'Top N by NPI',
  };
  const source = `${sport.code}/${(final || topFilter).source}`;
  if (!fs.existsSync(path.join(root, 'data', `${source}.json`))) {
    return undefined;
  }
  return {
    ...topFilter,
    ...final,
    source,
    sizes: topFilter.sizes.filter(size => size < rows.length),
  };
}

function sportPage(page, sport, dataSource, rows, root) {
  const { sportPages: spec, ...shared } = page;
  const hasColumns = Object.values(page.columnMappings).every(
    field => field in rows[0]
  );
  let table;
  if (spec.columnNames) {
    table = dataTable(spec, rows);
  } else if (spec.otherTable && !hasColumns) {
    table = otherTable(spec.otherTable, sport);
  } else {
    table = addColumns(page, sport, rows);
  }
  if (spec.columnFormats) {
    table.columnFormats = { ...table.columnFormats, ...spec.columnFormats };
  }
  if (spec.legend) {
    table.legend = spec.legend;
  }
  const atLargeBids =
    spec.atLargeBids && rows.some(row => row['Bid Type'])
      ? countAtLargeBids(sport, root)
      : undefined;
  const isFinal2026 = spec.field === 'npi' && sport.years?.npi === '2026';
  const tokens = sportTokens(
    sport,
    rows,
    spec.otherTable?.limits,
    atLargeBids,
    readRatings(sport, root),
    isFinal2026
  );
  return {
    ...shared,
    ...finishTable(table, tokens, spec.optional || [], rows),
    sport: sport.name,
    sportCode: sport.code,
    dataSource,
    ...(atLargeBids && { atLargeBids }),
    ...(page.topFilter && {
      topFilter: sportFilter(page.topFilter, sport, rows, root),
    }),
  };
}

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];

// The sentence about the byes. In a bracket of 16, each seed is a line. In a larger one,
// four teams have each seed line, and the last line with teams can also have byes.
function byeNote(format, size, slots = format === 'games' ? 16 : 64) {
  if (slots === 16) {
    const byes = 16 - size;
    if (byes === 1) {
      return 'The top seed has a bye.';
    }
    return byes ? `The top ${NUMBERS[byes]} seeds have byes.` : '';
  }
  const first = Math.ceil(size / 4) + 1;
  const last = slots / 4;
  const extra = size % 4;
  return [
    first < last && `Seed lines ${first} to ${last} are byes.`,
    first === last && `Seed line ${last} is a bye.`,
    extra &&
      `Seed line ${first - 1} has ${NUMBERS[extra]} team${extra === 1 ? '' : 's'} and ${NUMBERS[4 - extra]} bye${extra === 3 ? '' : 's'}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

// The words of the checks list that differ by format. js/bracket-builder.js has the same
// numbers: each site, or each group of two first-round games, can have one of the best
// seeds.
function bracketWords(page, field, year) {
  const format = page.bracketFormat || 'pods';
  const slots = page.bracketSlots || (format === 'games' ? 16 : 64);
  const size = field.teams.length;
  const contest = page.contest || 'game';
  return {
    contest,
    contests: contest.endsWith('ch') ? `${contest}es` : `${contest}s`,
    topSeeds: slots / (format === 'sites' ? page.siteSize || 8 : 4),
    nextGame: slots === 16 ? 'quarterfinal' : 'second-round game',
    fieldNote: field.final
      ? `Field: the teams of the ${year} NCAA Tournament, seeded 1-${size} by their NPI on the selection day.`
      : `Field: the favorite for each automatic bid and the best at-large teams in the season simulations, seeded 1-${size} by median NPI.`,
  };
}

// Bracket Builder has no table. Its data is one object with the projected field.
function fieldPage(page, sport, field) {
  const { sportPages: spec, ...shared } = page;
  const own = spec.formats[sport.code];
  const size = field.teams.length;
  // The year of a spring or fall season is one number, so the data has its name.
  const fieldYear = sport.years?.[spec.field];
  const isFinal = field.final === true;
  const format = own?.format || 'pods';
  const description = isFinal
    ? spec.finalDescriptions[format]
    : own?.description || (own && spec.descriptions[format]);
  return {
    ...shared,
    sport: sport.name,
    sportCode: sport.code,
    fieldSource: `${sport.code}/${page.fieldSource}`,
    finalSite: spec.finalSites[sport.code],
    fieldYear,
    isFinalField: isFinal,
    ...(description && {
      description: description
        .replace('{size}', size)
        .replace('{year}', fieldYear)
        .replace('{contest}', own?.contest || 'game'),
    }),
    ...(own && {
      bracketFormat: own.format,
      bracketSlots: own.slots,
      siteSize: own.siteSize,
      contest: own.contest,
      byes: byeNote(own.format, size, own.slots),
    }),
  };
}

// A page of a report. The finished season of a sport has the file of the sport.
function reportPage(page, sport) {
  const { sportPages: spec, ...shared } = page;
  return {
    ...shared,
    sport: sport.name,
    sportCode: sport.code,
    description: spec.description.replace('{sport}', sport.name.toLowerCase()),
    reportSource: page.reportSource.replace('/', `/${baseCode(sport)}/`),
  };
}

// Returns { 'mbb/season_simulations': page config, ... }.
function sportPages(config, root) {
  const pages = {};
  for (const [key, page] of Object.entries(config)) {
    if (!page.sportPages) {
      continue;
    }
    const { field } = page.sportPages;
    for (const sport of readSports(root)) {
      if (page.reportSource) {
        if (sport.code !== HOME_SPORT && sport[field]) {
          pages[`${sport.code}/${key}`] = reportPage(page, sport);
        }
        continue;
      }
      const dataSource = `${sport.code}/${page.sportPages.dataSource || page.dataSource || page.fieldSource}`;
      if (
        sport.code === HOME_SPORT ||
        (field && !sport[field]) ||
        !fs.existsSync(path.join(root, 'data', `${dataSource}.json`))
      ) {
        continue;
      }
      if (page.fieldSource) {
        pages[`${sport.code}/${key}`] = fieldPage(
          page,
          sport,
          readJson(root, `data/${dataSource}.json`)
        );
        continue;
      }
      const rows = readJson(root, `data/${dataSource}.json`);
      if (rows.length === 0) {
        continue;
      }
      pages[`${sport.code}/${key}`] = sportPage(
        page,
        sport,
        dataSource,
        rows,
        root
      );
    }
  }
  return pages;
}

// A page with a `reportSource` reads that file in the browser. Without the file, for example
// in a build before its first export, the site does not have the page.
function dropPagesWithNoSource(config, root) {
  for (const [key, { reportSource }] of Object.entries(config)) {
    if (reportSource && !fs.existsSync(path.join(root, reportSource))) {
      delete config[key];
    }
  }
}

module.exports = { byeNote, bracketWords, dropPagesWithNoSource, sportPages };
