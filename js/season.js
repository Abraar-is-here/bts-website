/* ===========================================================================
   season.js: the Christmas theme, on from 1 December until 23:59 on
   31 December (UK time; the UK is on GMT then, so the end is midnight UTC).
   A switch in the corner turns it off or back on; the choice is kept in this
   browser. It only appears while the season is running.

   Loaded in <head>, before anything paints, so the page never flashes blue
   and the aurora (js/aurora.js) reads the seasonal colours when it starts.
   The colours live in styles/season.css (built by scripts/season_css.py).

   ?season=xmas turns it on and ?season=off turns it off, to check either look.
   ========================================================================== */
(function () {
  'use strict';
  var START = Date.UTC(2026, 11, 1);   // 1 Dec 2026, 00:00
  var END = Date.UTC(2027, 0, 1);      // 1 Jan 2027, 00:00: the theme's last minute is 23:59 on 31 December
  var SNOW = true;                     // a few slow flakes behind the content
  var KEY = 'bts-christmas-theme';     // 'off' once a visitor switches it off

  function pref() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  var q = /[?&]season=(\w+)/.exec(location.search);
  var now = Date.now();
  var season = q ? q[1] === 'xmas' : now >= START && now < END;
  var on = q ? q[1] === 'xmas' : season && pref() !== 'off';

  // The switch: shown all season, whichever way it is set. Changing it reloads the
  // page, so the aurora starts again in the right colours.
  if (season) document.addEventListener('DOMContentLoaded', function () {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'season-toggle';
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M12 2v20M4.2 6.5l15.6 11M4.2 17.5l15.6-11M9.5 3.5L12 6l2.5-2.5M9.5 20.5L12 18l2.5 2.5M3 9.6l3.3.9-.9 3.3M21 14.4l-3.3-.9.9-3.3M3 14.4l3.3-.9-.9-3.3M21 9.6l-3.3.9.9 3.3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      + '<span>Christmas theme</span><span class="season-toggle__state">' + (on ? 'On' : 'Off') + '</span>';
    b.addEventListener('click', function () {
      try { if (on) localStorage.setItem(KEY, 'off'); else localStorage.removeItem(KEY); } catch (e) {}
      var u = location.href.replace(/([?&])season=\w+&?/, '$1').replace(/[?&]$/, '');
      if (u === location.href) location.reload(); else location.href = u;
    });
    document.body.appendChild(b);
  });

  if (!on) return;
  // The page's path, so overrides of a page's own styles apply to that page only
  // (styles/season.css). /about and /about/index.html both read as /about/.
  var path = location.pathname.replace(/index\.html$/, '');
  if (!/\/$/.test(path) && !/\.[a-z]+$/i.test(path)) path += '/';
  document.documentElement.setAttribute('data-season-page', path);
  document.documentElement.classList.add('season-xmas');

  // Snow: drawn into the aurora layer, so it sits behind every word on the page.
  // Off for reduced motion, paused while the tab is hidden.
  if (!SNOW || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.addEventListener('DOMContentLoaded', function () {
    var host = document.querySelector('.aurora');
    if (!host) return;
    var c = document.createElement('canvas');
    c.className = 'season-snow';
    c.setAttribute('aria-hidden', 'true');
    host.appendChild(c);
    var ctx = c.getContext('2d');
    if (!ctx) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var w = 0, h = 0, flakes = [], last = 0, raf = 0;

    function size() {
      // Phones fire resize as the address bar slides; only redraw when the size really changes.
      if (c.clientWidth === w && c.clientHeight === h) return;
      w = c.clientWidth; h = c.clientHeight;
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var want = Math.round(Math.min(48, Math.max(18, w * h / 26000)));
      while (flakes.length < want) flakes.push(flake(true));
      flakes.length = want;
    }
    function flake(anywhere) {
      var r = 0.6 + Math.random() * 1.6;
      return {
        x: Math.random() * w, y: anywhere ? Math.random() * h : -4,
        r: r, a: 0.18 + Math.random() * 0.32,
        vy: 10 + r * 9 + Math.random() * 6,       // px a second: bigger flakes fall a little faster
        sway: 6 + Math.random() * 14, phase: Math.random() * 6.28, f: 0.3 + Math.random() * 0.5
      };
    }
    function frame(t) {
      var dt = Math.min(0.05, last ? (t - last) / 1000 : 0);
      last = t;
      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < flakes.length; i++) {
        var p = flakes[i];
        p.y += p.vy * dt;
        p.phase += p.f * dt;
        if (p.y > h + 4) { flakes[i] = p = flake(false); }
        ctx.globalAlpha = p.a;
        ctx.beginPath();
        ctx.arc(p.x + Math.sin(p.phase) * p.sway, p.y, p.r, 0, 6.283);
        ctx.fillStyle = '#fbf3ea';
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    }
    function play() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }
    function pause() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }
    size();
    window.addEventListener('resize', size);
    // Fade in rather than pop: the snow arrives once per page, so it can take a moment.
    c.style.opacity = '0';
    c.style.transition = 'opacity 1200ms ease-out';
    requestAnimationFrame(function () { requestAnimationFrame(function () { c.style.opacity = '1'; }); });
    document.addEventListener('visibilitychange', function () { if (document.hidden) pause(); else play(); });
    play();
  });
})();
