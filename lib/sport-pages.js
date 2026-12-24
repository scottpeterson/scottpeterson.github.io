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
 *   page, title   The new name of the page, if it is not released yet. Women's
 *                 basketball then also has a hidden page with the new name.
 *   dataSource    The data file of the other sports, if it has another name.
 *   field         A sport has the page only if this field is true in data/sports.json.
 *   otherTable    The table of each sport whose data does not have the columns of women's
 *                 basketball. It has a description, columns, columnFormats, and a legend.
 *                 `omit` lists groups of sports with the columns that they do not have.
 *   legend        The legend, if the one of women's basketball is not true for the others.
 *   columnFormats The formats that women's basketball does not have.
 *   optional      The columns that a sport has only while a team has a value in them
 *                 that is not zero. After the season, no team has a next game.
 *   atLargeBids   True if the page needs the number of at-large bids.
 *
 * The description and the legend can have the tokens of sportTokens.
 */
const fs = require('node:fs');
const path = require('node:path');
const { sportFacts } = require('./sport-facts');

const HOME_SPORT = 'wbb';

function readJson(root, file) {
  return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
}

function readSports(root) {
  if (!fs.existsSync(path.join(root, 'data/sports.json'))) {
    return [];
  }
  return readJson(root, 'data/sports.json').flatMap(group => group.sports);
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
    if (!hasColumn(column, sport.code, rows)) {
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

// The parts of a text that depend on the sport:
//   {sport}         The name of the sport, such as women's ice hockey
//   {Unit}, {unit}  Goal and goal. The data has the unit: the column "Goals For" or
//                   "Opp Goals For" is in a file that counts goals.
//   {record}        The parts of a record. Ties are in it when a team has one.
//   {limit}         The sentence in `limits` of otherTable, if the sport has one
//   {atLarge}       The sentence about the color of the at-large bids
// The others are in lib/sport-facts.js.
function sportTokens(sport, rows, limits, atLargeBids) {
  const unit = Object.keys(rows[0])
    .map(field => field.match(/^(?:Opp )?(\w+)s For$/)?.[1])
    .find(Boolean);
  const hasTies = rows.some(row => row.Record?.split('-').length === 3);
  const lastBid = `AL-${String(atLargeBids).padStart(2, '0')}`;
  return {
    ...sportFacts(sport.code),
    '{sport}': sport.name.toLowerCase(),
    '{Unit}': unit,
    '{unit}': unit?.toLowerCase(),
    '{record}': hasTies ? 'wins, losses, and ties' : 'wins and losses',
    '{limit}': limits?.[sport.code] || '',
    '{atLarge}': atLargeBids
      ? ` The NCAA Tournament has ${atLargeBids} at-large bids, so the names of AL-01 through ${lastBid} are blue.`
      : '',
  };
}

// The sports of each group in `omit` do not have the columns of that group.
function otherTable(template, sport) {
  const omitted = (template.omit || [])
    .filter(({ sports }) => sports.includes(sport.code))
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
  const fillAll = entries =>
    Object.fromEntries(
      Object.entries(entries || {})
        .map(([name, text]) => [fill(name), fill(text)])
        .filter(([name]) => !empty.includes(name))
    );
  return {
    description: fill(table.description),
    columns: table.columns.map(fill).filter(name => !empty.includes(name)),
    columnMappings: fillAll(table.columnMappings),
    ...(table.columnFormats && { columnFormats: fillAll(table.columnFormats) }),
    legend: fillAll(table.legend),
  };
}

// The "top N" filter reads the simulations of the sport. A size that is not smaller than
// the number of teams would keep every team.
function sportFilter(topFilter, sport, rows, root) {
  const source = `${sport.code}/${topFilter.source}`;
  if (!fs.existsSync(path.join(root, 'data', `${source}.json`))) {
    return undefined;
  }
  return {
    ...topFilter,
    source,
    sizes: topFilter.sizes.filter(size => size < rows.length),
  };
}

function withoutSportPages({ sportPages: spec, ...page }) {
  return {
    ...page,
    ...(spec.title && {
      title: spec.title,
      heading: spec.title,
      sectionTitle: spec.title,
    }),
    // The preview switch hides these pages until the launch.
    noIndex: true,
  };
}

function sportPage(page, sport, dataSource, rows, root) {
  const spec = page.sportPages;
  const hasColumns = Object.values(page.columnMappings).every(
    field => field in rows[0]
  );
  const table =
    spec.otherTable && !hasColumns
      ? otherTable(spec.otherTable, sport)
      : addColumns(page, sport, rows);
  if (spec.columnFormats) {
    table.columnFormats = { ...table.columnFormats, ...spec.columnFormats };
  }
  if (spec.legend) {
    table.legend = spec.legend;
  }
  const atLargeBids = spec.atLargeBids && countAtLargeBids(sport, root);
  const tokens = sportTokens(sport, rows, spec.otherTable?.limits, atLargeBids);
  return {
    ...withoutSportPages(page),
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

// Returns { 'mbb/season_simulations': page config, ... }. `releasedPage` is the page
// that a visitor gets while the preview switch is off.
function sportPages(config, root) {
  const pages = {};
  for (const [key, page] of Object.entries(config)) {
    if (!page.sportPages) {
      continue;
    }
    const releasedPage = `${key}.html`;
    const { page: name = key, field } = page.sportPages;
    if (name !== key) {
      pages[name] = { ...withoutSportPages(page), releasedPage };
    }
    for (const sport of readSports(root)) {
      const dataSource = `${sport.code}/${page.sportPages.dataSource || page.dataSource}`;
      if (
        sport.code === HOME_SPORT ||
        (field && !sport[field]) ||
        !fs.existsSync(path.join(root, 'data', `${dataSource}.json`))
      ) {
        continue;
      }
      const rows = readJson(root, `data/${dataSource}.json`);
      if (rows.length === 0) {
        continue;
      }
      pages[`${sport.code}/${name}`] = {
        ...sportPage(page, sport, dataSource, rows, root),
        releasedPage,
      };
    }
  }
  return pages;
}

module.exports = { sportPages };
