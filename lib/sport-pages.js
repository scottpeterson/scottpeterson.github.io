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
 *                 basketball (see otherTable).
 */
const fs = require('node:fs');
const path = require('node:path');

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
    legend: Object.fromEntries(legend),
  };
}

// A table with its own description, columns, columnFormats, and legend. These tokens in
// it depend on the sport:
//   {Unit}, {unit}  Goal and goal. The data has the unit: the column "Goals For" or
//                   "Opp Goals For" is in a file that counts goals.
//   {game}          "match" for the sports in `matches`, "game" for the others
//   {record}        The parts of a record. Ties are in it when a team has one.
//   {limit}         The sentence in `limits`, if the sport has one
// The sports in `omit.sports` do not have the columns in `omit.columns`.
function otherTable(template, sport, rows) {
  const { omit, matches = [], limits = {} } = template;
  const unit = Object.keys(rows[0])
    .map(field => field.match(/^(?:Opp )?(\w+)s For$/)?.[1])
    .find(Boolean);
  const hasTies = rows.some(row => row.Record?.split('-').length === 3);
  const tokens = {
    '{Unit}': unit,
    '{unit}': unit?.toLowerCase(),
    '{game}': matches.includes(sport.code) ? 'match' : 'game',
    '{record}': hasTies ? 'wins, losses, and ties' : 'wins and losses',
    '{limit}': limits[sport.code] || '',
  };
  const fill = text =>
    Object.entries(tokens).reduce(
      (filled, [token, value]) => filled.replaceAll(token, value),
      text
    );
  const isShown = name =>
    !omit?.sports.includes(sport.code) || !omit.columns.includes(name);
  const fillAll = entries =>
    Object.fromEntries(
      Object.entries(entries)
        .filter(([name]) => isShown(name))
        .map(([name, text]) => [fill(name), fill(text)])
    );
  const columns = template.columns.filter(isShown).map(fill);
  return {
    description: template.description,
    columns,
    columnMappings: Object.fromEntries(columns.map(name => [name, name])),
    columnFormats: fillAll(template.columnFormats),
    legend: fillAll(template.legend),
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
  const { otherTable: template } = page.sportPages;
  const hasColumns = Object.values(page.columnMappings).every(
    field => field in rows[0]
  );
  const own =
    template && !hasColumns
      ? otherTable(template, sport, rows)
      : addColumns(page, sport, rows);
  return {
    ...withoutSportPages(page),
    ...own,
    sport: sport.name,
    sportCode: sport.code,
    description: own.description.replace('{sport}', sport.name.toLowerCase()),
    dataSource,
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
