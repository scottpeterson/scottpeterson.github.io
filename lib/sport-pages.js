/**
 * sport-pages.js - The pages of each sport other than women's basketball.
 *
 * A page in config/pages.json with a `sportPages` field also has one page for each
 * sport that has data for it: /mbb/season_simulations.html reads
 * data/mbb/seasonSimulations.json. The page without a folder is women's basketball.
 *
 * data/sports.json has the names of the sports. The d3-bball-npi repository writes it.
 *
 * `sportPages` has these fields:
 *   description  The page description. {sport} becomes the sport's name.
 *   columns      The columns that women's basketball does not have. `after` is the
 *                column on the left. `sports` is the list of sports with the column.
 *                Without it, a sport has the column if a team has a value above zero.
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

function sportPage(page, sport, dataSource, rows) {
  const { sportPages, ...rest } = page;
  const columns = [...page.columns];
  const columnMappings = { ...page.columnMappings };
  const legend = Object.entries(page.legend);
  for (const column of sportPages.columns) {
    if (!hasColumn(column, sport.code, rows)) {
      continue;
    }
    columns.splice(columns.indexOf(column.after) + 1, 0, column.name);
    columnMappings[column.name] = column.field;
    const left = legend.findIndex(([name]) => name === column.after);
    legend.splice(left + 1, 0, [column.name, column.legend]);
  }
  return {
    ...rest,
    sport: sport.name,
    sportCode: sport.code,
    description: sportPages.description.replace(
      '{sport}',
      sport.name.toLowerCase()
    ),
    dataSource,
    columns,
    columnMappings,
    legend: Object.fromEntries(legend),
    // The preview switch hides these pages until the launch.
    noIndex: true,
  };
}

// Returns { 'mbb/season_simulations': page config, ... }.
function sportPages(config, root) {
  const pages = {};
  for (const [key, page] of Object.entries(config)) {
    if (!page.sportPages) {
      continue;
    }
    for (const sport of readSports(root)) {
      const dataSource = `${sport.code}/${page.dataSource}`;
      if (
        sport.code === HOME_SPORT ||
        !fs.existsSync(path.join(root, 'data', `${dataSource}.json`))
      ) {
        continue;
      }
      const rows = readJson(root, `data/${dataSource}.json`);
      pages[`${sport.code}/${key}`] = sportPage(page, sport, dataSource, rows);
    }
  }
  return pages;
}

module.exports = { sportPages };
