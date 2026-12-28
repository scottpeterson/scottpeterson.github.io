// sport-dropdown.js - The sport dropdown
//
// The build writes the dropdown with the sport of the page as its only choice. This file
// adds the other sports, so nothing on the page moves.
//
// Each sport has its own page: /season_simulations.html is women's basketball, and
// /mbb/season_simulations.html is men's basketball. The address alone sets the
// sport, so a link always opens the sport that it names. The browser remembers the
// last sport of each page. The links to that page, for example in the menu, then
// go to that sport.
//
// data/sports.json has the seasons and sports in the order of the dropdown. A sport can
// also show last season. `lastSeason` then has that season's code, such as mten-last.

(function () {
  // The pages that have a page for each sport. The part of the address without
  // the folder is the name.
  //   field      a sport is in the dropdown if this field is true in data/sports.json
  const PAGES = {
    'season_simulations.html': {},
    'npi.html': { field: 'npi' },
    'strength_of_schedule.html': { field: 'strengthOfSchedule' },
    'current_season_rankings.html': { field: 'currentSeasonRankings' },
    'conference_rankings.html': { field: 'conferenceRankings' },
    'composite_rankings.html': { field: 'compositeRankings' },
    'transfers.html': { field: 'transfers' },
    'bracket_builder.html': { field: 'bracketTeams' },
    'team_ratings.html': { field: 'teamRatings' },
    'hometown_production.html': { field: 'hometownProduction' },
  };
  const HOME_SPORT = 'wbb';

  // The server also gives a page at its address without .html.
  const pageName = `${window.location.pathname
    .split('/')
    .pop()
    .replace(/\.html$/, '')}.html`;
  const hasSports = pageName in PAGES;
  const sport = window.__PAGE_CONFIG__?.sportCode || HOME_SPORT;
  // The seasons in data/sports.json. It is null until the list loads.
  let list = null;

  const storageKey = name => `d3statlab-sport-${name.replace('.html', '')}`;
  const address = (name, code) =>
    code === HOME_SPORT ? `/${name}` : `/${code}/${name}`;
  // The seasons and sports that have the page
  const seasonsOf = name =>
    list
      .map(({ season, sports }) => ({
        season,
        // Last season has `sport`, and it has no simulations.
        sports: sports.filter(s =>
          PAGES[name].field ? s[PAGES[name].field] : !s.sport
        ),
      }))
      .filter(({ sports }) => sports.length > 0);
  const codesOf = name =>
    seasonsOf(name).flatMap(({ sports }) => sports.map(({ code }) => code));
  const isSport = (name, code) =>
    code === HOME_SPORT ||
    (list ? codesOf(name).includes(code) : /^[a-z]+(-last)?$/.test(code));

  function saveSport() {
    try {
      window.localStorage.setItem(storageKey(pageName), sport);
    } catch (error) {
      console.warn('The browser did not save the sport:', error);
    }
  }

  function savedSport(name) {
    try {
      return window.localStorage.getItem(storageKey(name));
    } catch {
      return null; // The browser blocks storage: each link stays on its first sport.
    }
  }

  // Point each link at the sport that the visitor saw last on that page.
  function setLinks() {
    for (const name of Object.keys(PAGES)) {
      const code = savedSport(name);
      if (!code || !isSport(name, code)) {
        continue;
      }
      document
        .querySelectorAll(`a[href="${name}"], a[href$="/${name}"]`)
        .forEach(link => {
          if (link.pathname !== address(name, code)) {
            link.setAttribute('href', address(name, code));
          }
        });
    }
  }

  // The season of a sport's numbers on this page
  const yearOf = ({ years }) =>
    years?.[PAGES[pageName].field || 'seasonSimulations'];
  // A heading has the year of most of its sports, or the newer one of two. A sport with
  // another year has its own year after its name.
  function headingYear(sports) {
    const counts = new Map();
    for (const year of sports.map(yearOf).filter(Boolean)) {
      counts.set(year, (counts.get(year) || 0) + 1);
    }
    return [...counts.keys()]
      .sort()
      .reduce(
        (best, year) =>
          counts.get(year) >= (counts.get(best) || 0) ? year : best,
        undefined
      );
  }

  // A sport with two seasons in the list always has its year, and its status:
  // "Men's Tennis 2025-26 (final)" and "Men's Tennis 2026-27 (in progress)".
  function labelOf(sport, groupYear) {
    const year = yearOf(sport);
    const own = sport.status || year !== groupYear ? year : '';
    const status = sport.status && `(${sport.status})`;
    return [sport.name, own, status].filter(Boolean).join(' ');
  }

  function fillSelect(select, seasons) {
    const groups = seasons.map(({ season, sports }) => {
      const year = headingYear(sports);
      const group = document.createElement('optgroup');
      group.label = [season, year].filter(Boolean).join(' ');
      group.append(...sports.map(s => new Option(labelOf(s, year), s.code)));
      return group;
    });
    select.replaceChildren(...groups);
    select.value = sport;
    const open = () => {
      if (select.value !== sport) {
        window.location.href = address(pageName, select.value);
      }
    };
    // On Windows, each arrow key on a closed dropdown changes the choice. After such
    // a key, the page of the choice opens on Enter or when the dropdown loses focus.
    // Other keys open the menu. A choice in the menu opens its page at once.
    let usesKeys = false;
    const isMac = navigator.platform.startsWith('Mac');
    const opensMenu = ({ key, altKey }) =>
      [' ', 'Enter', 'F4'].includes(key) ||
      ((altKey || isMac) && key.startsWith('Arrow'));
    select.addEventListener('pointerdown', () => {
      usesKeys = false;
    });
    select.addEventListener('keydown', event => {
      usesKeys = !opensMenu(event);
      if (event.key === 'Enter' && select.value !== sport) {
        event.preventDefault();
        open();
      }
    });
    select.addEventListener('change', () => {
      if (!usesKeys) {
        open();
      }
    });
    select.addEventListener('blur', () => {
      // The dropdown is still the active element when the whole window loses focus.
      if (document.activeElement !== select) {
        open();
      }
    });
  }

  // Load the sport list one time. It is false if the list did not load.
  let loading = null;
  function loadList() {
    loading ??= (async () => {
      const loaded = await window.dataLoader.loadData('sports');
      // A list that did not load is not in the cache of the data loader.
      if (!window.dataLoader.cache.has('sports')) {
        loading = null;
        return false;
      }
      // lib/sports.js does the same for the build.
      list = loaded.map(({ season, sports }) => ({
        season,
        sports: sports.flatMap(s =>
          s.lastSeason
            ? [{ name: s.name, sport: s.code, ...s.lastSeason }, s]
            : [s]
        ),
      }));
      return true;
    })();
    return loading;
  }

  // The address that a menu item of the command palette opens. An item for a page
  // with sports opens the sport of this page. If this page has no sport, or its
  // sport does not have that page, the item opens the sport that the visitor saw
  // last there, as the menu links do.
  function addressOf(href) {
    const name = href.replace(/^\//, '');
    if (!(name in PAGES)) {
      return href;
    }
    if (hasSports && list && codesOf(name).includes(sport)) {
      return address(name, sport);
    }
    const code = savedSport(name);
    return address(name, code && isSport(name, code) ? code : HOME_SPORT);
  }

  // The sports for the action Switch Sport of the command palette, by season. A
  // sport opens the page that the visitor is on, or its NPI page if the sport does
  // not have that page. The result is null if the list did not load.
  async function switchList() {
    if (!(await loadList())) {
      return null;
    }
    const here = hasSports ? codesOf(pageName) : [];
    return list.map(({ season, sports }) => ({
      season,
      sports: sports
        .filter(s => !s.sport)
        .map(({ name, code }) => ({
          name,
          href: address(here.includes(code) ? pageName : 'npi.html', code),
        })),
    }));
  }
  window.sportPages = { addressOf, switchList };

  async function start() {
    // A page with sports sets its links after it saves its own sport. Before that,
    // its menu item can go to another sport, and it then loses the highlight.
    if (!hasSports) {
      setLinks();
      return;
    }
    // If the list did not load, the dropdown keeps the sport of the page as its
    // only choice.
    if (!(await loadList())) {
      return;
    }
    if (!isSport(pageName, sport)) {
      // The page of a sport that is no longer in the list
      window.location.replace(address(pageName, HOME_SPORT));
      return;
    }
    saveSport();
    setLinks();
    if (codesOf(pageName).includes(sport)) {
      fillSelect(document.getElementById('sportSelect'), seasonsOf(pageName));
    }
  }

  start();
  // The Back button can restore a page with the sport that the visitor chose there, and
  // with links from before that choice.
  window.addEventListener('pageshow', ({ persisted }) => {
    if (persisted) {
      const select = document.getElementById('sportSelect');
      if (select) {
        select.value = sport;
        saveSport();
      }
      setLinks();
    }
  });
})();
