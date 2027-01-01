// bracket-builder.js - Bracket Builder page logic
//
// Loads bracket_builder.json of the page's sport through the encoded data pipeline.
// Women's basketball has no folder. That JSON has
// the field of 64 with seed, seed line, conference, region, and nonconference
// opponents in the field. It also has the driving distance for every pair and
// prior NCAA tournament meetings. Users place teams into first-round slots by
// drag and drop, or by tapping a team and then a slot. Every change re-runs the
// committee checks for each first-round game, opening-weekend pod, and
// quadrant.
// The bracket saves to localStorage after every change and restores on load.
//
// The field changes on most days. A placed team that is no longer in the field
// leaves its slot empty, and the page remembers the slot. If the team returns and
// the slot is still empty, the page puts it back. A message names each team that
// left, returned, or is new, until the visitor dismisses it.

(function () {
  // The page can be an old copy without `sport`. It is then women's basketball.
  const {
    sportCode,
    sport = 'Women’s Basketball',
    finalSite,
    bracketFormat = 'pods',
    bracketSlots,
    siteSize = 8,
    fieldYear,
  } = window.__PAGE_CONFIG__ || {};
  const fileName = `d3-${sportCode || 'wbb'}-bracket`;
  const FLIGHT_MILES = 500;
  const TOP_HOST_SEED = 16;

  // The three formats (config/pages.json has the format of each sport):
  //   pods    Basketball: 4 quadrants of 4 pods. A pod has 4 teams and a host.
  //   sites   A site has 4 or 8 slots (`siteSize`) and a host. Tennis has 4 quadrants
  //           of 2 sites of 8.
  //   games   The better seed of each game is its host. Ice hockey has 4 quarterfinals.
  // The bracket has 64 slots, or 32 or 16 (`bracketSlots`). One of 16 has no quadrants.
  const isPods = bracketFormat === 'pods';
  const isGames = bracketFormat === 'games';
  const SLOTS = bracketSlots || (isGames ? 16 : 64);
  const isOneBracket = SLOTS === 16;

  // Quadrants in bracket order. The semifinals pair the two left quadrants
  // and the two right quadrants.
  const QUADRANTS = isOneBracket
    ? ['Bracket']
    : ['Top left', 'Bottom left', 'Top right', 'Bottom right'];
  // The number of teams on a full seed line
  const PER_LINE = QUADRANTS.length;
  // The round after the first one
  const NEXT_ROUND = isOneBracket ? 'quarterfinal' : 'second round';
  const NEXT_ROUND_OF = isOneBracket ? 'quarterfinal' : 'second-round';
  // Tint per quadrant. Matches `.bb-quadrant--N` in styles.css.
  const QUADRANT_COLORS = ['--brand', '--accent', '--success', '--warning'];

  // A pod has two first-round games, listed as the seed lines the committee
  // pattern expects. Pods A and B are on one side of the quadrant. Pods C and
  // D are on the other side.
  const BASKETBALL_PODS = [
    {
      name: 'A',
      games: [
        [1, 16],
        [8, 9],
      ],
      half: 0,
    },
    {
      name: 'B',
      games: [
        [4, 13],
        [5, 12],
      ],
      half: 0,
    },
    {
      name: 'C',
      games: [
        [3, 14],
        [6, 11],
      ],
      half: 1,
    },
    {
      name: 'D',
      games: [
        [2, 15],
        [7, 10],
      ],
      half: 1,
    },
  ];
  // A quadrant of a bracket of 32 has seed lines 1 to 8.
  const SMALL_PODS = [
    {
      games: [
        [1, 8],
        [4, 5],
      ],
      half: 0,
    },
    {
      games: [
        [3, 6],
        [2, 7],
      ],
      half: 1,
    },
  ];
  const BASE_PODS = SLOTS === 32 ? SMALL_PODS : BASKETBALL_PODS;
  // The pods of one site: each pod has 4 slots.
  const SITE_PODS = Array.from(
    { length: (BASE_PODS.length * 4) / siteSize },
    (_, i) => BASE_PODS.slice((i * siteSize) / 4, ((i + 1) * siteSize) / 4)
  );
  // `label` is the name of the group on the page.
  const PODS = {
    pods: BASKETBALL_PODS.map(pod => ({ ...pod, label: `Pod ${pod.name}` })),
    sites: SITE_PODS.map((pods, i) => ({
      label: `Site ${i + 1}`,
      games: pods.flatMap(pod => pod.games),
      half: pods[0].half,
    })),
    games: BASE_PODS.map((pod, i) => ({
      ...pod,
      label: `${isOneBracket ? 'Quarterfinal' : 'Second round'} ${i + 1}`,
    })),
  }[bracketFormat];
  // Each group can have one of the best seeds: 8 sites in tennis, 4 quarterfinals in
  // ice hockey.
  const TOP_SEEDS = QUADRANTS.length * PODS.length;

  const els = {
    list: document.getElementById('bb-field-list'),
    filter: document.getElementById('bb-filter'),
    chips: document.getElementById('bb-chips'),
    tabs: document.getElementById('bb-tabs'),
    quadrants: document.getElementById('bb-quadrants'),
    message: document.getElementById('bb-message'),
    change: document.getElementById('bb-change'),
    placed: document.getElementById('bb-count-placed'),
    flights: document.getElementById('bb-count-flights'),
    guaranteed: document.getElementById('bb-count-guaranteed'),
    errors: document.getElementById('bb-count-errors'),
    warnings: document.getElementById('bb-count-warnings'),
    share: document.getElementById('bb-share'),
    pdf: document.getElementById('bb-pdf'),
    reset: document.getElementById('bb-reset'),
  };

  let teams = []; // sorted by overall seed
  let byName = new Map();
  let distances = {};
  let rematches = {};
  // Whether two teams of one conference cannot meet in the first round
  let conferenceRule = true;

  // slotId "q-p-g-s" -> team name
  let slots = {};
  // podId "q-p" -> host team name
  let hosts = {};
  // team name -> { slot, host } of each placed team that is not in the field now, or
  // whose slot is now a bye
  let left = {};
  // The field that the visitor knows: the one at the last Dismiss, and each team
  // placed since then
  let seen = new Set();
  let selected = null; // { team, from: slotId | null }
  let activeQuadrant = 0;
  let season = '';
  let fieldDate = ''; // such as December 24, 2026
  // The field is the teams that played in the NCAA Tournament of a finished season.
  let isFinal = false;
  let show = 'all'; // field list chip: all, open, or placed
  let messageTimer = null;

  // ---------- helpers ----------

  // The line of the shared image that says which field it is
  function fieldText() {
    const year =
      fieldYear || `${Number(season) - 1}-${String(season).slice(-2)}`;
    return isFinal
      ? `${year} NCAA Tournament field`
      : `Projected ${year} field${fieldDate && ` of ${fieldDate}`}`;
  }

  const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const distance = (a, b) => {
    const d = distances[pairKey(a, b)];
    return d === undefined ? null : d;
  };
  const isFlight = (a, b) => {
    const d = distance(a, b);
    return d !== null && d >= FLIGHT_MILES;
  };
  const sameConference = (a, b) =>
    conferenceRule && byName.get(a).conference === byName.get(b).conference;
  const playedThisSeason = (a, b) =>
    byName.get(a).nonconference_opponents.includes(b);
  const priorMeetings = (a, b) => rematches[pairKey(a, b)] || [];

  const slotId = (q, p, g, s) => `${q}-${p}-${g}-${s}`;
  const podId = (q, p) => `${q}-${p}`;

  function slotOf(teamName) {
    return Object.keys(slots).find(id => slots[id] === teamName) || null;
  }

  function podTeams(q, p) {
    const out = [];
    for (let g = 0; g < PODS[p].games.length; g++) {
      for (let s = 0; s < 2; s++) {
        const t = slots[slotId(q, p, g, s)];
        if (t) {
          out.push(t);
        }
      }
    }
    return out;
  }

  function gameTeams(q, p, g) {
    return [slots[slotId(q, p, g, 0)], slots[slotId(q, p, g, 1)]];
  }

  function quadrantTeams(q) {
    return PODS.flatMap((_, p) => podTeams(q, p));
  }

  // The seed line of a slot in a bracket that follows the seeds. It is undefined for a
  // saved slot that is not in the bracket.
  function lineOf(id) {
    const [q, p, g, s] = id.split('-').map(Number);
    return id === slotId(q, p, g, s) && QUADRANTS[q]
      ? PODS[p]?.games[g]?.[s]
      : undefined;
  }
  const teamsOnLine = line => teams.filter(t => t.seed_line === line).length;
  // The team that the visitor drags now
  let dragged;

  // An empty slot is a bye if the other slots of its line have all the teams of that
  // line. In a field of 49, line 13 has one team, so three of its four slots are byes.
  function isBye(id, teamName) {
    const line = lineOf(id);
    const filled = Object.keys(slots).filter(
      other => slots[other] !== teamName && lineOf(other) === line
    );
    return slots[id] === undefined && filled.length >= teamsOnLine(line);
  }

  // The number of teams that a list of slots needs. Only a filled slot counts on a line
  // that has both teams and byes.
  const countNeeded = ids =>
    ids.filter(id => slots[id] || teamsOnLine(lineOf(id)) === PER_LINE).length;
  const podSlots = (q, p) =>
    PODS[p].games.flatMap((_, g) => [slotId(q, p, g, 0), slotId(q, p, g, 1)]);
  const podSize = (q, p) => countNeeded(podSlots(q, p));
  const quadrantSize = q => PODS.reduce((sum, _, p) => sum + podSize(q, p), 0);

  // The host of a slot's game: the host of its pod or site. In ice hockey, it is the
  // better seed of the game.
  function hostOf(q, p, g) {
    if (isGames === false) {
      return hosts[podId(q, p)];
    }
    const pair = gameTeams(q, p, g);
    return pair[0] && pair[1]
      ? pair.sort((a, b) => seedOf(a) - seedOf(b))[0]
      : undefined;
  }
  const seedOf = teamName => byName.get(teamName).overall_seed;
  const countOf = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

  // Airplane glyph (Material Icons "flight", Apache 2.0) on a 24x24 grid.
  const PLANE_PATH =
    'M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z';

  function planeIcon() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', PLANE_PATH);
    svg.appendChild(path);
    return svg;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  function teamMeta(t) {
    // The page checks the region only in basketball.
    return `Overall ${t.overall_seed} · ${t.conference}${isPods ? ` · R${t.region}` : ''}`;
  }

  function label(teamName) {
    const t = byName.get(teamName);
    return `${t.overall_seed} ${t.team}`;
  }

  function meetingText(m) {
    return `${m.year} ${m.round}, won by ${m.winner}`;
  }

  function showMessage(text) {
    els.message.textContent = text;
    els.message.classList.toggle('is-visible', Boolean(text));
    clearTimeout(messageTimer);
    if (text) {
      messageTimer = setTimeout(() => showMessage(''), 6000);
    }
  }

  // ---------- placement ----------

  // Returns a reason string when the move breaks a hard rule, else null.
  function conferenceConflict(teamName, targetId, displacedTo) {
    const [q, p, g, s] = targetId.split('-').map(Number);
    const opponent = slots[slotId(q, p, g, 1 - s)];
    if (
      opponent &&
      opponent !== teamName &&
      sameConference(teamName, opponent)
    ) {
      return `${teamName} and ${opponent} are both in the ${
        byName.get(teamName).conference
      }. Conference opponents can't meet in the first round.`;
    }
    // A swap sends the displaced team to the moving team's old slot.
    if (displacedTo) {
      const [dq, dp, dg, ds] = displacedTo.split('-').map(Number);
      const displaced = slots[targetId];
      const other = slots[slotId(dq, dp, dg, 1 - ds)];
      if (other && other !== teamName && sameConference(displaced, other)) {
        return `Swapping would put ${displaced} against ${other}, both in the ${
          byName.get(displaced).conference
        }.`;
      }
    }
    return null;
  }

  function clearHostIfGone(q, p) {
    const id = podId(q, p);
    if (hosts[id] && podTeams(q, p).includes(hosts[id]) === false) {
      delete hosts[id];
    }
  }

  function place(teamName, targetId) {
    const from = slotOf(teamName);
    if (from === targetId) {
      return;
    }
    if (isBye(targetId, teamName)) {
      showMessage('That slot is a bye.');
      return;
    }
    const displaced = slots[targetId];
    const reason = conferenceConflict(
      teamName,
      targetId,
      displaced && from ? from : null
    );
    if (reason) {
      showMessage(reason);
      return;
    }
    if (from) {
      delete slots[from];
    }
    if (displaced && from) {
      slots[from] = displaced;
    }
    slots[targetId] = teamName;
    delete left[teamName];
    seen.add(teamName);
    forgetFilledSlots();
    for (const id of [from, targetId]) {
      if (id) {
        const [q, p] = id.split('-').map(Number);
        clearHostIfGone(q, p);
      }
    }
    showMessage('');
    selected = null;
    render();
  }

  // The visitor gave the slot of a team that is in `left` to another team.
  function forgetFilledSlots() {
    for (const team of Object.keys(left)) {
      if (slots[left[team].slot]) {
        delete left[team];
        if (byName.has(team) === false) {
          seen.delete(team);
        }
      }
    }
  }

  function removeTeam(teamName) {
    const from = slotOf(teamName);
    if (from === null) {
      return;
    }
    delete slots[from];
    const [q, p] = from.split('-').map(Number);
    clearHostIfGone(q, p);
    selected = null;
    render();
  }

  function select(teamName) {
    selected =
      selected && selected.team === teamName
        ? null
        : { team: teamName, from: slotOf(teamName) };
    render();
  }

  // ---------- checks ----------

  function issue(level, text) {
    return { level, text };
  }

  function checkGame(q, p, g) {
    const issues = [];
    const expected = PODS[p].games[g];
    const [a, b] = gameTeams(q, p, g);
    [a, b].forEach((t, s) => {
      if (t === undefined) {
        return;
      }
      const line = byName.get(t).seed_line;
      if (line !== expected[s]) {
        const diff = line - expected[s];
        issues.push(
          issue(
            'warn',
            `${t} is a line ${line} team in a line ${expected[s]} slot (${
              diff > 0 ? '+' : ''
            }${diff}).`
          )
        );
      }
    });
    if (a && b) {
      if (playedThisSeason(a, b)) {
        issues.push(issue('warn', `${a} and ${b} already played this season.`));
      }
      if (isGames && isFlight(a, b)) {
        const host = hostOf(q, p, g);
        issues.push(
          issue(
            'error',
            `${a === host ? b : a} flies: ${distance(a, b)} miles to ${host}.`
          )
        );
      }
      if (isPods && byName.get(a).region === byName.get(b).region) {
        issues.push(
          issue('warn', `Both teams are in Region ${byName.get(a).region}.`)
        );
      }
      for (const m of priorMeetings(a, b)) {
        issues.push(
          issue('warn', `NCAA Tournament rematch: ${meetingText(m)}.`)
        );
      }
    }
    return issues;
  }

  // Returns { issues, flights, flightTeams } for one pod.
  function checkPod(q, p) {
    const issues = [];
    const members = podTeams(q, p);
    const host = hosts[podId(q, p)];
    const flightTeams = [];

    if (isGames) {
      PODS[p].games.forEach((_, g) => {
        const gameHost = hostOf(q, p, g);
        flightTeams.push(
          ...gameTeams(q, p, g).filter(t => gameHost && isFlight(gameHost, t))
        );
      });
      const top = members.filter(t => seedOf(t) <= TOP_SEEDS);
      top.forEach((a, i) => {
        for (const b of top.slice(i + 1)) {
          const oneGame = slotOf(a).slice(0, 5) === slotOf(b).slice(0, 5);
          issues.push(
            issue(
              'warn',
              `${a} and ${b} are both top-${TOP_SEEDS} seeds and would meet in the ${oneGame ? 'first round' : NEXT_ROUND}.`
            )
          );
        }
      });
    } else if (members.length === podSize(q, p) && host === undefined) {
      issues.push(
        issue('error', `Pick a host for this ${isPods ? 'pod' : 'site'}.`)
      );
    }

    if (host) {
      for (const t of members) {
        if (t === host) {
          continue;
        }
        const d = distance(host, t);
        if (d === null) {
          issues.push(issue('warn', `No distance data for ${t} to ${host}.`));
        } else if (d >= FLIGHT_MILES) {
          flightTeams.push(t);
          issues.push(issue('error', `${t} flies: ${d} miles to ${host}.`));
        }
      }
      if (isPods === false) {
        // The best seed hosts, unless that needs more flights.
        const flightsTo = t => members.filter(o => isFlight(t, o)).length;
        const better = members
          .filter(
            t => seedOf(t) < seedOf(host) && flightsTo(t) <= flightsTo(host)
          )
          .sort((a, b) => seedOf(a) - seedOf(b))[0];
        if (better) {
          issues.push(
            issue(
              'warn',
              `${better} is a better seed than ${host} and would host with ${countOf(flightsTo(better), 'flight')}.`
            )
          );
        }
      } else if (byName.get(host).overall_seed > TOP_HOST_SEED) {
        const drivers = members.filter(
          t =>
            t !== host &&
            byName.get(t).overall_seed <= TOP_HOST_SEED &&
            members.every(o => o === t || isFlight(t, o) === false)
        );
        issues.push(
          issue(
            'warn',
            drivers.length
              ? `${host} is seeded ${byName.get(host).overall_seed}, outside the top 16. ${drivers.join(', ')} would host with no flights.`
              : `${host} is seeded ${byName.get(host).overall_seed}, outside the top 16. No top-16 team in this pod has all three teams within 500 miles.`
          )
        );
      }
    }

    // Possible second-round games: either team in game 1 against either
    // team in game 2.
    const nextRound = NEXT_ROUND;
    const nextRoundOf = NEXT_ROUND_OF;
    for (let g = 0; g < PODS[p].games.length; g += 2) {
      for (const [a, b] of gameTeams(q, p, g).flatMap(x =>
        gameTeams(q, p, g + 1).map(y => [x, y])
      )) {
        if (a === undefined || b === undefined) {
          continue;
        }
        if (sameConference(a, b)) {
          issues.push(
            issue(
              'warn',
              `Possible ${nextRound} between ${byName.get(a).conference} opponents ${a} and ${b}.`
            )
          );
        } else if (playedThisSeason(a, b)) {
          issues.push(
            issue(
              'warn',
              `Possible ${nextRoundOf} rematch: ${a} and ${b} already played this season.`
            )
          );
        }
        for (const m of priorMeetings(a, b)) {
          issues.push(
            issue(
              'warn',
              `Possible ${nextRoundOf} NCAA Tournament rematch, ${a} and ${b}: ${meetingText(m)}.`
            )
          );
        }
      }
    }

    return { issues, flightTeams };
  }

  // Tennis has eight sites, so each of the top 8 seeds can host one.
  function checkSites(q) {
    return PODS.flatMap((site, p) => {
      const top8 = podTeams(q, p).filter(t => seedOf(t) <= TOP_SEEDS);
      return top8.length > 1
        ? [
            issue(
              'warn',
              `${top8.map(label).join(', ')} are top-${TOP_SEEDS} seeds at ${site.label}.`
            ),
          ]
        : [];
    });
  }

  // Returns { issues, guaranteedPods: Set of pod indexes } for one quadrant.
  function checkQuadrant(q) {
    const issues = [];
    const guaranteedPods = new Set();
    const members = quadrantTeams(q);

    if (isPods === false) {
      return { issues: isGames ? [] : checkSites(q), guaranteedPods };
    }

    // Top-8 seeds: at most two per quadrant, on opposite sides
    // of it.
    const top8 = [];
    PODS.forEach((pod, p) => {
      for (const t of podTeams(q, p)) {
        if (byName.get(t).overall_seed <= 8) {
          top8.push({ t, half: pod.half });
        }
      }
    });
    if (top8.length > 2) {
      issues.push(
        issue(
          'error',
          `${top8.length} top-8 seeds in this quadrant (${top8
            .map(x => label(x.t))
            .join(', ')}). The top 8 must split two per quadrant.`
        )
      );
    }
    for (let i = 0; i < top8.length; i++) {
      for (let j = i + 1; j < top8.length; j++) {
        if (top8[i].half === top8[j].half) {
          issues.push(
            issue(
              'error',
              `${top8[i].t} and ${top8[j].t} are in the same half and would meet before the Elite Eight.`
            )
          );
        }
      }
    }
    if (top8.length === 2) {
      const sum = top8.reduce(
        (acc, x) => acc + byName.get(x.t).overall_seed,
        0
      );
      if (sum !== 9) {
        issues.push(
          issue(
            'warn',
            `Top-8 pairing is ${top8
              .map(x => byName.get(x.t).overall_seed)
              .join(
                ' and '
              )}. The committee usually pairs 1 with 8, 2 with 7, 3 with 6, and 4 with 5.`
          )
        );
      }
    }

    if (members.length < 16) {
      return { issues, guaranteedPods };
    }

    // Top-4 seed and the Sweet 16 pod host check, assuming every favorite wins.
    const top4 = members.filter(t => byName.get(t).overall_seed <= 4);
    if (top4.length !== 1) {
      issues.push(
        issue(
          'warn',
          top4.length === 0
            ? 'No top-4 seed in this quadrant.'
            : `${top4.length} top-4 seeds in this quadrant. A quadrant usually has one.`
        )
      );
    }
    const favorites = PODS.map((_, p) =>
      podTeams(q, p).reduce((best, t) =>
        byName.get(t).overall_seed < byName.get(best).overall_seed ? t : best
      )
    );
    const within = t =>
      favorites.filter(
        o => o !== t && distance(t, o) !== null && distance(t, o) < FLIGHT_MILES
      ).length;
    if (top4.length === 1 && favorites.includes(top4[0])) {
      const topCount = within(top4[0]);
      const better = favorites.filter(
        t => t !== top4[0] && within(t) > topCount
      );
      if (better.length) {
        issues.push(
          issue(
            'warn',
            `Sweet 16 pod: if the favorites win, ${top4[0]} has ${topCount} of 3 Sweet 16 pod teams within 500 miles. ${better
              .map(t => `${t} has ${within(t)}`)
              .join(', ')}.`
          )
        );
      }
    }

    // Guaranteed Sweet 16 flights: an opening weekend pod whose four teams are all 500 miles
    // or more from every other team in the quadrant.
    PODS.forEach((_, p) => {
      const inside = podTeams(q, p);
      const outside = members.filter(t => inside.includes(t) === false);
      if (inside.every(a => outside.every(b => isFlight(a, b)))) {
        guaranteedPods.add(p);
      }
    });

    return { issues, guaranteedPods };
  }

  // ---------- rendering ----------

  function issueList(issues) {
    const ul = el('ul', 'bb-issues');
    for (const i of issues) {
      ul.appendChild(
        el(
          'li',
          `bb-issue bb-issue--${i.level === 'error' ? 'error' : 'warn'}`,
          i.text
        )
      );
    }
    return ul;
  }

  function renderField() {
    const filter = els.filter.value.trim().toLowerCase();
    const placedCount = Object.keys(slots).length;
    const counts = {
      all: teams.length,
      open: teams.length - placedCount,
      placed: placedCount,
    };
    for (const chip of els.chips.querySelectorAll('.bb-chip')) {
      chip.setAttribute('aria-pressed', String(chip.dataset.show === show));
      chip.querySelector('.bb-chip-count').textContent = String(
        counts[chip.dataset.show]
      );
    }
    els.list.innerHTML = '';
    for (const t of teams) {
      const where = slotOf(t.team);
      const li = el('li', 'bb-team');
      li.dataset.team = t.team;
      if (where) {
        li.classList.add('is-used');
      }
      if (selected && selected.team === t.team) {
        li.classList.add('is-selected');
      }
      const haystack = `${t.team} ${t.conference}`.toLowerCase();
      if (filter && haystack.includes(filter) === false) {
        li.hidden = true;
      }
      if (show === 'open' && where) {
        li.hidden = true;
      }
      if (show === 'placed' && where === null) {
        li.hidden = true;
      }

      const btn = el('button', 'bb-team-btn');
      btn.type = 'button';
      btn.draggable = true;
      btn.setAttribute(
        'aria-pressed',
        String(Boolean(selected && selected.team === t.team))
      );
      btn.appendChild(el('span', 'bb-seed', String(t.seed_line)));
      const info = el('span', 'bb-team-info');
      info.appendChild(el('span', 'bb-team-name', t.team));
      let meta = teamMeta(t);
      if (where) {
        const [q, p] = where.split('-').map(Number);
        meta = isOneBracket
          ? PODS[p].label
          : `${QUADRANTS[q]} · ${PODS[p].label}`;
      }
      info.appendChild(el('span', 'bb-team-meta', meta));
      btn.appendChild(info);
      btn.addEventListener('click', () => select(t.team));
      btn.addEventListener('dragstart', e => {
        dragged = t.team;
        e.dataTransfer.setData('text/plain', t.team);
        e.dataTransfer.effectAllowed = 'move';
      });
      btn.addEventListener('dragend', () => {
        dragged = undefined;
      });
      li.appendChild(btn);
      els.list.appendChild(li);
    }
  }

  function renderSlot(q, p, g, s) {
    const id = slotId(q, p, g, s);
    const expectedLine = PODS[p].games[g][s];
    const team = slots[id];
    const slot = el('div', 'bb-slot');
    slot.dataset.slot = id;

    // A bye takes a drop too, so that place() can say why no team goes there. It gets
    // no highlight. A slot is a bye for one team and open for another: a team can move
    // to an empty slot of its own line. `dragged` is the team of the drag.
    slot.addEventListener('dragover', e => {
      e.preventDefault();
      if (isBye(id, dragged) === false) {
        slot.classList.add('is-over');
      }
    });
    slot.addEventListener('dragleave', () => slot.classList.remove('is-over'));
    slot.addEventListener('drop', e => {
      e.preventDefault();
      slot.classList.remove('is-over');
      const name = e.dataTransfer.getData('text/plain');
      if (byName.has(name)) {
        place(name, id);
      }
    });

    // A bye has no seed number, because no team of the field goes there.
    if (isBye(id, selected?.team)) {
      slot.classList.add('bb-slot--bye');
      slot.append(el('span', 'bb-slot-bye', 'Bye'));
      // A tap with a selected team gets the same message as a drop.
      slot.addEventListener('click', () => {
        if (selected) {
          place(selected.team, id);
        }
      });
      return slot;
    }

    if (selected) {
      const reason = conferenceConflict(
        selected.team,
        id,
        team && selected.from ? selected.from : null
      );
      slot.classList.add(reason ? 'is-blocked' : 'is-target');
      if (
        byName.get(selected.team).seed_line === expectedLine &&
        reason === null
      ) {
        slot.classList.add('is-line-match');
      }
    }

    if (team) {
      const t = byName.get(team);
      const podHost = hostOf(q, p, g);
      const btn = el('button', 'bb-slot-team');
      btn.type = 'button';
      btn.draggable = true;
      if (selected && selected.team === team) {
        btn.classList.add('is-selected');
      }
      const badge = el('span', 'bb-seed', String(t.seed_line));
      if (t.seed_line !== expectedLine) {
        badge.classList.add('is-off-line');
        badge.title = `Line ${t.seed_line} team in a line ${expectedLine} slot`;
      }
      btn.appendChild(badge);
      const info = el('span', 'bb-team-info');
      info.appendChild(el('span', 'bb-team-name', t.team));
      info.appendChild(el('span', 'bb-team-meta', teamMeta(t)));
      btn.appendChild(info);
      if (podHost && team !== podHost && isFlight(podHost, team)) {
        const miles = distance(podHost, team);
        const flight = el('span', 'bb-flight');
        flight.title = `Flies ${miles} miles to ${podHost}`;
        flight.appendChild(planeIcon());
        flight.appendChild(el('span', null, `${miles} mi`));
        btn.appendChild(flight);
        slot.classList.add('is-flight');
      }
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (selected && selected.team !== team) {
          place(selected.team, id);
        } else {
          select(team);
        }
      });
      btn.addEventListener('dragstart', e => {
        dragged = team;
        e.dataTransfer.setData('text/plain', team);
        e.dataTransfer.effectAllowed = 'move';
      });
      btn.addEventListener('dragend', () => {
        dragged = undefined;
      });
      slot.appendChild(btn);

      const hostBtn = el(
        'button',
        'bb-host-btn',
        podHost === team ? 'Host' : 'Set host'
      );
      hostBtn.type = 'button';
      hostBtn.setAttribute('aria-pressed', String(podHost === team));
      if (podHost === team) {
        hostBtn.classList.add('is-host');
      }
      hostBtn.addEventListener('click', e => {
        e.stopPropagation();
        if (hosts[podId(q, p)] === team) {
          delete hosts[podId(q, p)];
        } else {
          hosts[podId(q, p)] = team;
        }
        render();
      });
      if (isGames === false) {
        slot.appendChild(hostBtn);
      }

      const remove = el('button', 'bb-remove', '×');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${team}`);
      remove.addEventListener('click', e => {
        e.stopPropagation();
        removeTeam(team);
      });
      slot.appendChild(remove);
    } else {
      slot.appendChild(
        el('span', 'bb-seed bb-seed--empty', String(expectedLine))
      );
      slot.appendChild(
        el(
          'span',
          'bb-slot-empty',
          `Line ${expectedLine} slot${teamsOnLine(expectedLine) < PER_LINE ? ' or bye' : ''}`
        )
      );
    }

    slot.addEventListener('click', () => {
      if (selected) {
        place(selected.team, id);
      }
    });
    // Keyboard access: Tab reaches the slot, and Enter or Space places the
    // selected team, the same as a click. Keys on the buttons inside the slot
    // keep their own behavior.
    slot.tabIndex = 0;
    slot.addEventListener('keydown', e => {
      if (e.target !== slot) {
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (selected) {
          place(selected.team, id);
        }
      }
    });
    return slot;
  }

  // Computes every check once. Render() and the share image both read it.
  function evaluate() {
    const result = {
      quadrants: [],
      flights: 0,
      guaranteed: 0,
      errors: 0,
      warnings: 0,
    };
    const tally = issues => {
      for (const i of issues) {
        if (i.level === 'error') {
          result.errors++;
        } else {
          result.warnings++;
        }
      }
    };
    QUADRANTS.forEach((_, q) => {
      const quad = checkQuadrant(q);
      tally(quad.issues);
      result.guaranteed += quad.guaranteedPods.size;
      const pods = PODS.map((_, p) => {
        const pod = checkPod(q, p);
        const games = PODS[p].games.map((__, g) => checkGame(q, p, g));
        tally(pod.issues);
        games.forEach(tally);
        result.flights += pod.flightTeams.length;
        return { ...pod, games, guaranteed: quad.guaranteedPods.has(p) };
      });
      result.quadrants.push({ issues: quad.issues, pods });
    });
    return result;
  }

  function renderTabs(result) {
    els.tabs.innerHTML = '';
    if (isOneBracket) {
      return;
    }
    QUADRANTS.forEach((name, q) => {
      const tab = el('button', 'bb-tab');
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(q === activeQuadrant));
      tab.classList.add(`bb-tab--${q}`);
      tab.appendChild(el('span', null, name));
      tab.appendChild(
        el(
          'span',
          'bb-tab-count',
          `${quadrantTeams(q).length}/${quadrantSize(q)}`
        )
      );
      const hasError =
        result.quadrants[q].pods.some(pod =>
          pod.issues.some(i => i.level === 'error')
        ) || result.quadrants[q].issues.some(i => i.level === 'error');
      if (hasError) {
        tab.classList.add('has-error');
        tab.title = `${name} has errors`;
      }
      tab.addEventListener('click', () => {
        activeQuadrant = q;
        render();
      });
      els.tabs.appendChild(tab);
    });
  }

  function renderBracket(result) {
    els.quadrants.innerHTML = '';
    QUADRANTS.forEach((name, q) => {
      const quad = result.quadrants[q];
      const card = el('section', `bb-quadrant bb-quadrant--${q}`);
      if (q === activeQuadrant) {
        card.classList.add('is-active');
      }
      const head = el('div', 'bb-quadrant-head');
      head.appendChild(el('h3', null, name));
      head.appendChild(
        el(
          'span',
          'bb-quadrant-count',
          `${quadrantTeams(q).length} of ${quadrantSize(q)} placed`
        )
      );
      card.appendChild(head);
      if (quad.issues.length) {
        card.appendChild(issueList(quad.issues));
      }

      const pods = el('div', 'bb-pods');
      PODS.forEach((pod, p) => {
        const info = quad.pods[p];
        const box = el('div', 'bb-pod');
        const podHead = el('div', 'bb-pod-head');
        podHead.appendChild(el('h4', null, pod.label));
        const host = hosts[podId(q, p)];
        const podMembers = podTeams(q, p);
        let flightText = 'Pick a host';
        if (podMembers.length < podSize(q, p) && host === undefined) {
          flightText = `${podMembers.length} of ${podSize(q, p)} placed`;
        } else if (host || isGames) {
          flightText = countOf(info.flightTeams.length, 'flight');
        }
        podHead.appendChild(el('span', 'bb-pod-flights', flightText));
        box.appendChild(podHead);
        if (info.guaranteed) {
          box.appendChild(
            el(
              'p',
              'bb-guaranteed',
              'Guaranteed Sweet 16 flight: every team in this opening weekend pod is 500 miles or more from every other team in the quadrant. Either the pod winner flies, or it hosts and the other three fly.'
            )
          );
        }

        pod.games.forEach((_, g) => {
          const game = el('div', 'bb-game');
          game.appendChild(renderSlot(q, p, g, 0));
          game.appendChild(renderSlot(q, p, g, 1));
          if (info.games[g].length) {
            game.appendChild(issueList(info.games[g]));
          }
          box.appendChild(game);
        });
        if (info.issues.length) {
          box.appendChild(issueList(info.issues));
        }
        pods.appendChild(box);
      });
      card.appendChild(pods);
      els.quadrants.appendChild(card);
    });
  }

  // localStorage can be missing or throw (private windows, blocked site data),
  // so every read and write is guarded and the page works without it.
  function storageKey() {
    return ['bracket-builder', sportCode, season].filter(Boolean).join('-');
  }

  function saveBracket() {
    try {
      localStorage.setItem(
        storageKey(),
        JSON.stringify({ slots, hosts, left, seen: [...seen] })
      );
    } catch (err) {
      // Storage unavailable. The bracket still works for this visit.
    }
  }

  // Restores a saved bracket: field teams in real slots, and hosts who are in
  // their pod. A saved team that is not in the field goes to `left`.
  function loadBracket() {
    seen = new Set(byName.keys());
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(storageKey()) || 'null');
    } catch (err) {
      return;
    }
    if (saved === null || typeof saved !== 'object') {
      return;
    }
    const isSlot = id => lineOf(String(id)) !== undefined;
    const used = new Set();
    const gone = [];
    for (const [team, was] of Object.entries(saved.left || {})) {
      if (isSlot(was?.slot)) {
        left[team] = was;
      }
    }
    for (const [id, team] of Object.entries(saved.slots || {})) {
      if (isSlot(id) === false || typeof team !== 'string' || used.has(team)) {
        continue;
      }
      used.add(team);
      if (byName.has(team) && isBye(id, team) === false) {
        slots[id] = team;
      } else {
        const pod = id.slice(0, 3);
        left[team] = { slot: id, host: saved.hosts?.[pod] === team };
        gone.push(team);
      }
    }
    // A bracket from before 2026-12 has no `seen`. Its new teams are not known.
    if (used.size || Object.keys(left).length) {
      // The visitor saw each team of `gone` in the bracket, so the message names it.
      seen = new Set(
        Array.isArray(saved.seen)
          ? [...saved.seen, ...gone]
          : [...byName.keys(), ...used]
      );
    }
    const back = Object.keys(left).filter(team => byName.has(team));
    for (const team of back) {
      const { slot, host } = left[team];
      if (isBye(slot, team) && slotOf(team) === null) {
        continue;
      }
      delete left[team];
      if (
        used.has(team) ||
        slots[slot] ||
        conferenceConflict(team, slot, null)
      ) {
        // The message says that the team is in the field and not in the bracket.
        if (used.has(team) === false) {
          seen.delete(team);
        }
        continue;
      }
      slots[slot] = team;
      const pod = slot.slice(0, 3);
      if (host && !saved.hosts?.[pod]) {
        hosts[pod] = team;
      }
    }
    for (const [id, team] of Object.entries(saved.hosts || {})) {
      const [q, p] = id.split('-').map(Number);
      if (id === podId(q, p) && PODS[p] && podTeams(q, p).includes(team)) {
        hosts[id] = team;
      }
    }
  }

  // Says how the field differs from the one that the visitor knows.
  function renderChange() {
    // A browser can have the page from before this message for 10 minutes.
    if (els.change === null) {
      return;
    }
    const isNew = [...byName.keys()].filter(team => seen.has(team) === false);
    const place = id => {
      const [q, p, g, s] = id.split('-').map(Number);
      return `${QUADRANTS[q]}, ${PODS[p].label}, line ${PODS[p].games[g][s]}`;
    };
    const names = list =>
      list.map(team => `${team} (${place(left[team].slot)})`);
    const known = Object.keys(left).filter(team => seen.has(team));
    const gone = names(known.filter(team => byName.has(team) === false));
    const byes = names(
      known.filter(team => byName.has(team) && isBye(left[team].slot, team))
    );
    const exceptions = [
      'you filled its slot',
      ...(teams.length < SLOTS ? ['its slot is a bye'] : []),
      ...(conferenceRule
        ? ['its first opponent is from the same conference']
        : []),
    ];
    const unless =
      exceptions.length > 2
        ? `${exceptions.slice(0, -1).join(', ')}, or ${exceptions.at(-1)}`
        : exceptions.join(' or ');
    const lines = [
      [
        'left',
        'No longer in the field',
        gone,
        ` The bracket has an empty slot for each team. If a team returns, the page puts it back, unless ${unless}.`,
      ],
      [
        'bye',
        'In the field, but not in the bracket, because the slot is a bye',
        byes,
        '',
      ],
      [
        'back',
        'Back in the field and in the same slot',
        isNew.filter(slotOf),
        '',
      ],
      [
        'new',
        'New in the field',
        isNew.filter(team => slotOf(team) === null),
        '',
      ],
    ].filter(([, , list]) => list.length);
    const box = document.createDocumentFragment();
    if (lines.length) {
      box.appendChild(
        el('p', null, 'The projected field changed since you last checked it.')
      );
    }
    for (const [kind, heading, list, note] of lines) {
      const line = el('p', null, `${heading}: ${list.join(', ')}.${note}`);
      // The tests find a line by its kind, and not by its words.
      line.dataset.kind = kind;
      box.appendChild(line);
    }
    if (lines.length) {
      const dismiss = el('button', 'btn btn--outline', 'Dismiss');
      dismiss.type = 'button';
      dismiss.addEventListener('click', () => {
        seen = new Set(byName.keys());
        for (const team of Object.keys(left)) {
          if (byName.has(team)) {
            delete left[team];
          }
        }
        render();
      });
      box.appendChild(dismiss);
    }
    // A screen reader reads this region after each change in it, so change it only
    // when its text is new.
    if (box.textContent !== els.change.textContent.trim()) {
      els.change.classList.toggle('is-visible', lines.length > 0);
      els.change.replaceChildren(box);
    }
  }

  function render() {
    saveBracket();
    renderChange();
    const result = evaluate();
    els.placed.textContent = `${Object.keys(slots).length} / ${teams.length}`;
    els.flights.textContent = String(result.flights);
    // The box is only on the basketball pages.
    if (els.guaranteed) {
      els.guaranteed.textContent = String(result.guaranteed);
    }
    els.errors.textContent = String(result.errors);
    els.warnings.textContent = String(result.warnings);
    renderField();
    renderTabs(result);
    renderBracket(result);
  }

  // ---------- share image and PDF ----------

  function cssVar(name) {
    return getComputedStyle(document.documentElement)
      .getPropertyValue(name)
      .trim();
  }

  // Draws the bracket. The two left quadrants run left to right. The two
  // right quadrants mirror them. The Final Four is in the center. Later
  // rounds are empty lines because no games are played yet.
  function drawBracket() {
    const result = evaluate();
    const scale = 2;
    const row = 26; // pitch between first-round team lines
    const podGap = 22; // room above each pod for its label
    const quadGap = 36;
    const nameW = 215; // first-round column
    const roundW = 150; // each later round column, wide enough for a name
    const centerW = 300;
    const margin = 36;
    const top = 120;
    // The image has four blocks: the quadrants, or the quarterfinals of ice hockey.
    const blocks = isOneBracket
      ? PODS.map((pod, p) => ({ q: 0, title: pod.label, pods: [p] }))
      : QUADRANTS.map((title, q) => ({
          q,
          title,
          pods: PODS.map((_, p) => p),
        }));
    const blockLines = SLOTS / 4;
    const quadH = blocks[0].pods.length * podGap + blockLines * row;
    const sideW = nameW + roundW * Math.log2(blockLines);
    const width = margin * 2 + sideW * 2 + centerW;
    const height = top + quadH * 2 + quadGap + 70;

    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    const navy = cssVar('--chrome');
    const text2 = cssVar('--text-2');
    const text3 = cssVar('--text-3');
    const text4 = cssVar('--text-4');
    const danger = cssVar('--danger');
    const blue = cssVar('--brand');
    const font = getComputedStyle(document.body).fontFamily;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.textAlign = 'center';
    ctx.fillStyle = navy;
    ctx.font = `700 28px ${font}`;
    ctx.fillText(
      `Division III ${sport.replace(/'/, '’')} Bracket`,
      width / 2,
      50
    );
    ctx.font = `400 15px ${font}`;
    ctx.fillStyle = text3;
    ctx.fillText(
      `${fieldText()} · ${Object.keys(slots).length} of ${teams.length} placed · ${result.flights} flights${isPods ? ` · ${result.guaranteed} guaranteed Sweet 16 flights` : ''}`,
      width / 2,
      78
    );

    // Draws one quadrant. dir = 1 runs left to right, -1 mirrors it.
    // Returns the y of the quadrant winner's line.
    function drawBlock(index, x0, y0, dir) {
      const { q, title, pods } = blocks[index];
      const rx = x => (dir === 1 ? x0 + x : x0 - x);
      // Faint quadrant tint in this quadrant's color
      ctx.save();
      ctx.globalAlpha = 0.06;
      ctx.fillStyle = cssVar(QUADRANT_COLORS[index]);
      ctx.fillRect(
        dir === 1 ? x0 - 12 : x0 - sideW - 12,
        y0 - 30,
        sideW + 24,
        quadH + 22
      );
      ctx.restore();
      ctx.fillStyle = blue;
      ctx.font = `700 15px ${font}`;
      ctx.textAlign = dir === 1 ? 'left' : 'right';
      ctx.fillText(title.toUpperCase(), rx(0), y0 - 8);

      // First-round lines
      let ys = [];
      pods.forEach((p, i) => {
        const pod = PODS[p];
        const podRows = pod.games.length * 2;
        const podTop = y0 + i * (podGap + podRows * row) + podGap;
        const host = hosts[podId(q, p)];
        const flights = result.quadrants[q].pods[p].flightTeams;
        ctx.textAlign = dir === 1 ? 'left' : 'right';
        ctx.font = `400 11px ${font}`;
        ctx.fillStyle = text3;
        const flightText = countOf(flights.length, 'flight');
        const guaranteed = result.quadrants[q].pods[p].guaranteed
          ? ' · guaranteed Sweet 16 flight'
          : '';
        ctx.fillText(
          isGames
            ? flightText
            : `${pod.label} · ${host ? `at ${host} · ${flightText}` : 'no host'}${guaranteed}`,
          rx(0),
          podTop - 6
        );
        pod.games.forEach((lines, g) => {
          [0, 1].forEach(s => {
            const y = podTop + (g * 2 + s + 1) * row - 6;
            ys.push(y);
            const team = slots[slotId(q, p, g, s)];
            const gameHost = hostOf(q, p, g);
            ctx.strokeStyle = text4;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(rx(0), y);
            ctx.lineTo(rx(nameW), y);
            ctx.stroke();
            ctx.textAlign = dir === 1 ? 'left' : 'right';
            ctx.font = `700 13px ${font}`;
            ctx.fillStyle = navy;
            if (team === undefined && isBye(slotId(q, p, g, s))) {
              ctx.font = `400 12px ${font}`;
              ctx.fillStyle = text3;
              ctx.fillText('Bye', rx(2), y - 5);
              return;
            }
            ctx.fillText(
              String(team ? byName.get(team).seed_line : lines[s]),
              rx(2),
              y - 5
            );
            if (team === undefined) {
              return;
            }
            const t = byName.get(team);
            const flies = flights.includes(team);
            const d =
              gameHost && team !== gameHost ? distance(gameHost, team) : null;
            ctx.font = `${team === gameHost ? 700 : 400} 12px ${font}`;
            ctx.fillStyle = flies ? danger : text2;
            const name = team === gameHost ? `${t.team} (H)` : t.team;
            ctx.fillText(name, rx(22), y - 5);
            if (flies) {
              // Airplane just past the name, 14px tall
              const nameEnd = 22 + ctx.measureText(name).width + 4;
              ctx.save();
              ctx.translate(dir === 1 ? rx(nameEnd) : rx(nameEnd) - 14, y - 17);
              // Point the nose toward the center of the bracket
              ctx.translate(7, 7);
              ctx.rotate((dir * Math.PI) / 2);
              ctx.translate(-7, -7);
              ctx.scale(14 / 24, 14 / 24);
              ctx.fillStyle = danger;
              ctx.fill(new Path2D(PLANE_PATH));
              ctx.restore();
            }
            ctx.textAlign = dir === 1 ? 'right' : 'left';
            ctx.font = `400 11px ${font}`;
            ctx.fillStyle = flies ? danger : text3;
            if (d !== null) {
              ctx.fillText(`${d} mi`, rx(nameW - 4), y - 5);
            }
          });
        });
      });

      // Later rounds: join pairs with a bracket line until one remains.
      let x = nameW;
      while (ys.length > 1) {
        const next = [];
        for (let i = 0; i < ys.length; i += 2) {
          const [a, b] = [ys[i], ys[i + 1]];
          const mid = (a + b) / 2;
          ctx.strokeStyle = text4;
          ctx.beginPath();
          ctx.moveTo(rx(x), a);
          ctx.lineTo(rx(x), b);
          ctx.moveTo(rx(x), mid);
          ctx.lineTo(rx(x + roundW), mid);
          ctx.stroke();
          next.push(mid);
        }
        ys = next;
        x += roundW;
      }
      return ys[0];
    }

    const leftX = margin;
    const rightX = width - margin;
    const winners = [
      drawBlock(0, leftX, top, 1),
      drawBlock(1, leftX, top + quadH + quadGap, 1),
      drawBlock(2, rightX, top, -1),
      drawBlock(3, rightX, top + quadH + quadGap, -1),
    ];

    // Final Four: each side's two quadrant winners meet in a semifinal. The
    // semifinal winners meet in the center.
    const innerL = leftX + sideW;
    const innerR = rightX - sideW;
    const semiL = (winners[0] + winners[1]) / 2;
    const semiR = (winners[2] + winners[3]) / 2;
    ctx.strokeStyle = text4;
    ctx.beginPath();
    ctx.moveTo(innerL, winners[0]);
    ctx.lineTo(innerL, winners[1]);
    ctx.moveTo(innerL, semiL);
    ctx.lineTo(innerL + 60, semiL);
    ctx.moveTo(innerR, winners[2]);
    ctx.lineTo(innerR, winners[3]);
    ctx.moveTo(innerR, semiR);
    ctx.lineTo(innerR - 60, semiR);
    ctx.stroke();

    const cx = width / 2;
    const cy = (semiL + semiR) / 2;
    ctx.strokeStyle = navy;
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 80, cy - 16, 160, 32);
    ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = navy;
    ctx.font = `700 18px ${font}`;
    ctx.fillText(isPods ? 'FINAL FOUR' : 'SEMIFINALS AND FINAL', cx, cy - 60);
    ctx.font = `400 13px ${font}`;
    ctx.fillStyle = text3;
    if (finalSite) {
      ctx.fillText(finalSite.arena, cx, cy - 40);
      ctx.fillText(`${finalSite.place} · ${finalSite.dates}`, cx, cy - 24);
    }
    ctx.fillStyle = text3;
    ctx.font = `400 12px ${font}`;
    ctx.fillText('National champion', cx, cy + 34);
    ctx.font = `400 11px ${font}`;
    ctx.fillText('Semifinal', innerL + 30, semiL - 6);
    ctx.fillText('Semifinal', innerR - 30, semiR - 6);

    ctx.textAlign = 'left';
    ctx.fillStyle = text3;
    ctx.font = `400 13px ${font}`;
    ctx.fillText('The D3 Stat Lab · thed3statlab.com', margin, height - 22);
    ctx.textAlign = 'center';
    ctx.fillText(
      `Number = seed line · (H) = ${{ pods: 'pod host', sites: 'site host', games: 'host' }[bracketFormat]} · miles = drive to host · red = flight (500 miles or more)`,
      width / 2,
      height - 22
    );
    ctx.textAlign = 'right';
    ctx.fillText(
      `${result.errors} errors · ${result.warnings} warnings`,
      width - margin,
      height - 22
    );
    return canvas;
  }

  function canvasBlob(canvas) {
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function shareImage() {
    const blob = await canvasBlob(drawBracket());
    const file = new File([blob], `${fileName}.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `D3 ${(sportCode || 'wbb').toUpperCase()} Bracket Builder`,
        });
        return;
      } catch (err) {
        if (err.name === 'AbortError') {
          return;
        }
      }
    }
    download(blob, `${fileName}.png`);
  }

  function loadJsPdf() {
    if (window.jspdf) {
      return Promise.resolve(window.jspdf);
    }
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src =
        'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
      script.onload = () => resolve(window.jspdf);
      script.onerror = () => reject(new Error('jsPDF failed to load'));
      document.head.appendChild(script);
    });
  }

  async function savePdf() {
    try {
      const { jsPDF } = await loadJsPdf();
      const canvas = drawBracket();
      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'pt',
        format: 'letter',
      });
      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      const ratio = Math.min(
        (pageW - 48) / canvas.width,
        (pageH - 48) / canvas.height
      );
      const w = canvas.width * ratio;
      const h = canvas.height * ratio;
      doc.addImage(
        canvas.toDataURL('image/png'),
        'PNG',
        (pageW - w) / 2,
        (pageH - h) / 2,
        w,
        h
      );
      doc.save(`${fileName}.pdf`);
    } catch (err) {
      showMessage('The PDF tool did not load. Use Share image instead.');
    }
  }

  // ---------- setup ----------

  function bindGlobal() {
    els.filter.addEventListener('input', renderField);
    els.chips.addEventListener('click', e => {
      const chip = e.target.closest('.bb-chip');
      if (chip === null) {
        return;
      }
      show = chip.dataset.show;
      renderField();
    });
    // Reset takes two clicks so one slip doesn't erase a saved bracket.
    let resetTimer = null;
    els.reset.addEventListener('click', () => {
      if (els.reset.dataset.armed !== 'true') {
        els.reset.dataset.armed = 'true';
        els.reset.textContent = 'Confirm reset';
        resetTimer = setTimeout(() => {
          els.reset.dataset.armed = 'false';
          els.reset.textContent = 'Reset';
        }, 4000);
        return;
      }
      clearTimeout(resetTimer);
      els.reset.dataset.armed = 'false';
      els.reset.textContent = 'Reset';
      slots = {};
      hosts = {};
      left = {};
      seen = new Set(byName.keys());
      selected = null;
      showMessage('');
      render();
    });
    els.share.addEventListener('click', shareImage);
    els.pdf.addEventListener('click', savePdf);
    // Dropping a placed team back on the field list removes it.
    els.list.addEventListener('dragover', e => e.preventDefault());
    els.list.addEventListener('drop', e => {
      e.preventDefault();
      const name = e.dataTransfer.getData('text/plain');
      if (byName.has(name)) {
        removeTeam(name);
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && selected) {
        selected = null;
        render();
      }
    });
  }

  async function init() {
    try {
      const data = await window.dataLoader.loadData(
        `${sportCode ? `${sportCode}/` : ''}bracket_builder`
      );
      teams = data.teams
        .slice()
        .sort((a, b) => a.overall_seed - b.overall_seed);
      byName = new Map(teams.map(t => [t.team, t]));
      distances = data.distances;
      rematches = data.tournament_rematches;
      conferenceRule = data.no_conference_first_game !== false;
      season = data.season;
      isFinal = data.final === true;
      if (data.field_updated) {
        fieldDate = new Date(data.field_updated).toLocaleDateString('en-US', {
          timeZone: 'America/New_York',
          dateStyle: 'long',
        });
      }
      loadBracket();
      bindGlobal();
      render();
    } catch (err) {
      console.error('Bracket builder failed to load', err);
      els.list.innerHTML = '';
      els.list.appendChild(
        el(
          'li',
          'bb-field-loading',
          'The field did not load. Reload the page to try again.'
        )
      );
    }
  }

  init();
})();
