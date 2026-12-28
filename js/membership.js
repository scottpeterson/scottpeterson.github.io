// membership.js - The Division III Membership Changes page
//
// The page has the schools that join, leave, or change conferences, the path of each new
// member, and the automatic bids that conferences can lose. The d3-bball-npi repository
// writes data/membership.json.
//
// The first part has the rules. They do not read the page, so tests/static.test.js can
// call them.
(function () {
  // ----------------------------------------------------------------------- Rules

  // Alphabetical order that ignores case. The sort of a browser is stable, so equal names
  // keep the order of the file.
  const byName = (a, b) => {
    const [first, second] = [a.toLowerCase(), b.toLowerCase()];
    return first < second ? -1 : first > second ? 1 : 0;
  };

  // The season some years after another one: 2026-27 and 1 give 2027-28.
  function seasonAfter(season, years = 1) {
    const start = Number(season.slice(0, 4)) + years;
    return `${start}-${String(start + 1).slice(2)}`;
  }

  const GROUPS = [
    ['Joining Division III', ({ kind }) => kind === 'join'],
    ['Leaving Division III', ({ kind }) => kind === 'leave'],
    [
      'Changing conferences',
      ({ kind, sports }) => kind === 'conference' && sports.length === 0,
    ],
    [
      'Changing conferences in some sports',
      ({ kind, sports }) => kind === 'conference' && sports.length > 0,
    ],
    ['Conferences', ({ kind }) => kind === 'rename' || kind === 'end'],
  ];

  // A conference row that goes from a conference to the same one is an exception to a move.
  const isException = ({ kind, from, to }) =>
    kind === 'conference' && from === to;

  // The note of an exception goes to the row of the school's whole move in that season.
  function moveRow(move, exceptions, sportNames) {
    const { season, school, kind, from, to, sports, note, source } = move;
    const own =
      kind === 'conference' && sports.length === 0
        ? exceptions.filter(e => e.season === season && e.school === school)
        : [];
    const sources = [source];
    for (const exception of own) {
      if (!sources.some(({ url }) => url === exception.source.url)) {
        sources.push(exception.source);
      }
    }
    return {
      school,
      from: kind === 'end' ? `Ends after ${seasonAfter(season, -1)}` : from,
      to: kind === 'end' ? '' : to,
      note: [
        sports.map(code => sportNames[code]).join(', '),
        note,
        ...own.map(e => e.note),
      ]
        .filter(Boolean)
        .join('. '),
      sources,
    };
  }

  // The seasons with their groups, the newest season first
  function moveGroups({ moves, sports }) {
    const exceptions = moves.filter(isException);
    const real = moves.filter(move => !isException(move));
    const seasons = [...new Set(real.map(({ season }) => season))];
    return seasons
      .sort()
      .reverse()
      .map(season => ({
        season,
        groups: GROUPS.map(([name, isIn]) => {
          const rows = real
            .filter(move => move.season === season && isIn(move))
            .sort((a, b) => byName(a.school, b.school))
            .map(move => moveRow(move, exceptions, sports));
          return {
            name,
            schools: new Set(rows.map(({ school }) => school)).size,
            rows,
          };
        }).filter(({ rows }) => rows.length > 0),
      }));
  }

  // The status of a conference in a sport next season, with the class of its color
  function status({ nextTeams, bid, grace }) {
    if (nextTeams === 0) {
      return { text: 'Ends', color: 'is-lost' };
    }
    if (!bid) {
      return { text: 'No bid now', color: 'is-none' };
    }
    if (nextTeams < 6) {
      return { text: grace === 2 ? 'Bid ends' : 'Below 6', color: 'is-lost' };
    }
    return nextTeams === 6 ? { text: 'At 6', color: 'is-near' } : null;
  }

  // The conferences of the watch table. Without a sport, a row has a cell for each sport.
  function watchTable({ season, sports, moves, watch }, sport = '') {
    const next = seasonAfter(season);
    const names = new Map(
      moves
        .filter(({ kind, season: s }) => kind === 'rename' && s === next)
        .map(({ from, to }) => [from, `${from} (${to} in ${next})`])
    );
    const codes = sport ? [sport] : Object.keys(sports);
    const rows = [...new Set(watch.map(({ conference }) => conference))]
      .map(conference => {
        const cells = codes.map(
          code =>
            watch.find(
              row => row.sport === code && row.conference === conference
            ) ?? null
        );
        return {
          conference,
          name: names.get(conference) ?? conference,
          cells,
          statuses: cells.filter(cell => cell && status(cell)).length,
        };
      })
      .filter(({ statuses }) => statuses > 0)
      .sort(
        (a, b) =>
          (sport
            ? a.cells[0].nextTeams - b.cells[0].nextTeams
            : b.statuses - a.statuses) || byName(a.conference, b.conference)
      );
    return { codes, rows };
  }

  const PAST_BIDS = {
    bid: 'Automatic bid',
    grace1: 'Automatic bid, grace year 1',
    grace2: 'Automatic bid, grace year 2',
    none: 'No automatic bid',
    unlisted: 'No NCAA list found',
  };

  function bidThisSeason({ bid, grace, official }) {
    const text = PAST_BIDS[bid ? (grace ? `grace${grace}` : 'bid') : 'none'];
    return official ? text : `${text}. The NCAA list is not published`;
  }

  function bidNextSeason({ teams, nextTeams, bid, grace }) {
    if (nextTeams === 0) {
      return 'No teams';
    }
    if (bid) {
      if (nextTeams >= 6) {
        return 'Six teams or more. The bid stays';
      }
      if (grace === 2) {
        return 'Below six after two grace years. The bid ends';
      }
      if (grace === 1) {
        return 'Below six. The bid stays for grace year 2';
      }
      return teams >= 6
        ? 'Below six. The bid stays for grace year 1'
        : 'Below six. The bid stays only if a grace year is left';
    }
    if (nextTeams < 6) {
      return 'Below six. No automatic bid';
    }
    return teams < 6
      ? 'Six teams or more, after a season below six. No automatic bid'
      : 'A bid is possible if the same six teams stay';
  }

  // The six seasons of the bid history of a watch row, the oldest first
  function bidSeasons({ season, history, bidLists }, row) {
    const isOfRow = entry =>
      entry.sport === row.sport && entry.conference === row.conference;
    const past = history.find(isOfRow)?.seasons;
    return [-4, -3, -2, -1, 0, 1].map(years => {
      const name = seasonAfter(season, years);
      const url =
        bidLists.find(l => l.sport === row.sport && l.season === name)?.url ??
        '';
      if (years === 0) {
        return { season: name, teams: row.teams, bid: bidThisSeason(row), url };
      }
      if (years === 1) {
        const { nextTeams } = row;
        return { season: name, teams: nextTeams, bid: bidNextSeason(row), url };
      }
      const value = past ? past[name] : url ? 'none' : 'unlisted';
      return {
        season: name,
        teams: null,
        bid: PAST_BIDS[value] ?? PAST_BIDS.unlisted,
        url,
      };
    });
  }

  if (typeof module === 'object') {
    module.exports = { moveGroups, status, watchTable, bidSeasons };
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

  const ARROW =
    '<svg class="membership-arrow" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.75" /></svg><span class="membership-hidden-text">to</span>';
  const STAGES = {
    1: 'Year 1',
    2: 'Year 2',
    3: 'Year 3',
    member: 'Member',
  };

  function link({ name, url }) {
    const text = toHtml(name);
    return url.startsWith('https://')
      ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${text}</a>`
      : text;
  }

  function drawMoves(file) {
    const row = ({ school, from, to, note, sources }) => `
      <li class="membership-move">
        <div>
          <span class="school">${escapeHtml(school)}</span>
          <span class="move">${[from, to]
            .filter(Boolean)
            .map(name => `<span>${toHtml(name)}</span>`)
            .join(ARROW)}</span>
        </div>
        <div>
          <span class="note">${toHtml(note)}</span>
          <span class="source">${sources.map(link).join(', ')}</span>
        </div>
      </li>`;
    byId('membership-moves').innerHTML = moveGroups(file)
      .map(
        ({ season, groups }) =>
          `<h3>${escapeHtml(season)}</h3>${groups
            .map(
              ({ name, schools, rows }) =>
                `<h4>${name} <span>${schools}</span></h4><ul class="membership-moves">${rows.map(row).join('')}</ul>`
            )
            .join('')}`
      )
      .join('');
  }

  function drawPath({ path }) {
    const seasons = Object.keys(path[0]?.stages ?? {});
    byId('membership-path').innerHTML = `
      <thead><tr><th scope="col">School</th>${seasons
        .map(season => `<th scope="col">${escapeHtml(season)}</th>`)
        .join('')}<th scope="col">Source</th></tr></thead>
      <tbody>${path
        .map(
          ({ school, stages, source }) =>
            `<tr><th scope="row">${escapeHtml(school)}</th>${seasons
              .map(
                season =>
                  `<td class="stage-${escapeHtml(stages[season] || 'none')}">${STAGES[stages[season]] ?? 'Not started'}</td>`
              )
              .join('')}<td>${link(source)}</td></tr>`
        )
        .join('')}</tbody>`;
  }

  // The file, and the row of `watch` whose history is open
  let data = null;
  let open = null;

  function historyRow(row, name, columns) {
    const dots = teams =>
      `<span class="membership-dots" aria-hidden="true">${[1, 2, 3, 4, 5, 6]
        .map(n => `<i${n <= teams ? ' class="is-filled"' : ''}></i>`)
        .join('')}</span>`;
    const lines = bidSeasons(data, row)
      .map(
        ({ season, teams, bid, url }) =>
          `<tr><td>${season}</td><td class="teams">${teams === null ? '' : `${teams}${dots(teams)}`}</td><td class="bid">${bid}</td><td>${url ? link({ name: 'NCAA list', url }) : ''}</td></tr>`
      )
      .join('');
    const teams = row.unannounced.length
      ? `<p>Conference not announced: ${escapeHtml(row.unannounced.join(', '))}</p>`
      : '';
    const note = row.note
      ? `<p>${toHtml(row.note)}${row.source ? `. ${link(row.source)}` : ''}</p>`
      : '';
    return `<tr class="membership-history"><td colspan="${columns}"><div>
      <h3>${toHtml(`${name} ${data.sports[row.sport]}`)}</h3>
      <div class="membership-history-scroll"><table class="membership-table">
        <thead><tr><th scope="col">Season</th><th scope="col">Teams</th><th scope="col">Bid</th><th scope="col">Source</th></tr></thead>
        <tbody>${lines}</tbody>
      </table></div>${teams}${note}</div></td></tr>`;
  }

  function drawWatch() {
    const sport = byId('membership-sport').value;
    const { codes, rows } = watchTable(data, sport);
    byId('membership-watch-box').classList.toggle('is-one-sport', sport !== '');
    const next = seasonAfter(data.season);
    const columns = sport
      ? [data.season, next]
      : codes.map(code => data.sports[code]);
    const cell = (row, name) => {
      if (!row) {
        return '<td>-</td>';
      }
      const state = status(row);
      const teams = row.nextTeams === 1 ? ' team' : ' teams';
      const hidden = words =>
        `<span class="membership-hidden-text">${escapeHtml(words)}</span>`;
      return `<td class="${state?.color ?? ''}"><button type="button" data-row="${data.watch.indexOf(row)}" aria-expanded="${row === open}">${hidden(`${name}, ${data.sports[row.sport]}: `)}<b>${row.nextTeams}</b>${hidden(state ? `${teams}, ` : teams)}${state ? `<span>${state.text}</span>` : ''}</button></td>`;
    };
    byId('membership-watch').innerHTML = `
      <thead><tr><th scope="col">Conference</th>${columns
        .map(name => `<th scope="col">${escapeHtml(name)}</th>`)
        .join('')}</tr></thead>
      <tbody>${rows
        .map(({ name, cells }) => {
          const now = sport ? `<td>${cells[0].teams}</td>` : '';
          const history =
            open && cells.includes(open)
              ? historyRow(open, name, columns.length + 1)
              : '';
          return `<tr><th scope="row">${toHtml(name)}</th>${now}${cells.map(row => cell(row, name)).join('')}</tr>${history}`;
        })
        .join('')}</tbody>`;
  }

  // Draw the table again and keep the focus on the button of the row.
  function openHistory(row, button) {
    open = row;
    drawWatch();
    byId('membership-watch')
      .querySelector(`button[data-row="${button}"]`)
      ?.focus({ preventScroll: true });
  }

  // The open row is as wide as the visible part of the table.
  function measureBox() {
    const box = byId('membership-watch-box');
    box.style.setProperty('--box', `${box.clientWidth}px`);
  }

  function start() {
    drawMoves(data);
    drawPath(data);
    byId('membership-bids-heading').innerHTML = toHtml(
      `Automatic bid watch, ${seasonAfter(data.season)}`
    );
    const select = byId('membership-sport');
    for (const [code, name] of Object.entries(data.sports)) {
      select.add(new Option(name, code));
    }
    drawWatch();
    byId('membership-message').hidden = true;
    byId('membership-content').hidden = false;
    measureBox();
    window.addEventListener('resize', measureBox);
    select.addEventListener('change', () => {
      open = null;
      drawWatch();
      measureBox();
    });
    byId('membership-watch').addEventListener('click', event => {
      const index = event.target.closest('button')?.dataset.row;
      if (index !== undefined) {
        const row = data.watch[index];
        openHistory(row === open ? null : row, index);
      }
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && open) {
        openHistory(null, data.watch.indexOf(open));
      }
    });
    const section = ['#moves', '#path', '#bids'].find(
      address => address === window.location.hash
    );
    if (section) {
      document.querySelector(section).scrollIntoView();
    }
  }

  async function load() {
    try {
      const address = `/${window.__PAGE_CONFIG__.reportSource}`;
      const response = await fetch(address);
      if (!response.ok) {
        throw new Error(`${response.status} ${address}`);
      }
      data = await response.json();
      if (!data.moves) {
        throw new Error(`${address} has no moves`);
      }
      start();
    } catch (error) {
      console.warn('The membership data did not load:', error);
      byId('membership-content').hidden = true;
      byId('membership-message').hidden = false;
      byId('membership-loading').hidden = true;
      byId('membership-error').textContent =
        'The membership data did not load. Reload the page.';
    }
  }

  load();
})();
