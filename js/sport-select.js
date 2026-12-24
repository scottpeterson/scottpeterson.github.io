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
// data/sports.json has the seasons and sports in the order of the dropdown.

(function () {
  // The pages that have a page for each sport. The part of the address without
  // the folder is the name.
  const PAGES = ['season_simulations.html'];
  const HOME_SPORT = 'wbb';

  // The server also gives a page at its address without .html.
  const pageName = `${window.location.pathname
    .split('/')
    .pop()
    .replace(/\.html$/, '')}.html`;
  const hasSports = PAGES.includes(pageName);
  const sport = window.__PAGE_CONFIG__?.sportCode || HOME_SPORT;
  const firstLinks = new Map();
  // The codes in data/sports.json. It is null until the list loads.
  let codes = null;

  const storageKey = name => `d3statlab-sport-${name.replace('.html', '')}`;
  const address = (name, code) =>
    code === HOME_SPORT ? `/${name}` : `/${code}/${name}`;
  const isSport = code =>
    code === HOME_SPORT ||
    (codes ? codes.includes(code) : /^[a-z]+$/.test(code));

  function saveSport() {
    try {
      window.localStorage.setItem(storageKey(pageName), sport);
    } catch (error) {
      console.warn('The browser did not save the sport:', error);
    }
  }

  // Point each link at the sport that the visitor saw last on that page.
  function setLinks() {
    for (const name of PAGES) {
      const code = window.localStorage.getItem(storageKey(name));
      if (!code || !isSport(code)) {
        continue;
      }
      document
        .querySelectorAll(`a[href="${name}"], a[href$="/${name}"]`)
        .forEach(link => {
          if (link.pathname === address(name, code)) {
            return;
          }
          if (!firstLinks.has(link)) {
            firstLinks.set(link, link.getAttribute('href'));
          }
          link.setAttribute('href', address(name, code));
        });
    }
  }

  function buildSelect(seasons) {
    const select = document.createElement('select');
    select.id = 'sportSelect';
    select.className = 'filter-select sport-select';
    select.setAttribute('aria-label', 'Sport');
    for (const { season, sports } of seasons) {
      const group = document.createElement('optgroup');
      group.label = season;
      group.append(...sports.map(({ code, name }) => new Option(name, code)));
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
    // A page with sports sets its links after it saves its own sport. Before that,
    // its menu item can go to another sport, and it then loses the highlight.
    if (!hasSports) {
      setLinks();
      return;
    }
    const seasons = await window.dataLoader.loadData('sports');
    // The switch can change while the list loads. A list that did not load is not in
    // the cache of the data loader.
    if (!window.sitePreview.isOn() || !window.dataLoader.cache.has('sports')) {
      return;
    }
    codes = seasons.flatMap(({ sports }) => sports.map(({ code }) => code));
    if (!isSport(sport)) {
      // The page of a sport that is no longer in the list
      leave();
      return;
    }
    saveSport();
    setLinks();
    if (!codes.includes(sport)) {
      return;
    }
    if (!document.getElementById('sportSelect')) {
      document.querySelector('main > header').append(buildSelect(seasons));
    }
    // The Back button can restore the page with the sport that the visitor chose.
    document.getElementById('sportSelect').value = sport;
  }

  function leave() {
    window.location.replace(address(pageName, HOME_SPORT));
  }

  function hide() {
    if (sport !== HOME_SPORT) {
      leave();
      return;
    }
    document.getElementById('sportSelect')?.remove();
    firstLinks.forEach((href, link) => link.setAttribute('href', href));
    firstLinks.clear();
  }

  const draw = () => (window.sitePreview.isOn() ? show() : hide());
  window.addEventListener('sitepreview', draw);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', draw);
  } else {
    draw();
  }
})();
