/**
 * sports.js - The sports of data/sports.json, as the dropdown lists them.
 *
 * A sport can also show its last season. `lastSeason` then has the code of that season,
 * such as mten-last, with its status, tables, and years. Here it becomes an entry of its
 * own, before the sport. Its `sport` is the sport's code.
 */
const withLastSeasons = sports =>
  sports.flatMap(sport =>
    sport.lastSeason
      ? [{ name: sport.name, sport: sport.code, ...sport.lastSeason }, sport]
      : [sport]
  );

// The code of the sport, also for the entry of its last season
const baseCode = ({ code, sport }) => sport || code;

module.exports = { withLastSeasons, baseCode };
