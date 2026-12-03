/* Carrom - engine: circle physics + game rules. No DOM access, so it can run headless (AI + tests). */
(function (root) {
  'use strict';

  var S = 740;                       // board playing surface (units)
  var COIN_R = 15.5, STRIKER_R = 20.5;
  var POCKET_R = 29, POCKET_OFF = 12;
  var DT = 1 / 200;                  // fixed physics step
  var WALL_E = 0.76, COIN_E = 0.9;
  var DECEL = 700, DRAG = 0.8, STOP_V = 6;
  var MAX_SPEED = 2300, MIN_SPEED = 180;
  var BASE_OFF = 108, BASE_MIN = 120, BASE_MAX = S - 120;
  var POCKETS = [
    [POCKET_OFF, POCKET_OFF], [S - POCKET_OFF, POCKET_OFF],
    [POCKET_OFF, S - POCKET_OFF], [S - POCKET_OFF, S - POCKET_OFF]
  ];
  var MASS = { white: 1, black: 1, queen: 1, striker: 3 };
  var RAD = { white: COIN_R, black: COIN_R, queen: COIN_R, striker: STRIKER_R };

  /* ---------------- world ---------------- */

  function addBody(w, kind, x, y) {
    var b = { id: w.nextId++, kind: kind, x: x, y: y, vx: 0, vy: 0, r: RAD[kind], m: MASS[kind] };
    w.bodies.push(b);
    return b;
  }

  function newWorld() {
    var w = { bodies: [], nextId: 1, time: 0 };
    var cx = S / 2, cy = S / 2, d = COIN_R * 2 + 1;
    addBody(w, 'queen', cx, cy);
    for (var j = 0; j < 6; j++) {
      var a = -Math.PI / 2 + j * Math.PI / 3;
      var even = j % 2 === 0;
      addBody(w, even ? 'white' : 'black', cx + Math.cos(a) * d, cy + Math.sin(a) * d);
      addBody(w, even ? 'black' : 'white', cx + Math.cos(a) * d * 2, cy + Math.sin(a) * d * 2);
      var a2 = a + Math.PI / 6, r2 = d * Math.sqrt(3);
      addBody(w, even ? 'white' : 'black', cx + Math.cos(a2) * r2, cy + Math.sin(a2) * r2);
    }
    return w;
  }

  function clone(w) {
    var out = { bodies: [], nextId: w.nextId, time: 0 };
    for (var i = 0; i < w.bodies.length; i++) {
      var b = w.bodies[i];
      out.bodies.push({ id: b.id, kind: b.kind, x: b.x, y: b.y, vx: b.vx, vy: b.vy, r: b.r, m: b.m });
    }
    return out;
  }

  function baselineY(side) { return side === 'bottom' ? S - BASE_OFF : BASE_OFF; }

  function strikerBlocked(w, x, y) {
    for (var i = 0; i < w.bodies.length; i++) {
      var b = w.bodies[i];
      if (b.kind === 'striker') continue;
      var dx = b.x - x, dy = b.y - y, rr = b.r + STRIKER_R - 0.5;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
    return false;
  }

  function isMoving(w) {
    for (var i = 0; i < w.bodies.length; i++) if (w.bodies[i].vx !== 0 || w.bodies[i].vy !== 0) return true;
    return false;
  }

  function stopAll(w) { for (var i = 0; i < w.bodies.length; i++) { w.bodies[i].vx = 0; w.bodies[i].vy = 0; } }

  function shotSpeed(power) { return MIN_SPEED + (MAX_SPEED - MIN_SPEED) * Math.max(0, Math.min(1, power)); }

  function fire(body, angle, power) {
    var v = shotSpeed(power);
    body.vx = Math.cos(angle) * v;
    body.vy = Math.sin(angle) * v;
  }

  /* One fixed physics step. ev collects {t:'pocket'} always and {t:'hit'|'wall'} when ev.hits is true. */
  function step(w, ev) {
    var bs = w.bodies, n = bs.length, i, j, b, a, sp, k;

    for (i = 0; i < n; i++) {
      b = bs[i];
      if (b.vx !== 0 || b.vy !== 0) {
        sp = Math.hypot(b.vx, b.vy);
        var ns = sp * Math.exp(-DRAG * DT) - DECEL * DT;
        if (ns <= STOP_V) { b.vx = 0; b.vy = 0; }
        else {
          k = ns / sp; b.vx *= k; b.vy *= k;
          b.x += b.vx * DT; b.y += b.vy * DT;
        }
      }
    }

    // pockets
    var pocketed = false;
    for (i = 0; i < n; i++) {
      b = bs[i];
      for (j = 0; j < 4; j++) {
        var dx = b.x - POCKETS[j][0], dy = b.y - POCKETS[j][1];
        if (dx * dx + dy * dy < POCKET_R * POCKET_R) {
          b.out = true; pocketed = true;
          if (ev) ev.push({ t: 'pocket', b: b, p: j, x: b.x, y: b.y });
          break;
        }
      }
    }
    if (pocketed) {
      for (i = bs.length - 1; i >= 0; i--) if (bs[i].out) bs.splice(i, 1);
      n = bs.length;
    }

    // walls
    var hits = ev && ev.hits;
    for (i = 0; i < n; i++) {
      b = bs[i];
      if (b.x < b.r) { b.x = b.r; if (b.vx < 0) { if (hits) ev.push({ t: 'wall', v: -b.vx }); b.vx = -b.vx * WALL_E; } }
      else if (b.x > S - b.r) { b.x = S - b.r; if (b.vx > 0) { if (hits) ev.push({ t: 'wall', v: b.vx }); b.vx = -b.vx * WALL_E; } }
      if (b.y < b.r) { b.y = b.r; if (b.vy < 0) { if (hits) ev.push({ t: 'wall', v: -b.vy }); b.vy = -b.vy * WALL_E; } }
      else if (b.y > S - b.r) { b.y = S - b.r; if (b.vy > 0) { if (hits) ev.push({ t: 'wall', v: b.vy }); b.vy = -b.vy * WALL_E; } }
    }

    // coin / coin collisions
    for (i = 0; i < n; i++) {
      a = bs[i];
      for (j = i + 1; j < n; j++) {
        b = bs[j];
        var ddx = b.x - a.x, ddy = b.y - a.y, rr = a.r + b.r;
        var d2 = ddx * ddx + ddy * ddy;
        if (d2 >= rr * rr) continue;
        var dist = Math.sqrt(d2) || 0.0001;
        var nx = ddx / dist, ny = ddy / dist;
        var ima = 1 / a.m, imb = 1 / b.m, tot = ima + imb, pen = rr - dist;
        a.x -= nx * pen * ima / tot; a.y -= ny * pen * ima / tot;
        b.x += nx * pen * imb / tot; b.y += ny * pen * imb / tot;
        var vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (vn > 0) {
          var imp = (1 + COIN_E) * vn / tot;
          a.vx -= imp * ima * nx; a.vy -= imp * ima * ny;
          b.vx += imp * imb * nx; b.vy += imp * imb * ny;
          if (hits && vn > 40) ev.push({ t: 'hit', v: vn });
        }
      }
    }
    w.time += DT;
  }

  /* Cast the striker along (dx,dy) and report what it touches first (used for the aim guide + AI). */
  function trace(w, x, y, dx, dy, maxLen) {
    var best = maxLen || 1500, hit = null, kind = 'none', t, i;
    if (dx > 1e-6) { t = (S - STRIKER_R - x) / dx; if (t >= 0 && t < best) { best = t; kind = 'wall'; } }
    if (dx < -1e-6) { t = (STRIKER_R - x) / dx; if (t >= 0 && t < best) { best = t; kind = 'wall'; } }
    if (dy > 1e-6) { t = (S - STRIKER_R - y) / dy; if (t >= 0 && t < best) { best = t; kind = 'wall'; } }
    if (dy < -1e-6) { t = (STRIKER_R - y) / dy; if (t >= 0 && t < best) { best = t; kind = 'wall'; } }
    for (i = 0; i < w.bodies.length; i++) {
      var b = w.bodies[i];
      if (b.kind === 'striker') continue;
      var ox = b.x - x, oy = b.y - y, R = b.r + STRIKER_R;
      var proj = ox * dx + oy * dy;
      if (proj <= 0) continue;
      var perp2 = ox * ox + oy * oy - proj * proj;
      if (perp2 >= R * R) continue;
      t = proj - Math.sqrt(R * R - perp2);
      if (t >= 0 && t < best) { best = t; hit = b; kind = 'coin'; }
    }
    return { x: x + dx * best, y: y + dy * best, t: best, hit: hit, kind: kind };
  }

  /* Nearest free spot around (px,py) for putting a coin back on the board. */
  function freeSpot(w, px, py, r) {
    function ok(x, y) {
      for (var i = 0; i < w.bodies.length; i++) {
        var b = w.bodies[i], dx = b.x - x, dy = b.y - y, rr = b.r + r + 0.5;
        if (dx * dx + dy * dy < rr * rr) return false;
      }
      return true;
    }
    if (ok(px, py)) return { x: px, y: py };
    for (var ring = 1; ring <= 14; ring++) {
      var rad = ring * (r * 2 + 1), cnt = 6 * ring;
      for (var k = 0; k < cnt; k++) {
        var a = (Math.PI * 2 * k) / cnt + ring * 0.37;
        var x = px + Math.cos(a) * rad, y = py + Math.sin(a) * rad;
        if (x > r && x < S - r && y > r && y < S - r && ok(x, y)) return { x: x, y: y };
      }
    }
    return { x: px, y: py };
  }

  /* ---------------- rules ---------------- */

  // Freestyle values: any coin can be pocketed by anyone.
  var FREE = { white: 20, black: 10, queen: 50 };
  var FREE_WIN = 160;                // more than half of the 320 points on the board wins on the spot

  function newState(setup) {
    var mode = setup.mode || 'cpu', players, turn = 0;
    var rules = setup.rules === 'freestyle' ? 'freestyle' : 'classic';
    if (mode === 'cpu') {
      var hc = (rules === 'classic' && setup.color === 'black') ? 'black' : 'white';
      players = [
        { name: 'You', color: hc, side: 'bottom', ai: false },
        { name: 'Computer', color: hc === 'white' ? 'black' : 'white', side: 'top', ai: true }
      ];
      turn = hc === 'white' ? 0 : 1;           // classic: white breaks; freestyle: you break
    } else if (mode === 'two') {
      players = [
        { name: 'Player 1', color: 'white', side: 'bottom', ai: false },
        { name: 'Player 2', color: 'black', side: 'top', ai: false }
      ];
    } else {
      mode = 'practice';
      players = [{ name: 'You', color: 'white', side: 'bottom', ai: false }];
    }
    return {
      mode: mode, rules: mode === 'practice' ? 'practice' : rules, score: [0, 0],
      difficulty: setup.difficulty || 'medium', players: players, turn: turn,
      queen: { status: 'board', owner: -1 },        // board | pending | scored
      pocketed: { white: 0, black: 0, queen: 0 },
      shots: 0, penalty: 0, over: false, winner: -1, points: 0
    };
  }

  function spot(w, kind) {
    var p = freeSpot(w, S / 2, S / 2, COIN_R);
    addBody(w, kind, p.x, p.y);
  }

  /* Apply the outcome of one finished shot. `pocketed` is a list of bodies (with .kind). */
  function resolve(st, w, pocketed) {
    var out = { foul: false, cont: false, msgs: [], ownKept: 0, queenScored: false, over: false };
    var kinds = pocketed.map(function (b) { return b.kind; });
    var foul = kinds.indexOf('striker') >= 0;
    out.foul = foul;

    function count(k) { return kinds.filter(function (x) { return x === k; }).length; }

    if (st.mode === 'practice') {
      var coinsDown = 0;
      kinds.forEach(function (k) {
        if (k === 'striker') return;
        coinsDown++;
        if (k === 'queen') { st.pocketed.queen = 1; out.queenScored = true; } else st.pocketed[k]++;
      });
      out.ownKept = coinsDown;
      if (foul) { st.penalty += 2; out.msgs.push({ text: 'Foul! Striker pocketed (+2 shots)', k: 'bad' }); }
      if (coinsDown && !foul) out.msgs.push({ text: coinsDown === 1 ? 'Pocketed!' : coinsDown + ' coins pocketed!', k: 'good' });
      var left = w.bodies.filter(function (b) { return b.kind !== 'striker'; }).length;
      if (left === 0) { st.over = true; st.winner = 0; st.points = st.shots + st.penalty; out.over = true; }
      out.cont = true;
      return out;
    }

    if (st.rules === 'freestyle') return resolveFreestyle(st, w, pocketed, out);

    var me = st.turn, col = st.players[me].color, opp = col === 'white' ? 'black' : 'white';
    var ownN = count(col), oppN = count(opp), queenDown = kinds.indexOf('queen') >= 0;

    // 1) queen waiting for its cover shot
    if (st.queen.status === 'pending') {
      if (!foul && ownN > 0) {
        st.queen.status = 'scored'; st.pocketed.queen = 1; out.queenScored = true;
        out.msgs.push({ text: 'Queen covered! +3', k: 'good' });
      } else {
        st.queen = { status: 'board', owner: -1 };
        spot(w, 'queen');
        out.msgs.push({ text: 'Queen not covered — back to the centre', k: 'bad' });
      }
    }

    // 2) queen pocketed this shot
    if (queenDown) {
      if (foul) {
        spot(w, 'queen');
        out.msgs.push({ text: 'Queen returned (foul)', k: 'bad' });
      } else if (ownN > 0) {
        st.queen = { status: 'scored', owner: me }; st.pocketed.queen = 1; out.queenScored = true;
        out.msgs.push({ text: 'Queen pocketed and covered! +3', k: 'good' });
      } else {
        st.queen = { status: 'pending', owner: me };
        out.cont = true;
        out.msgs.push({ text: 'Queen down! Pocket one of your coins to cover it', k: 'good' });
      }
    }

    // 3) coins
    var ownKept = ownN;
    if (foul) {
      for (var i = 0; i < ownN; i++) spot(w, col);
      ownKept = 0;
    }
    st.pocketed[col] += ownKept;
    st.pocketed[opp] += oppN;
    if (oppN > 0 && !foul) out.msgs.push({ text: oppN === 1 ? 'Opponent’s coin pocketed — it counts for them' : oppN + ' opponent coins pocketed', k: 'info' });

    // last coin can't go before the queen is won
    [col, opp].forEach(function (c) {
      if (st.pocketed[c] >= 9 && st.queen.status !== 'scored') {
        st.pocketed[c] = 8; spot(w, c);
        if (c === col && ownKept > 0) ownKept--;
        out.msgs.push({ text: 'Win the queen first — last coin returned', k: 'bad' });
      }
    });

    // 4) foul penalty
    if (foul) {
      if (st.pocketed[col] > 0) {
        st.pocketed[col]--; spot(w, col);
        out.msgs.unshift({ text: 'Foul! Striker pocketed — one coin returned', k: 'bad' });
      } else {
        out.msgs.unshift({ text: 'Foul! Striker pocketed', k: 'bad' });
      }
    }

    out.ownKept = ownKept;
    out.cont = out.cont || (!foul && ownKept > 0);
    if (foul) out.cont = false;

    // 5) board finished?
    var wc = st.pocketed.white >= 9, bc = st.pocketed.black >= 9;
    if (wc || bc) {
      var winCol = (wc && bc) ? col : (wc ? 'white' : 'black');
      var loseCol = winCol === 'white' ? 'black' : 'white';
      var winner = 0;
      st.players.forEach(function (p, idx) { if (p.color === winCol) winner = idx; });
      st.points = (9 - st.pocketed[loseCol]) + ((st.queen.status === 'scored' && st.queen.owner === winner) ? 3 : 0);
      if (st.points < 1) st.points = 1;
      st.over = true; st.winner = winner; out.over = true; out.cont = false;
    }

    if (!out.cont && !out.over) {
      if (st.queen.status === 'pending') { st.queen = { status: 'board', owner: -1 }; spot(w, 'queen'); }
      st.turn = 1 - st.turn;
    }
    return out;
  }

  /* Freestyle: pocket any coin (white 20, black 10, queen 50). No queen cover. First past 160 points,
     or the higher score once the board is clear, wins. A foul returns that shot's coins and costs 10 points. */
  function resolveFreestyle(st, w, pocketed, out) {
    var me = st.turn;
    var coins = pocketed.filter(function (b) { return b.kind !== 'striker'; });
    if (out.foul) {
      coins.forEach(function (b) { spot(w, b.kind); });
      var lost = Math.min(10, st.score[me]);
      st.score[me] -= lost;
      out.msgs.push({ text: 'Foul! Striker pocketed' + (coins.length ? ' \u2014 coins returned' : '') + (lost ? ' (\u221210)' : ''), k: 'bad' });
    } else if (coins.length) {
      var gain = 0, queen = false;
      coins.forEach(function (b) {
        gain += FREE[b.kind];
        if (b.kind === 'queen') { st.pocketed.queen = 1; queen = true; } else st.pocketed[b.kind]++;
      });
      st.score[me] += gain;
      out.ownKept = coins.length; out.queenScored = queen; out.cont = true;
      out.msgs.push({ text: '+' + gain + (queen ? ' \u2014 Queen!' : ''), k: 'good' });
    }
    var left = w.bodies.filter(function (b) { return b.kind !== 'striker'; }).length;
    var a = st.score[0], b2 = st.score[1] || 0;
    if (a > FREE_WIN || b2 > FREE_WIN || left === 0) {
      st.over = true; out.over = true; out.cont = false;
      st.winner = a > b2 ? 0 : (b2 > a ? 1 : -1);
      st.points = Math.max(a, b2);
    }
    if (!out.cont && !out.over) st.turn = 1 - st.turn;
    return out;
  }

  /* ---------------- save / restore ---------------- */

  function serialize(st, w) {
    return {
      v: 1,
      st: JSON.parse(JSON.stringify(st)),
      nextId: w.nextId,
      bodies: w.bodies.filter(function (b) { return b.kind !== 'striker'; })
        .map(function (b) { return [b.id, b.kind, Math.round(b.x * 100) / 100, Math.round(b.y * 100) / 100]; })
    };
  }

  function restore(data) {
    if (!data || !data.st || !Array.isArray(data.bodies)) return null;
    var w = { bodies: [], nextId: data.nextId || 100, time: 0 };
    for (var i = 0; i < data.bodies.length; i++) {
      var r = data.bodies[i];
      if (!RAD[r[1]] || r[1] === 'striker' || !isFinite(r[2]) || !isFinite(r[3])) return null;
      var b = addBody(w, r[1], r[2], r[3]);
      b.id = r[0];
    }
    return { st: data.st, world: w };
  }

  root.Engine = {
    S: S, COIN_R: COIN_R, STRIKER_R: STRIKER_R, POCKET_R: POCKET_R, POCKETS: POCKETS, DT: DT,
    BASE_OFF: BASE_OFF, BASE_MIN: BASE_MIN, BASE_MAX: BASE_MAX,
    newWorld: newWorld, addBody: addBody, clone: clone, baselineY: baselineY,
    strikerBlocked: strikerBlocked, isMoving: isMoving, stopAll: stopAll, fire: fire, shotSpeed: shotSpeed,
    step: step, trace: trace, freeSpot: freeSpot,
    FREE: FREE, FREE_WIN: FREE_WIN, newState: newState, resolve: resolve, serialize: serialize, restore: restore
  };
})(typeof window !== 'undefined' ? window : globalThis);
