/* ===========================================================================
   books-comp.js: the Bristol Trading Competition (/books/competition/) and the
   banner for it at the top of The Floor.

   The trading week is scored from each book's own daily account values, the
   same files The Floor reads, so a team's week is part of its book and also
   shown on its own here.

   How a team's week is measured (books/data/competition.json sets the dates):
     start     the account value as the week opens on Monday, i.e. the last
               value before it (or, for an
               account opened during the week, its first value)
     return    compounded from each day's change, deposits taken out
     benchmark each book is measured against its own market ("benchmark" in
               index.json: the S&P 500 for US equities, oil for the oil desk,
               and so on), over the same days. A book without one is measured
               against cash (SONIA).
     vs benchmark  return minus the benchmark's return
     info ratio    average daily return above the benchmark divided by how
               much that daily gap varied (the Sharpe ratio, measured against
               the desk's own market instead of cash). Not annualised: one
               week is too short to scale up.
     rel. volatility  the book's daily volatility divided by its benchmark's:
               how much risk it ran for its market. Lower is better. Unlike a
               maximum drawdown, it uses every day's move, up or down, so a
               book can't score well just by missing a down day.
     The two ratios need two days or more and at least one trade in the week.

   How points are given:
     1. Teams are ranked on each of the three measures. Each ranking earns
        points from the table (25, 18, 15, 12, 10, 8, 6, 4, 2, 1).
     2. Those are blended by the weights (return vs benchmark 50%,
        information ratio 30%, relative volatility 20%) into a score.
     3. The teams are placed by that score, and their place earns the week's
        points from the same table. Ties are split by return vs benchmark,
        then by the lower relative volatility.
   The pitch is marked out of 60 per judge on the scorecard
   (/roadmap/competition/scorecard/). The judges' totals go in "pitchMarks" in
   competition.json; desks are placed by them and earn points from
   "pitchPoints" (the week's table times 65/35, rounded: the week counts for
   35% and the pitch for 65%), added to the week's points for the total. A number in "pitch" sets a
   desk's pitch points directly instead.
   ========================================================================== */
(function (root) {
  'use strict';

  var C = root.BooksCore, F = C.fmt;

  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }
  function levelOn(series, d) {
    var v = null;
    for (var k = 0; k < series.length && series[k][0] <= d; k++) v = series[k][1];
    return v;
  }
  function mean(a) { return a.reduce(function (s, x) { return s + x; }, 0) / a.length; }
  function sd(a) {
    var m = mean(a);
    return Math.sqrt(a.reduce(function (s, x) { return s + (x - m) * (x - m); }, 0) / (a.length - 1));
  }

  /* --- One team's week -------------------------------------------------------- */
  function week(data, cash, bench, from, to) {
    if (!data || !data.nav) return null;
    var nav = data.nav.filter(function (p) { return p[1] > 0; }).slice().sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
    var before = nav.filter(function (p) { return p[0] < from; });
    var inside = nav.filter(function (p) { return p[0] >= from && p[0] <= to; });
    var base = before.length ? before[before.length - 1] : inside.shift();
    if (!base || !inside.length) return null;
    var flow = {};
    (data.flows || []).forEach(function (f) { flow[f.date] = (flow[f.date] || 0) + (f.amount || 0); });
    var pts = [base].concat(inside);
    // The benchmark: the book's own market, or cash where it has none.
    var ref = bench && bench.series ? bench.series : cash;
    var change = function (series, a, b) {
      var x = series ? levelOn(series, a) : null, y = series ? levelOn(series, b) : null;
      return x > 0 && y > 0 ? y / x - 1 : 0;
    };
    var rs = [], bs = [], act = [], pnl = 0, idx = 1, peak = 1, maxDD = 0, cum = [[base[0], 0]];
    for (var i = 1; i < pts.length; i++) {
      var p = pts[i - 1][1], v = pts[i][1], d = v - p - (flow[pts[i][0]] || 0), r = d / p;
      var rb = change(ref, pts[i - 1][0], pts[i][0]);
      pnl += d;
      idx *= 1 + r;
      if (idx > peak) peak = idx;
      if (idx / peak - 1 < maxDD) maxDD = idx / peak - 1;
      cum.push([pts[i][0], idx - 1]);
      rs.push(r); bs.push(rb); act.push(r - rb);
    }
    var end = pts[pts.length - 1][0];
    var cashRet = change(cash, base[0], end), benchRet = change(ref, base[0], end);
    var fills = (data.trades || []).filter(function (t) { var d = String(t.time || '').slice(0, 10); return d >= from && d <= to; }).length;
    var enough = fills > 0 && act.length >= 2;
    var te = enough ? sd(act) : 0, vol = enough ? sd(rs) : 0, bvol = enough && bench ? sd(bs) : 0;
    return {
      start: base[0], end: end, complete: end >= to, days: act.length,
      ret: idx - 1, cash: cashRet, above: idx - 1 - cashRet,
      bench: bench ? bench.key : 'cash', benchName: bench ? bench.name : 'Cash (SONIA)', benchRet: benchRet,
      excess: idx - 1 - benchRet,
      ir: enough && te > 0 ? mean(act) / te : null,
      relVol: enough && bvol > 0 ? vol / bvol : null,
      maxDD: maxDD, pnl: pnl, fills: fills, cum: cum, currency: data.currency || 'GBP'
    };
  }

  /* --- Standings ---------------------------------------------------------------- */
  function pointsFor(table, place) { return place && place <= table.length ? table[place - 1] : 0; }

  // Competition ranking on one measure: equal values share a place; teams
  // without a value get no place (and so no points) on that measure.
  function rank(list, get, key) {
    var have = list.filter(function (t) { return get(t) != null; }).sort(function (a, b) { return get(b) - get(a); });
    have.forEach(function (t, i) {
      t.rank[key] = i && get(t) === get(have[i - 1]) ? have[i - 1].rank[key] : i + 1;
    });
    list.forEach(function (t) { if (get(t) == null) t.rank[key] = null; });
  }

  function standings(teams, cfg) {
    var P = cfg.points, W = cfg.weights;
    var racing = teams.filter(function (t) { return t.week; });
    racing.forEach(function (t) { t.rank = {}; });
    var rv = function (t) { return t.week.relVol == null ? Infinity : t.week.relVol; };
    rank(racing, function (t) { return t.week.excess; }, 'ret');
    rank(racing, function (t) { return t.week.ir; }, 'ir');
    rank(racing, function (t) { return t.week.relVol == null ? null : -t.week.relVol; }, 'risk'); // lower ranks higher
    racing.forEach(function (t) {
      t.measurePts = { ret: pointsFor(P, t.rank.ret), ir: pointsFor(P, t.rank.ir), risk: pointsFor(P, t.rank.risk) };
      // Rounded so equal scores compare as equal (0.5 x 18 + 0.3 x 18 + 0.2 x 6 is 15.599... in floating point).
      t.score = Math.round((W.return * t.measurePts.ret + W.ir * t.measurePts.ir + W.risk * t.measurePts.risk) * 1e6) / 1e6;
    });
    racing.sort(function (a, b) { return b.score - a.score || b.week.excess - a.week.excess || rv(a) - rv(b); });
    racing.forEach(function (t, i) {
      var prev = racing[i - 1];
      t.place = prev && prev.score === t.score && prev.week.excess === t.week.excess && rv(prev) === rv(t) ? prev.place : i + 1;
      t.weekPts = pointsFor(P, t.place);
    });
    // Published trading-week points (cfg.weekPoints) are final: once set they stand,
    // whatever later revisions to the price data would make the live calculation say.
    var WP = cfg.weekPoints || {};
    if (Object.keys(WP).length) {
      teams.forEach(function (t) { if (typeof WP[t.id] === 'number') t.weekPts = WP[t.id]; });
      var byWeek = teams.filter(function (t) { return typeof WP[t.id] === 'number'; }).sort(function (x, y) { return WP[y.id] - WP[x.id]; });
      byWeek.forEach(function (t, i) { var q = byWeek[i - 1]; t.place = q && WP[q.id] === WP[t.id] ? q.place : i + 1; });
      racing.sort(function (x, y) { return (x.place || 99) - (y.place || 99); });
    }
    // Pitch: the judges' marks from the scorecard, added up across the judges.
    // Desks are placed by the total and earn points from cfg.pitchPoints (the
    // week's table times 65/35: the week is 35% and the pitch 65%); a tie
    // is split by the thesis marks, then the analysis marks.
    var M = cfg.pitchMarks || {};
    var mk = function (t) { return M[t.id] || {}; };
    var marked = teams.filter(function (t) { return typeof mk(t).total === 'number'; }).sort(function (a, b) {
      return mk(b).total - mk(a).total || (mk(b).thesis || 0) - (mk(a).thesis || 0) || (mk(b).analysis || 0) - (mk(a).analysis || 0);
    });
    marked.forEach(function (t, i) {
      var p = marked[i - 1], a = mk(t), b = p && mk(p);
      t.pitchPlace = b && b.total === a.total && (b.thesis || 0) === (a.thesis || 0) && (b.analysis || 0) === (a.analysis || 0) ? p.pitchPlace : i + 1;
    });
    teams.forEach(function (t) {
      if (!t.week) { t.place = null; t.weekPts = 0; }
      var pp = cfg.pitch && cfg.pitch[t.id];
      if (typeof pp !== 'number' && t.pitchPlace) pp = pointsFor(cfg.pitchPoints || P, t.pitchPlace);
      t.pitchPts = typeof pp === 'number' ? pp : null;
      t.total = t.weekPts + (t.pitchPts || 0);
    });
    // Pitch points entered directly (cfg.pitch) still place the desks in the
    // pitch table: by points, highest first.
    if (!marked.length) {
      var byPts = teams.filter(function (t) { return typeof t.pitchPts === 'number'; }).sort(function (x, y) { return y.pitchPts - x.pitchPts; });
      byPts.forEach(function (t, i) { var q = byPts[i - 1]; t.pitchPlace = q && q.pitchPts === t.pitchPts ? q.pitchPlace : i + 1; });
    }
    // Equal totals are split by pitch points, the larger share of the score.
    var overall = teams.slice().sort(function (a, b) {
      return b.total - a.total || (b.pitchPts || 0) - (a.pitchPts || 0) || a.name.localeCompare(b.name);
    });
    overall.forEach(function (t, i) {
      var prev = overall[i - 1];
      t.overall = !t.week && t.pitchPts == null ? null : prev && prev.overall && prev.total === t.total && (prev.pitchPts || 0) === (t.pitchPts || 0) ? prev.overall : i + 1;
    });
    return { teams: teams, racing: racing, overall: overall };
  }

  /* --- Loading ------------------------------------------------------------------- */
  // Short names for the benchmarks in the table (benchmarks.json has the full ones).
  var SHORT = { spx: 'S&P 500', emusd: 'MSCI EM (USD)', em: 'MSCI EM', metals: 'Metals basket', gilts: 'UK gilts', bonds: 'Global bonds', europe: 'European equities', world: 'MSCI World', usd: 'US dollar index', oil: 'WTI crude oil', cash: 'Cash' };
  function load() {
    return Promise.all([
      getJSON('books/data/index.json'),
      getJSON('books/data/competition.json?t=' + Date.now()),
      getJSON('books/data/benchmarks.json').catch(function () { return null; })
    ]).then(function (got) {
      var m = got[0], cfg = got[1], bm = got[2];
      if (!m || !cfg) throw new Error('No competition data');
      var cash = bm && bm.benchmarks && bm.benchmarks.cash ? bm.benchmarks.cash.series : null;
      var list = [];
      m.desks.forEach(function (d) { d.books.forEach(function (b) { list.push({ id: b.id, name: b.name || b.head, desk: d.name, benchmark: b.benchmark }); }); });
      return Promise.all(list.map(function (t, i) {
        return getJSON('books/data/' + t.id + '.json').catch(function () { return null; }).then(function (data) {
          var b = t.benchmark && bm && bm.benchmarks && bm.benchmarks[t.benchmark];
          var bench = b && b.series ? { key: t.benchmark, name: SHORT[t.benchmark] || b.name, series: b.series } : null;
          t.week = week(data, cash, bench, cfg.week.from, cfg.week.to);
          return t;
        });
      })).then(function (teams) {
        var st = standings(teams, cfg);
        // Colours go to the teams that are racing, in finishing order, so no two lines look alike.
        var slot = root.BooksUI ? root.BooksUI.slot : function () { return ''; };
        st.racing.forEach(function (t, i) { t.color = slot(i); });
        teams.forEach(function (t) { if (!t.color) t.color = 'rgba(244, 247, 251, 0.35)'; });
        return { cfg: cfg, s: st };
      });
    });
  }

  /* --- Drawing ------------------------------------------------------------------- */
  // Results stay hidden until the reveal, so no desk walks into the pitch knowing it is
  // behind. ?preview=1 shows them anyway, for the committee. (Each book's figures are
  // still on The Floor, so this keeps the places quiet rather than secret.)
  var PREVIEW = new URLSearchParams(location.search).get('preview') === '1';
  function shown(cfg) { return !!cfg.reveal || PREVIEW; }
  // What is public when: the trading week from weekRevealAt, then the pitch results
  // live as marks are entered, and the winners once pitchFinal is set.
  function weekAt(cfg) { return Date.parse(cfg.weekRevealAt || '') || null; }
  function weekShown(cfg) { var at = weekAt(cfg); return shown(cfg) || (at != null && Date.now() >= at); }
  function pitchMarked(s) { return s.teams.filter(function (t) { return t.pitchPts != null; }); }
  function pitchDone(cfg) { return !!cfg.pitchFinal; }
  function revealText(cfg) { return 'Results are revealed after the stock pitch, ' + (cfg.revealLabel || cfg.pitchDay.label) + '.'; }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function team(t) {
    var f = el('span', 'cp-team');
    var k = el('span', 'bk-swatch'); k.style.background = t.color;
    f.appendChild(k);
    var w = el('span');
    w.appendChild(el('span', 'cp-team__name', t.name));
    w.appendChild(el('span', 'cp-team__desk', t.desk));
    f.appendChild(w);
    return f;
  }
  function place(n) {
    var s = el('span', 'cp-place' + (n && n <= 3 ? ' cp-place--' + n : ''), n ? String(n) : '–');
    return s;
  }
  function pts(n) { var s = el('span', 'cp-pts'); s.appendChild(el('strong', null, String(n))); s.appendChild(el('span', null, ' pts')); return s; }

  function status(host, cfg, s) {
    var marked = s.racing.map(function (t) { return t.week.end; }).sort();
    var behind = s.racing.filter(function (t) { return !t.week.complete; }).length;
    var p = el('p', 'cp-status' + (cfg.final ? ' is-final' : ''));
    p.appendChild(el('span', 'cp-status__dot'));
    var nMarked = pitchMarked(s).length;
    if (cfg.final && (nMarked || pitchDone(cfg))) {
      p.appendChild(el('span', null, pitchDone(cfg) ? 'Final results: trading week and pitch.'
        : 'Trading week final. Pitch results are coming in: ' + nMarked + ' of ' + s.racing.length + ' desks marked. This page updates by itself.'));
      host.appendChild(p);
      return;
    }
    p.appendChild(el('span', null, cfg.final ? 'Final standings for the trading week. Pitch results are added here as the judges\u2019 marks come in.'
      : !s.racing.length ? 'Waiting for the first exports from the week.'
      : 'Provisional. ' + (behind ? behind + ' of ' + s.racing.length + ' teams are marked before ' + F.day(cfg.week.to) + '; ' : '') + 'standings settle once every team’s export to ' + F.day(cfg.week.to) + ' is in.'));
    host.appendChild(p);
  }

  // Overall standings. The Trading week, Pitch and Total headings are buttons that
  // re-rank the table by that column; Place follows the chosen ranking.
  var boardSort = 'total';
  function leaderboard(host, cfg, s) {
    var rows = s.overall.filter(function (t) { return t.overall; });
    if (!rows.length) { host.appendChild(el('p', 'cp-empty', 'No team has an account value inside the week yet. The table fills in as each desk’s export arrives.')); return; }
    var by = {
      week: { place: function (t) { return t.place; }, label: 'trading week' },
      pitch: { place: function (t) { return t.pitchPlace; }, label: 'pitch' },
      total: { place: function (t) { return t.overall; }, label: 'total' }
    };
    var key = by[boardSort] ? boardSort : 'total';
    var rank = by[key].place;
    rows = rows.slice().sort(function (a, b) {
      return (rank(a) || 99) - (rank(b) || 99) || a.name.localeCompare(b.name);
    });
    var cols = [
      { label: 'Place', cell: function (t) { return place(rank(t)); } },
      { label: 'Team', cell: team },
      { label: 'Trading week', short: 'Week', sort: 'week', num: true, col: 'cp-col-split', cell: function (t) { return pts(t.weekPts); } },
      { label: 'Pitch', sort: 'pitch', num: true, col: 'cp-col-split', cell: function (t) { return t.pitchPts == null ? el('span', 'cp-muted', 'to come') : pts(t.pitchPts); } },
      { label: 'Total', sort: 'total', num: true, cell: function (t) { var p = pts(t.total); p.classList.add('cp-pts--total'); return p; } }
    ];
    var box = root.BooksUI.table(cols, rows, { caption: 'Standings, ranked by ' + by[key].label, cls: 'cp-table cp-table--board cp-table--' + key });
    var ths = box.querySelectorAll('thead th');
    cols.forEach(function (c, n) {
      if (!c.sort) return;
      var th = ths[n];
      var b = el('button', 'cp-sort');
      b.appendChild(el('span', 'cp-sort__long', c.label));
      if (c.short) b.appendChild(el('span', 'cp-sort__short', c.short));
      b.type = 'button';
      th.textContent = '';
      th.appendChild(b);
      if (c.sort === key) { th.setAttribute('aria-sort', 'ascending'); b.classList.add('is-active'); }
      b.addEventListener('click', function () {
        if (boardSort === c.sort) return;
        boardSort = c.sort;
        host.textContent = '';
        leaderboard(host, cfg, s);
        var again = host.querySelector('.cp-sort.is-active');
        if (again) again.focus();
      });
    });
    host.appendChild(box);
  }

  function weekTable(host, cfg, s) {
    var pct = function (x) { return x == null ? '–' : F.pct(x); };
    var cols = [
      { label: 'Place', cell: function (t) { return place(t.place); } },
      { label: 'Team', cell: team },
      { label: 'Return', num: true, cell: function (t) {
        var c = el('span', 'cp-ret');
        c.appendChild(el('span', 'cp-ret__book ' + F.upDown(t.week.ret), pct(t.week.ret)));
        var b = el('span', 'cp-ret__bench');
        b.appendChild(el('span', 'visually-hidden', ', benchmark '));
        b.appendChild(document.createTextNode(t.week.benchName + ' '));
        b.appendChild(el('span', 'cp-ret__bench-val', pct(t.week.benchRet)));
        c.appendChild(b);
        return c;
      } },
      { label: 'vs benchmark', full: 'Return vs benchmark', num: true, cell: function (t) { return pct(t.week.excess); }, cls: function (t) { return F.upDown(t.week.excess); } },
      { label: 'Info ratio', full: 'Information ratio', num: true, cell: function (t) { return t.week.ir == null ? '–' : F.ratio(t.week.ir); } },
      { label: 'Rel. volatility', full: 'Relative volatility (lower is better)', num: true, cell: function (t) { return t.week.relVol == null ? '–' : t.week.relVol.toFixed(2) + '×'; } },
      { label: 'Score', num: true, cell: function (t) { return t.score.toFixed(1); } },
      { label: 'Points', num: true, cell: function (t) { return pts(t.weekPts); } },
      { label: 'Marked to', num: true, cell: function (t) {
        var c = el('span', null, F.day(t.week.end));
        // Colour alone doesn't say it: the amber date also says so in words for screen readers.
        if (!t.week.complete) c.appendChild(el('span', 'visually-hidden', ', not yet to the last day'));
        return c;
      }, cls: function (t) { return t.week.complete ? '' : 'cp-behind'; } }
    ];
    host.appendChild(root.BooksUI.table(cols, s.racing, { caption: 'Trading week, placed by score' }));
    var waiting = s.teams.filter(function (t) { return !t.week; });
    if (waiting.length) host.appendChild(el('p', 'cp-waiting', 'No account values inside the week yet: ' + waiting.map(function (t) { return t.name; }).join(', ') + '.'));
  }

  // The week's days on the chart: the first point is where the week starts (the value
  // as trading opens on Monday), then each day's close, Monday to Friday.
  var WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function weekDay(d, long) {
    var t = new Date(d + 'T12:00:00Z');
    return (long ? WEEKDAY_LONG : WEEKDAY)[t.getUTCDay()] + ' ' + t.getUTCDate();
  }

  // Each team in the legend is a toggle: hide a line (Manolo's week, say, squeezes
  // the rest together) and the scale fits the lines still shown.
  function weekChart(host, cfg, s) {
    if (!s.racing.length) return;
    var hidden = {};
    var tools = el('div', 'cp-chart-tools');
    var legend = el('ul', 'bk-legend cp-legend');
    legend.setAttribute('aria-label', 'Teams on the chart');
    var showAll = el('button', 'cp-legend__all', 'Show all');
    showAll.type = 'button';
    showAll.hidden = true;
    var box = el('div', 'cp-chart');
    var buttons = [];

    function draw() {
      box.textContent = '';
      var shownTeams = s.racing.filter(function (t) { return !hidden[t.id]; });
      root.BooksUI.perfChart(box, {
        series: shownTeams.map(function (t) { return { id: t.id, label: t.name, color: t.color, emphasis: t.place === 1, points: t.week.cum }; }),
        label: 'Return over the trading week, ' + cfg.week.label + ', for ' + (shownTeams.length === s.racing.length ? 'each team with account values in the week' : shownTeams.map(function (t) { return t.name; }).join(', ')) + '.',
        dayLabel: function (d, long) {
          if (d < cfg.week.from) return long ? 'Start of trading, ' + weekDay(cfg.week.from, true) + ' ' + F.day(cfg.week.from, true).replace(/^\d+\s*/, '') : 'Open';
          return long ? 'Close, ' + weekDay(d, true) + ' ' + F.day(d, true).replace(/^\d+\s*/, '') : weekDay(d);
        }
      });
      buttons.forEach(function (b) { b.setAttribute('aria-pressed', hidden[b.dataset.id] ? 'false' : 'true'); });
      showAll.hidden = !Object.keys(hidden).some(function (k) { return hidden[k]; });
    }

    s.racing.forEach(function (t) {
      var li = el('li');
      var b = el('button', 'cp-legend__btn');
      b.type = 'button';
      b.dataset.id = t.id;
      b.title = 'Show or hide ' + t.name;
      var k = el('span', 'bk-legend__key' + (t.place === 1 ? ' is-main' : '')); k.style.background = t.color;
      b.appendChild(k);
      b.appendChild(el('span', 'cp-legend__name', t.name));
      b.appendChild(el('strong', F.upDown(t.week.ret), F.pct(t.week.ret)));
      b.addEventListener('click', function () {
        var visible = s.racing.filter(function (x) { return !hidden[x.id]; }).length;
        if (!hidden[t.id] && visible === 1) return; // keep at least one line on the chart
        hidden[t.id] = !hidden[t.id];
        draw();
      });
      buttons.push(b);
      li.appendChild(b);
      legend.appendChild(li);
    });
    showAll.addEventListener('click', function () { hidden = {}; draw(); });

    tools.appendChild(legend);
    host.appendChild(tools);
    var hint = el('p', 'cp-chart-hint', 'Select a team to hide or show its line. ');
    hint.appendChild(showAll);
    host.appendChild(hint);
    host.appendChild(box);
    draw();
  }

  // The stock pitch: each desk's combined marks from all the judges, placed, with the
  // pitch points that place earns. Desks still to be marked are listed underneath.
  function pitchTable(host, cfg, s) {
    var M = cfg.pitchMarks || {};
    var done = s.teams.filter(function (t) { return t.pitchPlace; }).sort(function (a, b) { return a.pitchPlace - b.pitchPlace; });
    var waiting = s.teams.filter(function (t) { return !t.pitchPlace && t.week; });
    if (!done.length) {
      host.appendChild(el('p', 'cp-empty', 'The pitch standings fill in here as the judges\u2019 marks come in, from ' + cfg.pitchDay.label + '.'));
      return;
    }
    var cols = [
      { label: 'Place', cell: function (t) { return place(t.pitchPlace); } },
      { label: 'Team', cell: team },
      { label: 'Judges\u2019 marks', full: 'Judges\u2019 marks, added up across the judges', num: true, cell: function (t) { return M[t.id] ? String(M[t.id].total) : '–'; } },
      { label: 'Pitch points', num: true, cell: function (t) { return pts(t.pitchPts); } }
    ];
    if (!done.some(function (t) { return M[t.id]; })) cols.splice(2, 1);
    host.appendChild(root.BooksUI.table(cols, done, { caption: 'Stock pitch, placed by the judges\u2019 marks', cls: 'cp-table cp-table--board' }));
    if (waiting.length && !pitchDone(cfg)) host.appendChild(el('p', 'cp-waiting', 'Still to be marked: ' + waiting.map(function (t) { return t.name; }).join(', ') + '.'));
  }

  // The winners, once the pitch is final: the top three overall.
  function podium(host, cfg, s) {
    var top = s.overall.filter(function (t) { return t.overall && t.overall <= 3; });
    if (!top.length) return;
    var box = el('section', 'cp-podium');
    box.setAttribute('aria-labelledby', 'cp-podium-title');
    var h = el('h2', 'cp-podium__title', 'Winners'); h.id = 'cp-podium-title';
    box.appendChild(h);
    var ol = el('ol', 'cp-podium__list');
    top.forEach(function (t) {
      var li = el('li', 'cp-podium__item cp-podium__item--' + t.overall);
      li.appendChild(el('span', 'cp-podium__place', ordinal(t.overall)));
      li.appendChild(el('span', 'cp-podium__name', t.name));
      li.appendChild(el('span', 'cp-podium__desk', t.desk));
      var p = pts(t.total); p.classList.add('cp-podium__pts');
      li.appendChild(p);
      ol.appendChild(li);
    });
    box.appendChild(ol);
    host.appendChild(box);
  }

  function page(main) {
    var hostStatus = main.querySelector('[data-cp-status]');
    var hostWinners = main.querySelector('[data-cp-winners]');
    var hostBoard = main.querySelector('[data-cp-board]');
    var hostPitch = main.querySelector('[data-cp-pitch]');
    var hostChart = main.querySelector('[data-cp-chart]');
    var hostWeek = main.querySelector('[data-cp-week]');
    var hosts = [hostStatus, hostWinners, hostBoard, hostPitch, hostChart, hostWeek].filter(Boolean);
    var lastCfg = null, timer = null, polling = null;

    function render(got) {
      var cfg = got.cfg;
      lastCfg = JSON.stringify([cfg.pitchMarks, cfg.pitch, cfg.pitchFinal, cfg.final, cfg.reveal, cfg.weekRevealAt]);
      hosts.forEach(function (h) { h.textContent = ''; });
      if (!weekShown(cfg)) {
        var held = el('div', 'cp-held');
        held.appendChild(el('p', 'cp-held__title', 'Results are sealed until ' + (cfg.weekRevealLabel || 'the pitch')));
        held.appendChild(el('p', 'cp-held__text', 'The trading-week results are published at ' + (cfg.weekRevealLabel || cfg.pitchDay.label) + ', and the pitch results follow live as the judges mark each desk. This page updates by itself.'));
        hostBoard.appendChild(held);
        if (hostPitch) hostPitch.appendChild(el('p', 'cp-empty', 'The pitch standings appear here with the results.'));
        hostWeek.appendChild(el('p', 'cp-empty', 'Each team\u2019s week is shown here with the results.'));
        // Open by itself at the reveal if the page is left open.
        var at = weekAt(cfg), wait = at ? at - Date.now() : -1;
        if (wait > 0 && wait < 864e5 && !timer) timer = setTimeout(function () { refresh(); }, wait + 1500);
        return;
      }
      if (PREVIEW && !cfg.reveal && !(weekAt(cfg) && Date.now() >= weekAt(cfg))) hostStatus.appendChild(el('p', 'cp-preview', 'Preview: these results are hidden from everyone else until ' + (cfg.weekRevealLabel || 'they are revealed') + '.'));
      status(hostStatus, cfg, got.s);
      if (hostWinners && pitchDone(cfg)) podium(hostWinners, cfg, got.s);
      leaderboard(hostBoard, cfg, got.s);

      weekChart(hostChart, cfg, got.s);
      if (got.s.racing.length) weekTable(hostWeek, cfg, got.s);
      else hostWeek.appendChild(el('p', 'cp-empty', 'Each team\u2019s week appears here once its export covers ' + cfg.week.label + '.'));
      // While the pitch results are coming in, check for new marks every 30 seconds.
      if (!pitchDone(cfg) && !polling) polling = setInterval(poll, 30000);
      if (pitchDone(cfg) && polling) { clearInterval(polling); polling = null; }
    }
    function refresh() {
      return load().then(render).catch(function (e) {
        console.error(e);
        if (!lastCfg) hostBoard.textContent = 'Couldn\u2019t load the standings. Refresh to try again.';
      });
    }
    function poll() {
      if (document.hidden) return;
      getJSON('books/data/competition.json?t=' + Date.now()).then(function (cfg) {
        if (!cfg) return;
        var now = JSON.stringify([cfg.pitchMarks, cfg.pitch, cfg.pitchFinal, cfg.final, cfg.reveal, cfg.weekRevealAt]);
        if (now !== lastCfg) refresh();
      }).catch(function () {});
    }
    refresh();
  }

  // The banner on The Floor: the top three, kept current with the same data.
  function banner(box) {
    var list = box.querySelector('[data-cpb-top]');
    load().then(function (got) {
      var top = got.s.overall.filter(function (t) { return t.overall; }).slice(0, 3);
      list.textContent = '';
      if (!weekShown(got.cfg)) {
        list.appendChild(el('li', 'cpb-wait', 'Trading-week results at ' + (got.cfg.weekRevealLabel || got.cfg.pitchDay.label) + ', then the pitch results live. Every book\u2019s performance follows ' + (got.cfg.revealLabel || 'after the pitch') + '.'));
        var sh = box.querySelector('[data-cpb-state]');
        if (sh) sh.textContent = 'Results sealed';
        var cta = box.querySelector('.cpb__cta');
        if (cta && cta.firstChild) cta.firstChild.textContent = 'About the competition ';
        return;
      }
      if (!top.length) { list.appendChild(el('li', 'cpb-wait', 'Standings fill in as the exports arrive')); return; }
      top.forEach(function (t) {
        var li = el('li');
        li.appendChild(place(t.overall));
        var k = el('span', 'bk-swatch'); k.style.background = t.color; li.appendChild(k);
        li.appendChild(el('span', 'cpb-name', t.name));
        li.appendChild(pts(t.total));
        list.appendChild(li);
      });
      var st = box.querySelector('[data-cpb-state]');
      if (st) st.textContent = pitchDone(got.cfg) ? 'Winners' : pitchMarked(got.s).length ? 'Pitch results coming in' : got.cfg.final ? 'Trading week final' : 'Provisional standings';
      box.classList.toggle('is-final', !!got.cfg.final);
    }).catch(function () { list.textContent = ''; });
  }

  root.BooksComp = { week: week, standings: standings, load: load };

  var main = document.querySelector('[data-comp-page]');
  if (main) page(main);
  var box = document.querySelector('[data-comp-banner]');
  if (box) banner(box);
})(window);
