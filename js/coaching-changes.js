// coaching-changes.js - The Division III Head Coaching Changes page
//
// The page has the head coaching changes of each school in each sport and season. The
// d3-bball-npi repository writes data/coachingChanges.json.
//
// The first part has the rules. They do not read the page, so tests/static.test.js can
// call them.
(function () {
  // ----------------------------------------------------------------------- Rules

  // Alphabetical order that ignores case. The sort of a browser is stable, so equal names
  // keep the order of the file.
  const byText = (first, second) => {
    const [a, b] = [first.toLowerCase(), second.toLowerCase()];
    return a < b ? -1 : a > b ? 1 : 0;
  };

  const joinNames = coaches => coaches.map(({ name }) => name).join(', ');

  // The seasons of a previous coach
  function years({ from, to, sinceAtLeast }) {
    const first = sinceAtLeast ? `${from} or earlier` : from;
    return from === to ? first : `${first} to ${to}`;
  }

  // The lines of the two cells of a change. The gray part of a line comes after its text.
  function cells(change) {
    const {
      previous,
      with: others = [],
      duringSeason,
      missingSeasons,
    } = change;
    const stay = joinNames(others);
    const newLines = [];
    const previousLines = previous.map(coach => ({
      text: coach.name,
      gray: years(coach),
    }));
    if (change.new.length > 0) {
      newLines.push({ text: joinNames(change.new), gray: '' });
    }
    if (stay && previous.length > 0) {
      newLines.push({ text: '', gray: `${stay} stays` });
    } else if (stay) {
      const leave = others.some(({ onLeave }) => onLeave)
        ? ', who is on leave'
        : '';
      previousLines.push({ text: '', gray: `Joins ${stay}${leave}` });
    }
    if (duringSeason) {
      previousLines.push({ text: '', gray: 'During the season' });
    }
    if (missingSeasons) {
      const seasons = missingSeasons === 1 ? 'season' : 'seasons';
      previousLines.push({
        text: '',
        gray: `${missingSeasons} ${seasons} between with no coach in our data`,
      });
    }
    return { new: newLines, previous: previousLines };
  }

  // The words of a text, with no accents, periods, or apostrophes
  const words = text =>
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f.'\u2019]/g, '')
      .match(/[\p{L}\p{N}]+/gu) ?? [];

  // Each word of a search is the start of a word in the school or in one coach.
  function matches(query, school, change) {
    const wanted = words(query);
    const coaches = [...change.new, ...change.previous, ...(change.with ?? [])];
    return [school, ...coaches.map(({ name }) => name)].some(text => {
      const own = words(text);
      return wanted.every(word => own.some(other => other.startsWith(word)));
    });
  }

  // A search has two letters or digits at least.
  const isSearch = query => words(query).join('').length >= 2;

  // The sports that have rows. A search covers each season.
  function sections(file, names, { season, sport, query }) {
    const search = isSearch(query);
    return Object.entries(file.sports)
      .filter(([code]) => !sport || code === sport)
      .map(([code, schools]) => {
        const rows = Object.entries(schools)
          .flatMap(([school, changes]) =>
            changes.map(change => ({ school, change }))
          )
          .filter(({ school, change }) =>
            search ? matches(query, school, change) : change.season === season
          )
          .sort(
            (a, b) =>
              byText(b.change.season, a.change.season) ||
              byText(a.school, b.school)
          );
        return { name: names[code], count: rows.length, rows };
      })
      .filter(({ count }) => count > 0)
      .sort((a, b) => byText(a.name, b.name));
  }

  if (typeof module === 'object') {
    module.exports = { cells, matches, sections };
    return;
  }

  // ------------------------------------------------------------------------ Page

  const byId = id => document.getElementById(id);
  const HTML = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\u0027': '&#39;',
  };
  const escapeHtml = value =>
    String(value).replace(/[&<>"']/g, letter => HTML[letter]);

  // A season never breaks across two lines.
  const toHtml = value =>
    escapeHtml(value).replace(
      /\d{4}-\d\d/g,
      season => `<span class="season">${season}</span>`
    );

  const ALL_SEASONS = 'All seasons';
  const seasonList = byId('coaching-season');
  const sportList = byId('coaching-sport');
  const searchField = byId('coaching-search');

  let file = null;
  let names = {};
  // The season from before a search
  let season = '';

  // The cell of a table. On a phone, each line of text has the label.
  function cell(label, lines) {
    const start = lines[0]?.text ? `<span class="label">${label}: </span>` : '';
    const text = lines.map(line =>
      [
        escapeHtml(line.text),
        line.gray && `<span class="gray">${toHtml(line.gray)}</span>`,
      ]
        .filter(Boolean)
        .join(' ')
    );
    return `<td>${start}${text.join('<br />')}</td>`;
  }

  function table({ name, count, rows }, search) {
    const row = ({ school, change }) => {
      const lines = cells(change);
      return `<tr><th scope="row">${escapeHtml(school)}</th>${
        search ? cell('Season', [{ text: change.season, gray: '' }]) : ''
      }${cell('New', lines.new)}${cell('Previous', lines.previous)}</tr>`;
    };
    return `<h2>${escapeHtml(name)}<span>${count}</span></h2>
      <table class="coaching-table${search ? ' has-seasons' : ''}">
        <thead><tr>
          <th scope="col" class="school-column">School</th>
          ${search ? '<th scope="col" class="season-column">Season</th>' : ''}
          <th scope="col" class="new-column">New coach</th>
          <th scope="col">Previous coach</th>
        </tr></thead>
        <tbody>${rows.map(row).join('')}</tbody>
      </table>`;
  }

  function noRows(search) {
    const start = 'No head coaching changes';
    const inSport = sportList.value ? ` in ${names[sportList.value]}` : '';
    return search
      ? `${start}${inSport} match "${searchField.value.trim()}".`
      : `${start}${inSport} in ${season}.`;
  }

  // During a search, the list of seasons is disabled and has one more option.
  function showSeason(search) {
    const all = seasonList.querySelector('option[value=""]');
    if (search && !all) {
      seasonList.prepend(new Option(ALL_SEASONS, ''));
    } else if (!search) {
      all?.remove();
    }
    seasonList.value = search ? '' : season;
    seasonList.disabled = search;
  }

  function draw() {
    const query = searchField.value;
    const search = isSearch(query);
    showSeason(search);
    const found = sections(file, names, {
      season,
      sport: sportList.value,
      query,
    });
    const count = found.reduce((sum, section) => sum + section.count, 0);
    byId('coaching-sections').innerHTML = found
      .map(section => table(section, search))
      .join('');
    const status = byId('coaching-status');
    status.classList.toggle('is-hidden-text', count > 0);
    status.innerHTML = toHtml(
      count ? `${count} ${count === 1 ? 'change' : 'changes'}` : noRows(search)
    );
  }

  function start() {
    names = Object.fromEntries(
      [...sportList.options].map(({ value, text }) => [value, text])
    );
    const seasons = new Set(
      Object.values(file.sports)
        .flatMap(schools => Object.values(schools).flat())
        .map(change => change.season)
    );
    const newest = [...seasons].sort().reverse();
    seasonList.replaceChildren(...newest.map(name => new Option(name, name)));
    season = seasons.has(file.season) ? file.season : newest[0];
    draw();
    byId('coaching-loading').hidden = true;
    byId('coaching-content').hidden = false;

    let timer = 0;
    const drawNow = () => {
      clearTimeout(timer);
      draw();
    };
    seasonList.addEventListener('change', () => {
      season = seasonList.value;
      drawNow();
    });
    sportList.addEventListener('change', drawNow);
    searchField.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(draw, 150);
    });
  }

  async function load() {
    try {
      const address = `/${window.__PAGE_CONFIG__.reportSource}`;
      const response = await fetch(address);
      if (!response.ok) {
        throw new Error(`${response.status} ${address}`);
      }
      file = await response.json();
      if (!file.sports) {
        throw new Error(`${address} has no sports`);
      }
      start();
    } catch (error) {
      console.warn('The head coaching changes did not load:', error);
      byId('coaching-content').hidden = true;
      byId('coaching-loading').hidden = true;
      byId('coaching-error').textContent =
        'The head coaching changes did not load. Reload the page.';
    }
  }

  load();
})();
