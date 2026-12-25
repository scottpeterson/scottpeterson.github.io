// sport-select.js - The sport dropdown
//
// js/navigation.js loads this file on every page when the preview switch is on. The
// event `sitepreview` says that the switch can have changed, or that the Back button
// restored the page. The dropdown then draws again.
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
  //   replaces   the released page that gets this new name at the launch. While the
  //              switch is on, its links and its visitors go to the new page.
  //   oldTitle, title   the names of the two pages in the menu and on the home page.
  //              A page that keeps its name needs none of these three.
  const PAGES = {
    'season_simulations.html': {},
    'npi.html': { field: 'npi' },
    'strength_of_schedule.html': { field: 'strengthOfSchedule' },
    'current_season_rankings.html': { field: 'currentSeasonRankings' },
    'conference_rankings.html': { field: 'conferenceRankings' },
    'composite_rankings.html': { field: 'compositeRankings' },
    'transfers.html': { field: 'transfers' },
    'bracket_builder.html': { field: 'bracketTeams' },
    'team_ratings.html': {
      field: 'teamRatings',
      replaces: 'efficiency_margin.html',
      oldTitle: 'Efficiency Margin',
      title: 'Team Ratings',
    },
  };
  const HOME_SPORT = 'wbb';

  // The server also gives a page at its address without .html.
  const pageName = `${window.location.pathname
    .split('/')
    .pop()
    .replace(/\.html$/, '')}.html`;
  const hasSports = pageName in PAGES;
  const newName = Object.keys(PAGES).find(
    name => PAGES[name].replaces === pageName
  );
  const sport = window.__PAGE_CONFIG__?.sportCode || HOME_SPORT;
  const firstLinks = new Map();
  const firstTitles = new Map();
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

  // Point each link at the sport that the visitor saw last on that page.
  function setLinks() {
    for (const [name, { replaces }] of Object.entries(PAGES)) {
      let code = window.localStorage.getItem(storageKey(name));
      if (!code || !isSport(name, code)) {
        if (!replaces) {
          continue;
        }
        code = HOME_SPORT;
      }
      const selectors = [name, replaces]
        .filter(Boolean)
        .map(file => `a[href="${file}"], a[href$="/${file}"]`);
      document.querySelectorAll(selectors.join(', ')).forEach(link => {
        if (link.pathname === address(name, code)) {
          return;
        }
        if (!firstLinks.has(link)) {
          firstLinks.set(link, link.getAttribute('href'));
        }
        link.setAttribute('href', address(name, code));
        if (replaces) {
          setTitle(link, name);
        }
      });
    }
  }

  // A menu link has the name of its page. On the home page, the heading of the
  // link's card has it.
  function setTitle(link, name) {
    const { oldTitle, title } = PAGES[name];
    const element = link.closest('.explore-card')?.querySelector('h3') || link;
    if (element.textContent.trim() === oldTitle) {
      firstTitles.set(element, element.textContent);
      element.textContent = title;
    }
    if (name === pageName && link.closest('.nav-links')) {
      link.classList.add('active');
    }
  }

  // The description of a released page can name a page that gets a new name.
  function setDescription() {
    for (const { oldTitle, title } of Object.values(PAGES)) {
      const name =
        oldTitle && new RegExp(`${oldTitle} page`.replaceAll(' ', '\\s+'));
      document.querySelectorAll('main > header p').forEach(element => {
        if (name?.test(element.textContent)) {
          firstTitles.set(element, element.textContent);
          element.textContent = element.textContent.replace(
            name,
            `${title} page`
          );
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

  function buildSelect(seasons) {
    const select = document.createElement('select');
    select.id = 'sportSelect';
    select.className = 'filter-select sport-select';
    select.setAttribute('aria-label', 'Sport');
    for (const { season, sports } of seasons) {
      const year = headingYear(sports);
      const group = document.createElement('optgroup');
      group.label = [season, year].filter(Boolean).join(' ');
      group.append(...sports.map(s => new Option(labelOf(s, year), s.code)));
      select.append(group);
    }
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
    return select;
  }

  async function show() {
    if (newName) {
      window.location.replace(address(newName, HOME_SPORT));
      return;
    }
    setDescription();
    // A page with sports sets its links after it saves its own sport. Before that,
    // its menu item can go to another sport, and it then loses the highlight.
    if (!hasSports) {
      setLinks();
      return;
    }
    const loaded = await window.dataLoader.loadData('sports');
    // The switch can change while the list loads. A list that did not load is not in
    // the cache of the data loader.
    if (!window.sitePreview.isOn() || !window.dataLoader.cache.has('sports')) {
      return;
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
    if (!isSport(pageName, sport)) {
      // The page of a sport that is no longer in the list
      window.location.replace(address(pageName, HOME_SPORT));
      return;
    }
    saveSport();
    setLinks();
    if (!codesOf(pageName).includes(sport)) {
      return;
    }
    if (!document.getElementById('sportSelect')) {
      document
        .querySelector('main > header')
        .append(buildSelect(seasonsOf(pageName)));
    }
    // The Back button can restore the page with the sport that the visitor chose.
    document.getElementById('sportSelect').value = sport;
  }

  function hide() {
    const released = PAGES[pageName]?.replaces;
    if (released || sport !== HOME_SPORT) {
      window.location.replace(`/${released || pageName}`);
      return;
    }
    document.getElementById('sportSelect')?.remove();
    firstLinks.forEach((href, link) => link.setAttribute('href', href));
    firstLinks.clear();
    firstTitles.forEach((text, element) => (element.textContent = text));
    firstTitles.clear();
  }

  const draw = () => (window.sitePreview.isOn() ? show() : hide());
  window.addEventListener('sitepreview', draw);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', draw);
  } else {
    draw();
  }
})();
