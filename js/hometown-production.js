// hometown-production.js - The Hometown Production page
//
// The page shows where the production of one team comes from: a map of its hometowns, its
// players, its production by distance, and a ranking of all teams. The d3-bball-npi
// repository writes the two files of reportData/. The state borders are in
// maps/us_states.json.
//
// The first part has the calculations. They do not read the page, so
// tests/static.test.js can call them.
(function () {
  const { fixed, signed } =
    typeof module === 'object' ? require('./formats.js') : window.D3Formats;

  // ---------------------------------------------------------------- Calculations

  const EARTH_MILES = 3958.8;
  const radians = degrees => (degrees * Math.PI) / 180;
  // Shares have one decimal. A sum of them does not.
  const oneDecimal = value => Math.round(value * 10) / 10;
  const sumShares = list =>
    oneDecimal(list.reduce((sum, { share }) => sum + share, 0));

  // The players of a team as objects. The file has a list of values for each player.
  function readPlayers(columns, players) {
    return players.map(values =>
      Object.fromEntries(columns.map((column, i) => [column, values[i]]))
    );
  }

  const placeKey = ({ latitude, longitude }) => `${latitude},${longitude}`;
  const hasPlace = ({ latitude, longitude }) =>
    latitude !== null && longitude !== null;

  // Group players. The name of a group is the hometown of the player with the largest share.
  function groupPlayers(players, keyOf) {
    const groups = new Map();
    for (const player of players) {
      const key = keyOf(player);
      groups.set(key, [...(groups.get(key) || []), player]);
    }
    return [...groups]
      .map(([key, members]) => {
        const top = members.reduce((a, b) => (b.share > a.share ? b : a));
        return {
          key,
          name: top.hometown,
          latitude: top.latitude,
          longitude: top.longitude,
          players: members.length,
          share: sumShares(members),
        };
      })
      .sort((a, b) => b.share - a.share);
  }

  // The towns with a location, largest share first
  const townsOf = players => groupPlayers(players.filter(hasPlace), placeKey);

  const isOnStatesMap = ({ latitude, longitude }) =>
    longitude >= -125 && longitude <= -66.5 && latitude >= 24.4;

  // The hometowns that have no circle on the map of the states, largest share first
  function townsOffMap(players) {
    const noPlace = players.filter(p => p.hometown !== null && !hasPlace(p));
    return [
      ...townsOf(players).filter(town => !isOnStatesMap(town)),
      ...groupPlayers(noPlace, p => p.hometown),
    ].sort((a, b) => b.share - a.share);
  }

  // The miles from the campus to each side of the near map, or null for no near map.
  // A player from outside the US counts as farther than each distance.
  function nearMiles(players) {
    const known = players.filter(p => p.outsideUS || p.miles !== null);
    const all = sumShares(known);
    const partWithin = limit =>
      all === 0
        ? 0
        : sumShares(known.filter(p => !p.outsideUS && p.miles <= limit)) / all;
    if (partWithin(400) < 0.5) {
      return null;
    }
    return [100, 200].find(limit => partWithin(limit) >= 0.75) || 400;
  }

  // The position of a place on the near map: distance and direction from the campus
  // (azimuthal equidistant). x and y are parts of the width, from the top left corner.
  function nearPosition(campus, place, half) {
    const a = radians(campus.latitude);
    const b = radians(place.latitude);
    const d = radians(place.longitude - campus.longitude);
    const h =
      Math.sin((b - a) / 2) ** 2 +
      Math.cos(a) * Math.cos(b) * Math.sin(d / 2) ** 2;
    const miles = 2 * EARTH_MILES * Math.asin(Math.sqrt(h));
    const angle = Math.atan2(
      Math.sin(d) * Math.cos(b),
      Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)
    );
    return {
      x: 0.5 + (miles * Math.sin(angle)) / (2 * half),
      y: 0.5 - (miles * Math.cos(angle)) / (2 * half),
    };
  }

  // Albers equal-area, with the parallels 29.5 and 45.5 and the origin at 37.5, -96
  const N = (Math.sin(radians(29.5)) + Math.sin(radians(45.5))) / 2;
  const C = Math.cos(radians(29.5)) ** 2 + 2 * N * Math.sin(radians(29.5));
  const rhoOf = latitude =>
    Math.sqrt(C - 2 * N * Math.sin(radians(latitude))) / N;
  function albers({ latitude, longitude }) {
    const rho = rhoOf(latitude);
    const theta = N * radians(longitude + 96);
    return {
      x: rho * Math.sin(theta),
      y: rhoOf(37.5) - rho * Math.cos(theta),
    };
  }

  const toPlace = ([longitude, latitude]) => ({ latitude, longitude });

  // The map of the 48 states. `position` gives x and y as parts of its width.
  function statesMap(rings) {
    let [left, right, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const point of rings.flat()) {
      const { x, y } = albers(toPlace(point));
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
    return {
      aspect: (top - bottom) / (right - left),
      position: place => {
        const { x, y } = albers(place);
        return {
          x: (x - left) / (right - left),
          y: (top - y) / (right - left),
        };
      },
    };
  }

  const circleRadius = (share, scale, width) =>
    Math.max(3, (Math.sqrt(share / 100) * scale * width) / 540);

  // A share on a map is a whole number.
  function mapPercent(share) {
    if (share === 0) {
      return '0%';
    }
    return share < 0.5 ? '<1%' : `${fixed(share, 0)}%`;
  }

  // The labels of the circles. Each one is beside, above, or below its circle, inside the
  // map, and does not cover another label or a box of `taken` ([left, top, right, bottom]).
  // A town with no free place has no label. The largest towns choose first.
  function placeLabels(circles, width, height, taken = []) {
    const boxes = [...taken];
    const labels = [];
    for (const { x, y, radius, name, share } of circles) {
      const text = `${name.split(',')[0]} ${mapPercent(share)}`;
      const length = text.length * 7.6;
      const inside = Math.min(width - length / 2 - 4, x);
      const places = [
        ['start', x + radius + 4, y + 4],
        ['end', x - radius - 4, y + 4],
        ['middle', x, y - radius - 5],
        ['middle', x, y + radius + 14],
        ['middle', inside, y + radius + 14],
        ['middle', inside, y - radius - 5],
      ];
      for (const [anchor, labelX, labelY] of places) {
        const left =
          labelX - { start: 0, middle: length / 2, end: length }[anchor];
        const box = [left, labelY - 11, left + length, labelY + 3];
        const isOutside =
          box[0] < 2 || box[1] < 2 || box[2] > width - 2 || box[3] > height - 2;
        const isCovered = boxes.some(
          other =>
            box[0] < other[2] &&
            box[2] > other[0] &&
            box[1] < other[3] &&
            box[3] > other[1]
        );
        if (!isOutside && !isCovered) {
          boxes.push(box);
          labels.push({ text, anchor, x: labelX, y: labelY, box });
          break;
        }
      }
    }
    return labels;
  }

  const milesText = miles => Math.round(miles).toLocaleString('en-US');

  // The line below the name of the team
  function summaryOf(team, rankedTeams) {
    if (team.rank === null) {
      return `The hometowns for ${fixed(100 - team.known, 1)}% of the production are missing, so the team has no rank.`;
    }
    const half = team.outsideUS
      ? 'More than half of the production comes from players from outside the US.'
      : `Half of the production comes from players who grew up within ${milesText(team.miles)} ${team.miles === 1 ? 'mile' : 'miles'} of campus.`;
    return `Rank ${team.rank} of ${rankedTeams} by distance. ${half} ${fixed(team.near, 1)}% comes from within 100 miles.`;
  }

  const BAND_NAMES = [
    'Under 25 miles',
    '25 to 50 miles',
    '50 to 100 miles',
    '100 to 250 miles',
    'Over 250 miles',
    'Outside the US',
  ];
  // The last band is there only if the team has a player from outside the US.
  const bandsOf = team =>
    team.bands
      .map((band, i) => ({ ...band, name: BAND_NAMES[i] }))
      .filter((band, i) => i < 5 || band.players > 0);
  const bandAxisEnd = bands =>
    Math.min(
      100,
      Math.max(
        50,
        ...bands.map(b => Math.ceil(Math.max(b.playerShare, b.share) / 10) * 10)
      )
    );

  // Sort rows by a value. A blank value is last in each direction, and so is each row
  // of `isLast`. Rows with the same value keep their order.
  function sortRows(rows, valueOf, direction, isLast = () => false) {
    const isBlank = value => value === null || value === undefined;
    return [...rows].sort((a, b) => {
      const [x, y] = [valueOf(a), valueOf(b)];
      const order = isLast(a) - isLast(b) || isBlank(x) - isBlank(y);
      if (order || isBlank(x)) {
        return order;
      }
      if (typeof x === 'string') {
        return direction * x.localeCompare(y, 'en', { sensitivity: 'base' });
      }
      return x === y ? 0 : direction * (x < y ? -1 : 1);
    });
  }

  // "Outside US" is larger than each number of miles.
  const milesOrFar = (miles, isFar) => (isFar ? Infinity : miles);
  const matchesSearch = (row, text) =>
    [row.team, row.conference].some(name =>
      name.toLowerCase().includes(text.trim().toLowerCase())
    );

  // The team to show first: the one in the address, then the saved one, then rank 1
  const firstTeam = (names, ranking, wanted) =>
    wanted.find(name => names.includes(name)) ||
    ranking.find(({ rank }) => rank === 1)?.team ||
    names[0];

  if (typeof module === 'object') {
    module.exports = {
      readPlayers,
      townsOf,
      townsOffMap,
      nearMiles,
      nearPosition,
      statesMap,
      circleRadius,
      placeLabels,
      summaryOf,
      bandsOf,
      bandAxisEnd,
      sortRows,
      milesOrFar,
      matchesSearch,
      firstTeam,
    };
    return;
  }

  // -------------------------------------------------------------------- The page

  const STORAGE_KEY = 'd3statlab-hometown-team';
  const byId = id => document.getElementById(`hometown-${id}`);
  const escapeHtml = value =>
    String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const whole = value => value.toLocaleString('en-US');
  const share = value => `${fixed(value, 1)}%`;

  let production = null;
  let rosters = null;
  let rings = null; // null if the borders did not load
  let states = null;
  let team = null; // the name of the team
  let players = [];
  let town = null; // the key of the selected town

  function savedTeam() {
    try {
      return window.localStorage.getItem(STORAGE_KEY);
    } catch {
      return null; // The browser blocks saved settings.
    }
  }

  function saveTeam() {
    try {
      window.localStorage.setItem(STORAGE_KEY, team);
    } catch (error) {
      console.warn('The browser did not save the team:', error);
    }
    const address = new URL(window.location.href);
    address.searchParams.set('team', team);
    window.history.replaceState(window.history.state, '', address);
  }

  // ------------------------------------------------------------------- Tables

  // A table that sorts by a click on a header. A column has:
  //   label   its header
  //   value   the value to sort by
  //   html    the text of a cell
  //   isText  true for a column of words: left edge, and A to Z first
  //   first   the first direction, if it is not the usual one (-1 is largest first)
  function sortableTable(table, columns, start, bodyOf) {
    const state = { ...start };
    const directionOf = ({ isText, first }) => first || (isText ? 1 : -1);
    table.innerHTML = `<thead><tr>${columns
      .map(
        ({ label, isText }) =>
          `<th${isText ? ' class="is-text"' : ''}><button type="button">${label}</button></th>`
      )
      .join('')}</tr></thead><tbody></tbody>`;
    const headers = [...table.tHead.rows[0].cells];
    const draw = () => {
      headers.forEach((header, i) => {
        const direction = state.direction === 1 ? 'ascending' : 'descending';
        header.setAttribute(
          'aria-sort',
          i === state.column ? direction : 'none'
        );
      });
      const rows = bodyOf(columns[state.column].value, state.direction);
      table.tBodies[0].innerHTML = rows
        .map(
          ({ row, isSelected }) =>
            `<tr${isSelected ? ' class="is-selected"' : ''}>${columns
              .map(
                ({ html, isText }) =>
                  `<td${isText ? ' class="is-text"' : ''}>${html(row)}</td>`
              )
              .join('')}</tr>`
        )
        .join('');
      return rows.length;
    };
    headers.forEach((header, i) => {
      header.firstChild.addEventListener('click', () => {
        state.direction =
          state.column === i ? -state.direction : directionOf(columns[i]);
        state.column = i;
        draw();
        table.parentElement.scrollTop = 0;
      });
    });
    return { draw, state };
  }

  const CLASSES = ['FR', 'SO', 'JR', 'SR', 'GR'];
  const numberColumn = (label, field, show = whole) => ({
    label,
    value: row => row[field],
    html: row => (row[field] === null ? '' : show(row[field])),
  });
  const PLAYER_COLUMNS = [
    {
      label: 'Player',
      isText: true,
      value: p => p.name,
      html: p => escapeHtml(p.name),
    },
    numberColumn('Share', 'share', share),
    {
      label: 'Hometown',
      isText: true,
      value: p => p.hometown,
      html: p => escapeHtml(p.hometown ?? 'Not listed'),
    },
    {
      label: 'Miles',
      first: 1,
      value: p => milesOrFar(p.miles, p.outsideUS),
      html: p => {
        if (p.outsideUS) {
          return 'Outside US';
        }
        return p.miles === null ? '' : milesText(p.miles);
      },
    },
    {
      label: 'Class',
      isText: true,
      value: p => (p.classYear === null ? null : CLASSES.indexOf(p.classYear)),
      html: p => escapeHtml(p.classYear ?? ''),
    },
  ];
  // Each sport has its own statistics, and the file of the players lists them.
  const statColumn = ({ column, label, decimals, signed: hasSign }) =>
    numberColumn(label, column, value => {
      if (hasSign) {
        return signed(value, decimals);
      }
      return decimals === 0 ? whole(value) : fixed(value, decimals);
    });

  const farOrMiles = miles =>
    miles === null ? 'Outside US' : milesText(miles);
  const RANKING_COLUMNS = [
    {
      label: 'Rank',
      isText: true,
      value: r => r.rank,
      html: r => r.rank ?? '',
    },
    {
      label: 'Team',
      isText: true,
      value: r => r.team,
      html: r =>
        `<a href="?team=${encodeURIComponent(r.team)}">${escapeHtml(r.team)}</a>`,
    },
    {
      label: 'Conf.',
      isText: true,
      value: r => r.conference,
      html: r => escapeHtml(r.conference),
    },
    {
      label: 'Half of production within (mi)',
      first: 1,
      value: r => milesOrFar(r.miles, r.miles === null),
      html: r => farOrMiles(r.miles),
    },
    numberColumn('Production within 100 mi', 'near', share),
    {
      label: 'Half of players within (mi)',
      first: 1,
      value: r => milesOrFar(r.playerMiles, r.playerMiles === null),
      html: r => farOrMiles(r.playerMiles),
    },
  ];

  let playerTable = null; // The file of the players has its columns.
  const createPlayerTable = stats =>
    sortableTable(
      byId('players'),
      [...PLAYER_COLUMNS, ...stats.map(statColumn)],
      { column: 1, direction: -1 },
      (valueOf, direction) => {
        const isInTown = p => hasPlace(p) && placeKey(p) === town;
        return sortRows(players, valueOf, direction)
          .map(row => ({ row, isSelected: isInTown(row) }))
          .sort((a, b) => b.isSelected - a.isSelected);
      }
    );

  const rankingTable = sortableTable(
    byId('ranking'),
    RANKING_COLUMNS,
    { column: 0, direction: 1 },
    (valueOf, direction) =>
      sortRows(
        production.teams.filter(row =>
          matchesSearch(row, byId('search').value)
        ),
        valueOf,
        direction,
        ({ rank }) => rank === null
      ).map(row => ({ row, isSelected: row.team === team }))
  );

  function drawRanking() {
    const count = rankingTable.draw();
    const box = byId('ranking-box');
    box.hidden = count === 0;
    byId('no-match').hidden = count > 0;
  }

  // --------------------------------------------------------------------- Maps

  const pixels = value => value.toFixed(1);

  // The states as one path. A ring that is outside the map is not in it.
  function statesPath(position, width, height) {
    return rings
      .map(ring =>
        ring.map(point => {
          const { x, y } = position(toPlace(point));
          return [x * width, y * width];
        })
      )
      .filter(
        ring =>
          ring.some(([x]) => x > 0) &&
          ring.some(([x]) => x < width) &&
          ring.some(([, y]) => y > 0) &&
          ring.some(([, y]) => y < height)
      )
      .map(ring => `M${ring.map(([x, y]) => `${pixels(x)} ${pixels(y)}`)}Z`)
      .join('');
  }

  const labelHtml = labels =>
    labels
      .map(
        ({ text, anchor, x, y }) =>
          `<text x="${pixels(x)}" y="${pixels(y)}" text-anchor="${anchor}">${escapeHtml(text)}</text>`
      )
      .join('');
  const campusHtml = (x, y) =>
    `<rect class="campus" x="${pixels(x - 5)}" y="${pixels(y - 5)}" width="10" height="10"/>`;
  const circlesOf = (towns, position, scale, width) =>
    towns.map(t => {
      const { x, y } = position(t);
      return {
        ...t,
        x: x * width,
        y: y * width,
        radius: circleRadius(t.share, scale, width),
      };
    });

  function drawNearMap(campus, towns, half) {
    const box = byId('near-map');
    const width = box.clientWidth;
    const center = width / 2;
    const position = place => nearPosition(campus, place, half);
    const circles = circlesOf(towns, position, 66, width);
    const rounds = [0.25, 0.5, 0.75].map(part => ({
      radius: part * center,
      miles: part * half,
    }));
    const taken = [
      [center - 8, center - 8, center + 8, center + 8],
      ...rounds.map(({ radius }) => [
        center - 24,
        center + radius - 16,
        center + 24,
        center + radius,
      ]),
    ];
    // All click areas are below all circles, so the area of a small town does
    // not cover the circle of its large neighbor.
    box.innerHTML = `<svg viewBox="0 0 ${width} ${width}" role="group" aria-label="Hometowns near the campus">
      <path class="land" d="${statesPath(position, width, width)}"/>
      ${rounds
        .map(
          ({ radius }) =>
            `<circle class="ring" cx="${center}" cy="${center}" r="${pixels(radius)}"/>`
        )
        .join('')}
      ${rounds
        .map(
          ({ radius, miles }) =>
            `<text class="ring-label" x="${center}" y="${pixels(center + radius - 4)}" text-anchor="middle">${miles} mi</text>`
        )
        .join('')}
      ${circles
        .map(
          ({ key, x, y, radius }) =>
            `<circle class="hit" data-town="${key}" cx="${pixels(x)}" cy="${pixels(y)}" r="${pixels(Math.max(14, radius))}"/>`
        )
        .join('')}
      ${circles
        .map(
          ({ key, name, share: part, x, y, radius }) =>
            `<g class="town" role="button" tabindex="0" data-town="${key}" aria-pressed="${key === town}" aria-label="${escapeHtml(name)}, ${share(part)} of production"><circle class="dot" cx="${pixels(x)}" cy="${pixels(y)}" r="${pixels(radius)}"/></g>`
        )
        .join('')}
      ${labelHtml(placeLabels(circles, width, width, taken))}
      ${campusHtml(center, center)}
    </svg>`;
  }

  function drawStatesMap(campus, towns, labeled) {
    const box = byId('states-map');
    const width = box.clientWidth;
    const height = width * states.aspect;
    const circles = circlesOf(towns, states.position, 42, width);
    const center = states.position(campus);
    box.innerHTML = `<svg viewBox="0 0 ${width} ${pixels(height)}" role="img" aria-label="Hometowns in the 48 states">
      <path class="land" d="${statesPath(states.position, width, height)}"/>
      ${circles
        .map(
          ({ x, y, radius }) =>
            `<circle class="dot" cx="${pixels(x)}" cy="${pixels(y)}" r="${pixels(radius)}"/>`
        )
        .join('')}
      ${labelHtml(
        placeLabels(
          circles.filter(({ key }) => labeled.has(key)),
          width,
          height
        )
      )}
      ${campusHtml(center.x * width, center.y * width)}
    </svg>`;
  }

  function drawMaps() {
    const campus = rosters.teams.find(t => t.team === team);
    const maps = byId('maps');
    const note = byId('map-note');
    maps.hidden = !rings || !campus;
    note.hidden = maps.hidden;
    if (maps.hidden) {
      return;
    }
    const towns = townsOf(players);
    const half = nearMiles(players);
    const isNear = place => {
      const { x, y } = nearPosition(campus, place, half);
      return x > 0 && x < 1 && y > 0 && y < 1;
    };
    const near = half === null ? [] : towns.filter(isNear);
    maps.classList.toggle('has-near-map', half !== null);
    byId('near-map').hidden = half === null;
    note.textContent = [
      'The area of a circle is the town\u0027s share of production.',
      half === null ? '' : 'Select a town to find its players.',
    ]
      .filter(Boolean)
      .join(' ');
    if (half !== null) {
      drawNearMap(campus, near, half);
    }
    const nearKeys = new Set(near.map(({ key }) => key));
    drawStatesMap(
      campus,
      towns.filter(isOnStatesMap),
      new Set(towns.map(({ key }) => key).filter(key => !nearKeys.has(key)))
    );
  }

  function selectTown(key) {
    town = key === town ? null : key;
    byId('near-map')
      .querySelectorAll('.town')
      .forEach(circle => {
        circle.setAttribute('aria-pressed', circle.dataset.town === town);
      });
    playerTable.draw();
  }

  function drawOffMap() {
    const rows = townsOffMap(players);
    byId('off-map').hidden = rows.length === 0;
    byId('off-map-body').innerHTML = rows
      .map(
        row =>
          `<tr><td class="is-text">${escapeHtml(row.name)}</td><td>${row.players}</td><td>${share(row.share)}</td></tr>`
      )
      .join('');
  }

  // -------------------------------------------------------------------- Bands

  function drawBands(bands) {
    const box = byId('bands');
    const isWide = box.clientWidth > 700;
    const width = Math.min(620, box.clientWidth - (isWide ? 172 : 0));
    // The left space is for the number of a dot at 0%, the right one for a dot at the end.
    const [left, right] = [52, 60];
    const end = bandAxisEnd(bands);
    const at = value => left + ((width - left - right) * value) / end;
    box.innerHTML = bands
      .map(({ name, playerShare, share: part }, i) => {
        const [open, filled] = [at(playerShare), at(part)];
        const isOpenLeft = open <= filled;
        const number = (x, isLeft, value) =>
          `<text x="${pixels(x + (isLeft ? -11 : 11))}" y="4" text-anchor="${isLeft ? 'end' : 'start'}">${share(value)}</text>`;
        let names = '';
        if (i === 0) {
          const leftEnd = Math.max(74, Math.min(open, filled));
          const rightStart = Math.min(
            width - 74,
            Math.max(leftEnd + 8, open, filled)
          );
          const title = (text, isLeft, css) =>
            `<text${css} x="${pixels(isLeft ? Math.min(leftEnd, rightStart - 8) : rightStart)}" y="-16" text-anchor="${isLeft ? 'end' : 'start'}">${text}</text>`;
          names =
            title('Roster spots', isOpenLeft, '') +
            title('Production', !isOpenLeft, ' class="production"');
        }
        const height = i === 0 ? 46 : 28;
        return `<div class="hometown-band"><h3>${name}</h3>
          <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${share(playerShare)} of roster spots, ${share(part)} of production">
            <g transform="translate(0 ${i === 0 ? 32 : 14})">
              <path class="axis" d="M${left} 0H${width - right}"/>
              <path class="gap" d="M${pixels(open)} 0H${pixels(filled)}"/>
              <circle class="open" cx="${pixels(open)}" r="6"/>
              <circle class="filled" cx="${pixels(filled)}" r="6"/>
              ${number(open, isOpenLeft, playerShare)}
              ${number(filled, !isOpenLeft, part)}
              ${names}
            </g>
          </svg></div>`;
      })
      .join('');
  }

  // --------------------------------------------------------------------- Team

  // Everything whose size follows the width of the window
  function drawCharts() {
    drawMaps();
    const row = production.teams.find(t => t.team === team);
    byId('band-section').hidden = !row;
    if (row) {
      drawBands(bandsOf(row));
    }
  }

  function showTeam(name) {
    team = name;
    town = null;
    const roster = rosters.teams.find(t => t.team === team);
    const row = production.teams.find(t => t.team === team);
    players = roster ? readPlayers(rosters.columns, roster.players) : [];
    byId('team-select').value = team;
    byId('team-name').textContent = team;
    byId('summary').textContent = row
      ? summaryOf(row, production.teams.filter(t => t.rank !== null).length)
      : '';
    // A map takes its width from the page, so its section is visible first.
    byId('map-section').hidden = !roster;
    drawOffMap();
    playerTable.draw();
    drawCharts();
    drawRanking();
  }

  // Only a choice of the visitor is saved. A sport without the saved team shows its first
  // team, and the next sport can have the saved one again.
  function chooseTeam(name) {
    showTeam(name);
    saveTeam();
  }

  function start() {
    const names = [
      ...new Set([...production.teams, ...rosters.teams].map(t => t.team)),
    ].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
    const select = byId('team-select');
    select.replaceChildren(...names.map(name => new Option(name, name)));
    select.disabled = false;
    byId('updated').textContent =
      `Updated ${window.formatUpdated(new Date(production.updated))}`;
    ['team-name', 'summary', 'ranking-section'].forEach(id => {
      byId(id).hidden = false;
    });
    showTeam(
      firstTeam(names, production.teams, [
        new URLSearchParams(window.location.search).get('team'),
        savedTeam(),
      ])
    );

    select.addEventListener('change', () => chooseTeam(select.value));
    byId('search').addEventListener('input', () => {
      drawRanking();
      byId('ranking-box').scrollTop = 0;
    });
    byId('ranking').addEventListener('click', event => {
      const link = event.target.closest('a');
      const isNewTab = event.metaKey || event.ctrlKey || event.shiftKey;
      if (!link || isNewTab) {
        return;
      }
      event.preventDefault();
      chooseTeam(link.textContent);
      byId('team-name').focus({ preventScroll: true });
      byId('team-name').scrollIntoView();
    });
    byId('near-map').addEventListener('click', event => {
      const circle = event.target.closest('[data-town]');
      if (circle) {
        selectTown(circle.dataset.town);
      }
    });
    document.addEventListener('keydown', event => {
      const circle = event.target.closest?.('.town');
      if (circle && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        selectTown(circle.dataset.town);
      } else if (event.key === 'Escape' && town !== null) {
        selectTown(town);
      }
    });
    let width = window.innerWidth;
    window.addEventListener('resize', () => {
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        drawCharts();
      }
    });
  }

  async function read(address) {
    const response = await fetch(address);
    if (!response.ok) {
      throw new Error(`${response.status} ${address}`);
    }
    return response.json();
  }

  async function load() {
    const borders = read('/maps/us_states.json').catch(error => {
      console.warn('The state borders did not load:', error);
      return null;
    });
    const source = window.__PAGE_CONFIG__.reportSource;
    try {
      [production, rosters] = await Promise.all([
        read(`/${source}`),
        read(`/${source.replace('Production', 'Players')}`),
      ]);
    } catch (error) {
      console.warn('The hometown data did not load:', error);
      byId('form').hidden = true;
      byId('message').textContent =
        'The hometown data did not load. Reload the page.';
      byId('message').hidden = false;
      return;
    }
    playerTable = createPlayerTable(rosters.stats ?? []);
    const map = await borders;
    if (map) {
      rings = map.rings;
      states = statesMap(rings);
    }
    start();
  }

  load();
})();
