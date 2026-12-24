/**
 * sport-facts.js - The facts about each sport that the text of its pages needs.
 *
 * sportFacts(code) returns the tokens of a sport, for example '{game}'. The texts in
 * config/pages.json have the tokens, and lib/sport-pages.js fills them.
 */

// The sports whose games are matches. The others have games.
const MATCH_SPORTS = ['mvb', 'wvb', 'mten', 'wten', 'msoc', 'wsoc'];

// The NCAA's Quality Win Bonus of each sport for 2026-27: the opponent's NPI where it
// starts, and its share of the NPI above that. The source is
// myapp/data/npi_dials.csv in the d3-bball-npi repository. The NCAA can change these
// numbers before each season.
const QUALITY_WIN = {
  mbb: [53, 2 / 3],
  mih: [53, 0.5],
  wih: [53, 0.5],
  bsb: [53.5, 0.7],
  sb: [54, 0.5],
  mlax: [52, 0.5],
  wlax: [57, 0.5],
  mvb: [54, 0.5],
  mten: [53, 0.5],
  wten: [54, 0.5],
  fh: [52.5, 0.5],
  fb: [54, 0.25],
  msoc: [54, 0.75],
  wsoc: [54, 0.5],
  wvb: [55.5, 0.6],
};

// The sports with a Massey ranking in their data. The others use their own ratings.
const MASSEY_SPORTS = ['mbb'];
// The sports whose NPI has a different weight for a home game and a road game
const HOME_ROAD_SPORTS = ['mih', 'wih', 'mvb', 'fh', 'fb'];
const HOCKEY = ['mih', 'wih'];
const SOCCER = ['msoc', 'wsoc'];
// The sports that can have a tie with no shootout
const TIE_SPORTS = ['bsb', 'sb', 'wlax', 'mten', 'wten'];
// The games of these sports in the data stop at selection day. It is `selection_day` in
// myapp/data/SPORT/2027/championship.json of the d3-bball-npi repository.
const SELECTION_DAY_SPORTS = [
  'fh',
  'fb',
  'msoc',
  'wsoc',
  'wvb',
  'mten',
  'wten',
];

// The spring sports whose final 2026 NPI stops at selection day too. Their other 2026
// tables, and their NPI of a later season, have every game.
const FINAL_2026_NPI_SPORTS = ['bsb', 'sb', 'mlax', 'wlax', 'mvb'];

function shareText(share) {
  return share === 2 / 3 ? 'two thirds' : `${Math.round(share * 100)}%`;
}

function weightText(code, games) {
  if (code === 'mbb') {
    return ' A road win or a home loss counts as 1.2 games, and a home win or a road loss counts as 0.8. In conference games, the weights are 1.1 and 0.9.';
  }
  return HOME_ROAD_SPORTS.includes(code)
    ? ` A road win or a home loss counts as 1.1 ${games}, and a home win or a road loss counts as 0.9.`
    : '';
}

// `isFinal2026` is true for the text of an NPI table of the 2026 season.
function sportFacts(code, isFinal2026 = false) {
  const game = MATCH_SPORTS.includes(code) ? 'match' : 'game';
  const games = game === 'match' ? 'matches' : 'games';
  const isHockey = HOCKEY.includes(code);
  const hasShootout = isHockey || SOCCER.includes(code);
  const hasTie = hasShootout || TIE_SPORTS.includes(code);
  const [start, share] = QUALITY_WIN[code] || [];
  const stopsAtSelectionDay =
    SELECTION_DAY_SPORTS.includes(code) ||
    (isFinal2026 && FINAL_2026_NPI_SPORTS.includes(code));
  return {
    hasMassey: MASSEY_SPORTS.includes(code),
    '{game}': game,
    '{games}': games,
    '{qwbStart}': start?.toFixed(2),
    '{qwbShare}': shareText(share),
    '{qwbExample}': ((60 - start) * share).toFixed(2),
    '{weights}': weightText(code, games),
    '{split}': [
      hasTie ? ' A tie is half a win and half a loss.' : '',
      hasShootout ? ' A shootout counts as a tie.' : '',
      isHockey
        ? ' An overtime win in the regular season is two thirds of a win and one third of a loss. An overtime loss is the opposite.'
        : '',
    ].join(''),
    '{bonusPart}': [
      hasTie ? ' A tie earns half of the bonus.' : '',
      isHockey
        ? ' In the regular season, an overtime win earns two thirds of the bonus, and an overtime loss earns one third.'
        : '',
    ].join(''),
    '{winRule}': [
      hasShootout
        ? ' An overtime win counts. A shootout is a tie, so it does not count.'
        : '',
      isHockey ? ' An overtime loss does not count either.' : '',
    ].join(''),
    '{tieValue}': hasTie
      ? ' A tie has the average value of a win and a loss.'
      : '',
    '{through}': stopsAtSelectionDay
      ? ` The table leaves out NCAA Tournament ${games}, so the values are through selection day at the latest.`
      : '',
  };
}

module.exports = { sportFacts };
