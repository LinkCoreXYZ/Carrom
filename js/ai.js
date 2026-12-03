/* Carrom - computer opponent. Builds candidate shots (pocket geometry), plays each one out on a copy
   of the board with the real physics, then picks by difficulty. Runs in small chunks so the UI stays smooth. */
(function (root) {
  'use strict';
  var E = root.Engine;

  var LEVELS = {
    easy:   { sims: 10, mult: [1],            xs: 1, angErr: 0.075, pwErr: 0.25, top: 4, shuffle: true },
    medium: { sims: 26, mult: [1, 1.15],      xs: 1, angErr: 0.026, pwErr: 0.10, top: 2, shuffle: false },
    hard:   { sims: 54, mult: [0.9, 1, 1.12], xs: 2, angErr: 0.013, pwErr: 0.045, top: 1, shuffle: false }
  };

  var now = function () { return (root.performance || Date).now(); };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var gauss = function () { return (Math.random() + Math.random() + Math.random() - 1.5) / 0.75; };

  // Travel model matching the engine: deceleration a(v) = 700 + 0.8 v  =>  D(v) = v/k - (a/k^2) ln(1 + k v / a)
  var FA = 700, FK = 0.8;
  function distForSpeed(v) { return v / FK - (FA / (FK * FK)) * Math.log(1 + FK * v / FA); }
  function speedForDist(d) {
    var lo = 0, hi = 9000;
    for (var i = 0; i < 28; i++) { var mid = (lo + hi) / 2; if (distForSpeed(mid) < d) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }

  function segDist(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    var t = l2 ? clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1) : 0;
    var cx = x1 + dx * t, cy = y1 + dy * t;
    return Math.hypot(px - cx, py - cy);
  }

  function pathClear(w, x1, y1, x2, y2, ignore, minDist) {
    for (var i = 0; i < w.bodies.length; i++) {
      var b = w.bodies[i];
      if (b === ignore || b.kind === 'striker') continue;
      if (segDist(b.x, b.y, x1, y1, x2, y2) < minDist) return false;
    }
    return true;
  }

  function candidates(st, w, lv) {
    var pl = st.players[st.turn], col = pl.color;
    var by = E.baselineY(pl.side), S = E.S, R = E.STRIKER_R, CR = E.COIN_R;
    var free = st.rules === 'freestyle';
    var targets = w.bodies.filter(function (b) { return b.kind !== 'striker' && (free || b.kind === col || b.kind === 'queen'); });
    var xs = [];
    for (var x = E.BASE_MIN; x <= E.BASE_MAX; x += 24) xs.push(x);
    xs = xs.filter(function (px) { return !E.strikerBlocked(w, px, by); });
    var list = [];

    targets.forEach(function (t) {
      E.POCKETS.forEach(function (p) {
        var dx = p[0] - t.x, dy = p[1] - t.y, d2 = Math.hypot(dx, dy);
        if (d2 < 1) return;
        dx /= d2; dy /= d2;
        if (!pathClear(w, t.x, t.y, p[0], p[1], t, CR * 2 - 1)) return;
        var gx = t.x - dx * (t.r + R), gy = t.y - dy * (t.r + R);
        if (gx < R || gx > S - R || gy < R || gy > S - R) return;
        var opts = [];
        xs.forEach(function (px) {
          var sx = gx - px, sy = gy - by, d1 = Math.hypot(sx, sy);
          if (d1 < 1) return;
          var ux = sx / d1, uy = sy / d1, cut = ux * dx + uy * dy;
          if (cut < 0.3) return;
          if (!pathClear(w, px, by, gx, gy, t, R + CR - 1)) return;
          opts.push({ x: px, cut: cut, d1: d1, ux: ux, uy: uy });
        });
        opts.sort(function (a, b) { return b.cut - a.cut; });
        opts.slice(0, lv.xs).forEach(function (o) {
          var vc = speedForDist(Math.max(d2 - 8, 10));          // coin speed needed to roll into the pocket
          var vs = vc / (1.425 * Math.max(o.cut, 0.3));        // striker speed at impact (mass 3 vs 1, e=0.9)
          var v1 = speedForDist(distForSpeed(vs) + o.d1);      // launch speed that still has vs left after d1
          var base = (v1 - 180) / (2300 - 180);
          var h = o.cut - d2 / 2000 - o.d1 / 4000 + (t.kind === 'queen' ? 0.05 : 0) + (free ? E.FREE[t.kind] / 400 : 0);
          lv.mult.forEach(function (m) {
            list.push({ x: o.x, angle: Math.atan2(o.uy, o.ux), power: clamp(base * m, 0.14, 1), h: h });
          });
        });
      });
    });

    // exploratory shots: aim at random coins (breaks the opening / returned-coin clumps)
    var explore = [];
    var coins = w.bodies.filter(function (b) { return b.kind !== 'striker'; });
    for (var k = 0; k < 5 && coins.length; k++) {
      var px2 = xs.length ? xs[Math.floor(Math.random() * xs.length)] : S / 2;
      var tg = coins[Math.floor(Math.random() * coins.length)];
      explore.push({ x: px2, angle: Math.atan2(tg.y - by, tg.x - px2), power: 0.45 + Math.random() * 0.5, h: -1, explore: true });
    }
    return { shots: list, explore: explore };
  }

  function simulate(st, w, c) {
    var by = E.baselineY(st.players[st.turn].side);
    var cw = E.clone(w);
    var s = E.addBody(cw, 'striker', c.x, by);
    E.fire(s, c.angle, c.power);
    var ev = [], n = 0;
    while (E.isMoving(cw) && n < 2200) { E.step(cw, ev); n++; }
    var moved = 0;
    cw.bodies.forEach(function (b) {
      for (var i = 0; i < w.bodies.length; i++) {
        var o = w.bodies[i];
        if (o.id === b.id) { if (Math.hypot(o.x - b.x, o.y - b.y) > 6) moved++; break; }
      }
    });
    return {
      kinds: ev.filter(function (e) { return e.t === 'pocket'; }).map(function (e) { return e.b.kind; }),
      moved: moved
    };
  }

  function score(st, sim) {
    var kinds = sim.kinds;
    if (st.rules === 'freestyle') {
      var pts = 0, bad = false;
      kinds.forEach(function (k) { if (k === 'striker') bad = true; else pts += E.FREE[k]; });
      if (bad) return -45;
      return pts * 0.5 + (pts > 0 ? 6 : 0) + Math.min(sim.moved, 8) * 0.25 + Math.random() * 0.3;
    }
    var col = st.players[st.turn].color, opp = col === 'white' ? 'black' : 'white';
    var own = 0, op = 0, q = false, foul = false;
    kinds.forEach(function (k) {
      if (k === 'striker') foul = true; else if (k === col) own++; else if (k === opp) op++; else if (k === 'queen') q = true;
    });
    var pending = st.queen.status === 'pending';
    if (foul) return -40 - 4 * op;
    // the last coin of a colour can't go down before the queen is won (it would just be returned)
    var queenOpen = st.queen.status !== 'scored';
    if (queenOpen && !(q && own > 0)) {
      if (st.pocketed[col] + own >= 9) own = Math.max(0, 8 - st.pocketed[col]);
      if (st.pocketed[opp] + op >= 9) op = Math.max(0, 8 - st.pocketed[opp]);
    }
    var s = own * 10 - op * 8;
    if (q) s += own > 0 ? 20 : 9;
    if (pending) s += own > 0 ? 18 : -12;
    if (own > 0) s += 3;
    s += Math.min(sim.moved, 8) * 0.25;          // small reward for opening the board up
    return s + Math.random() * 0.3;
  }

  var token = 0;

  var AI = {
    cancel: function () { token++; },
    choose: function (st, w, cb) {
      var my = ++token;
      var lv = LEVELS[st.difficulty] || LEVELS.medium;
      var cand = candidates(st, w, lv);
      var list = cand.shots;
      if (lv.shuffle) list.sort(function () { return Math.random() - 0.5; });
      else list.sort(function (a, b) { return b.h - a.h; });
      var nEx = Math.min(cand.explore.length, lv.shuffle ? 2 : 3);
      list = list.slice(0, lv.sims - nEx).concat(cand.explore.slice(0, nEx));
      var results = [], i = 0;

      function finish() {
        if (my !== token) return;
        var pl = st.players[st.turn], by = E.baselineY(pl.side), pick;
        if (!results.length) {
          pick = { c: { x: E.S / 2, angle: pl.side === 'bottom' ? -Math.PI / 2 : Math.PI / 2, power: 0.6 }, s: 0 };
        } else {
          results.sort(function (a, b) { return b.s - a.s; });
          var top = results.slice(0, lv.top);
          pick = top[Math.floor(Math.random() * top.length)];
        }
        var c = pick.c;
        cb({
          x: c.x, y: by,
          angle: c.angle + gauss() * lv.angErr,
          power: clamp(c.power * (1 + gauss() * 0.5 * lv.pwErr), 0.12, 1),
          expected: pick.s
        });
      }

      function chunk() {
        if (my !== token) return;
        var t0 = now();
        while (i < list.length && now() - t0 < 12) {
          results.push({ c: list[i], s: score(st, simulate(st, w, list[i])) });
          i++;
        }
        if (i < list.length) setTimeout(chunk, 0); else finish();
      }
      setTimeout(chunk, 0);
    }
  };

  root.AI = AI;
})(typeof window !== 'undefined' ? window : globalThis);
