/* Carrom - game controller: turn flow, touch/mouse input, computer turns, autosave, statistics. */
(function (root) {
  'use strict';
  var E = root.Engine, R = root.Render, A = root.AI, Snd = root.Sound, St = root.Store;
  var S = E.S;

  var canvas = null, surface = null, hooks = {};
  var st = null, world = null, setupCfg = null;
  var phase = 'idle';          // idle | place | ai | aiMove | aiAim | moving | resolving | over
  var paused = false, running = false, last = 0, acc = 0, raf = 0;
  var strikerX = S / 2, strikerY = 0, lastBlocked = false;
  var rot = 0, rotTarget = 0;
  var timer = null, fx = [], shotPocketed = [], settleT = 0, moveT = 0;
  var aim = { on: false, angle: 0, power: 0, trace: null, guide: true };
  var drag = null, plan = null, tween = null, hold = 0, token = 0, toastAt = 0;

  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var nowMs = function () { return (root.performance || Date).now(); };
  var settings = function () { return St.getSettings(); };
  var flipped = function () { return Math.abs(rotTarget - Math.PI) < 0.1; };
  var curPlayer = function () { return st.players[st.turn]; };
  var cap = function (s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; };

  /* ---------- setup / lifecycle ---------- */

  function init(c, h) {
    canvas = c; hooks = h || {};
    R.init(canvas);
    // the whole play area is the touch surface, so a drag can start (or carry on) outside the small board
    surface = (canvas.closest && canvas.closest('#play')) || canvas;
    surface.addEventListener('pointerdown', pDown);
    surface.addEventListener('pointermove', pMove);
    surface.addEventListener('pointerup', pUp);
    surface.addEventListener('pointercancel', pCancel);
    surface.addEventListener('lostpointercapture', pCancel);
    surface.addEventListener('contextmenu', function (e) { e.preventDefault(); });   // long-press must not open a menu
    root.addEventListener('keydown', onKey);
  }

  function resetRuntime() {
    token++;
    A.cancel();
    timer = null; fx = []; shotPocketed = []; settleT = 0; moveT = 0;
    aim.on = false; drag = null; plan = null; tween = null; paused = false;
  }

  function start(setup) {
    resetRuntime();
    setupCfg = { mode: setup.mode, rules: setup.rules || 'classic', difficulty: setup.difficulty, color: setup.color };
    st = E.newState(setupCfg);
    world = E.newWorld();
    strikerX = S / 2;
    rot = rotTarget = 0;
    beginTurn(false);
    startLoop();
    if (hooks.onStart) hooks.onStart();
  }

  function loadSaved() {
    var g = St.loadGame();
    if (!g || !g.data) return false;
    var r = E.restore(g.data);
    if (!r || r.st.over) return false;
    resetRuntime();
    r.st.rules = r.st.rules || 'classic';          // games saved by older versions are Classic
    if (!r.st.score) r.st.score = [0, 0];
    setupCfg = g.setup || { mode: r.st.mode, difficulty: r.st.difficulty, color: r.st.players[0].color };
    setupCfg.rules = setupCfg.rules || r.st.rules;
    st = r.st; world = r.world;
    strikerX = clamp(g.strikerX || S / 2, E.BASE_MIN, E.BASE_MAX);
    var f = settings().flip && st.mode === 'two' && curPlayer().side === 'top';
    rot = rotTarget = f ? Math.PI : 0;
    beginTurn(false);
    startLoop();
    if (hooks.onStart) hooks.onStart();
    return true;
  }

  function restart() { if (setupCfg) start(setupCfg); }

  function quit() {
    resetRuntime();
    phase = 'idle';
    stopLoop();
  }

  function pause() { if (phase === 'idle' || phase === 'over') return; paused = true; drag = null; aim.on = false; }
  function resume() { paused = false; last = nowMs(); }
  function isPlaying() { return phase !== 'idle' && phase !== 'over'; }
  function isPaused() { return paused; }

  function startLoop() {
    if (running) return;
    running = true; last = nowMs(); acc = 0;
    raf = root.requestAnimationFrame(frame);
  }
  function stopLoop() { running = false; if (raf) root.cancelAnimationFrame(raf); raf = 0; }

  /* ---------- turn flow ---------- */

  function beginTurn(announce) {
    var pl = curPlayer();
    strikerY = E.baselineY(pl.side);
    strikerX = clamp(strikerX, E.BASE_MIN, E.BASE_MAX);
    rotTarget = (st.mode === 'two' && settings().flip && pl.side === 'top') ? Math.PI : 0;
    aim.on = false; aim.guide = settings().aimGuide;
    aim.angle = pl.side === 'bottom' ? -Math.PI / 2 : Math.PI / 2;
    aim.power = 0.5;
    plan = null; tween = null; drag = null;
    if (!pl.ai && E.strikerBlocked(world, strikerX, strikerY)) {      // start from the nearest free spot
      for (var d = 8; d <= E.BASE_MAX - E.BASE_MIN; d += 8) {
        var c1 = strikerX + d, c2 = strikerX - d;
        if (c1 <= E.BASE_MAX && !E.strikerBlocked(world, c1, strikerY)) { strikerX = c1; break; }
        if (c2 >= E.BASE_MIN && !E.strikerBlocked(world, c2, strikerY)) { strikerX = c2; break; }
      }
    }
    lastBlocked = E.strikerBlocked(world, strikerX, strikerY);
    save();
    if (pl.ai) {
      phase = 'ai';
      var my = token;
      A.choose(st, world, function (p) { if (my === token && phase === 'ai') plan = p; });
    } else {
      phase = 'place';
    }
    if (announce && hooks.onTurn) hooks.onTurn(pl, st);
    emitHud();
  }

  function save() {
    if (!st || st.over) return;
    St.saveGame({ setup: setupCfg, data: E.serialize(st, world), strikerX: strikerX, t: Date.now() });
  }

  function fire(angle, power) {
    aim.on = false; drag = null;
    var b = E.addBody(world, 'striker', strikerX, strikerY);
    E.fire(b, angle, power);
    st.shots++;
    shotPocketed = []; settleT = 0; moveT = 0;
    phase = 'moving';
    Snd.play('strike', power);
    Snd.vibrate(12);
    emitHud();
  }

  function finishShot() {
    var i = world.bodies.findIndex(function (b) { return b.kind === 'striker'; });
    if (i >= 0) world.bodies.splice(i, 1);
    var shooter = st.turn, human = !st.players[shooter].ai;
    var res = E.resolve(st, world, shotPocketed);

    St.updateStats(function (s) {
      var counts = st.mode === 'cpu' ? human : true;
      if (counts) {
        s.shots++; s.coins += res.ownKept; if (res.queenScored) s.queens++;
        if (res.foul) s.fouls++;
      }
    });

    if (res.msgs.length) {
      var kind = res.foul ? 'bad' : (res.msgs.some(function (m) { return m.k === 'good'; }) ? 'good' : (res.msgs[0].k || 'info'));
      if (hooks.onToast) hooks.onToast(res.msgs.map(function (m) { return m.text; }).join(' · '), kind);
      Snd.play(res.foul ? 'foul' : (kind === 'good' ? 'good' : 'tick'));
      if (res.foul) Snd.vibrate([40, 40, 40]);
    }

    phase = 'resolving';
    emitHud();
    if (res.over) schedule(1.0, endGame);
    else schedule(res.msgs.length ? 1.0 : 0.35, function () { beginTurn(!res.cont && st.mode !== 'practice'); });
  }

  function endGame() {
    phase = 'over';
    St.clearGame();
    var practice = st.mode === 'practice', free = st.rules === 'freestyle';
    var draw = !practice && st.winner < 0, win = false, best = false;
    var winnerName = st.players[st.winner] ? st.players[st.winner].name : '';
    St.updateStats(function (s) {
      if (practice) {
        s.practiceGames++;
        if (s.practiceBest == null || st.points < s.practiceBest) { if (s.practiceBest != null) best = true; s.practiceBest = st.points; }
      } else if (st.mode === 'cpu') {
        s.games++;
        s.cpuGames[st.difficulty]++;
        win = st.winner === 0;
        if (win) { s.wins++; s.streak++; s.cpuWins[st.difficulty]++; if (s.streak > s.bestStreak) s.bestStreak = s.streak; }
        else if (!draw) { s.losses++; s.streak = 0; }
      } else {
        s.twoPlayerGames++;
      }
    });
    Snd.play(practice || win || draw || st.mode === 'two' ? 'win' : 'lose');
    Snd.vibrate(practice || win ? [30, 50, 30, 50, 60] : [80]);

    var lines = [];
    var res = { mode: st.mode, rules: st.rules, win: win, draw: draw, winner: st.winner, winnerName: winnerName, points: st.points, lines: lines, best: best, difficulty: st.difficulty };
    if (practice) {
      res.title = 'Board cleared!';
      res.sub = st.points + (st.points === 1 ? ' shot' : ' shots') + (st.penalty ? ' (incl. ' + st.penalty + ' penalty)' : '');
      lines.push(['Shots taken', st.shots]);
      if (st.penalty) lines.push(['Foul penalty', '+' + st.penalty]);
      lines.push(['Your score', st.points + ' (lower is better)']);
      lines.push(['Best', St.getStats().practiceBest]);
    } else if (free) {
      res.title = draw ? 'It’s a draw' : (st.mode === 'cpu' ? (win ? 'You win!' : 'Computer wins') : winnerName + ' wins!');
      res.sub = st.points + ' points';
      st.players.forEach(function (p, i) { lines.push([p.name, st.score[i] + ' pts']); });
      lines.push(['Shots taken', st.shots]);
    } else {
      res.title = st.mode === 'cpu' ? (win ? 'You win!' : 'Computer wins') : winnerName + ' wins!';
      res.sub = '+' + st.points + ' point' + (st.points === 1 ? '' : 's') + ' this board';
      st.players.forEach(function (p) { lines.push([p.name + ' (' + p.color + ')', st.pocketed[p.color] + '/9 pocketed']); });
      var qo = st.queen.status === 'scored' ? st.players[st.queen.owner].name : '—';
      lines.push(['Queen', qo]);
      lines.push(['Shots taken', st.shots]);
    }
    emitHud();
    if (hooks.onOver) hooks.onOver(res);
  }

  function schedule(sec, fn) { timer = { t: sec, fn: fn }; }

  /* ---------- main loop ---------- */

  function frame(t) {
    if (!running) return;
    var dt = Math.min(0.05, Math.max(0, (t - last) / 1000));
    last = t;
    if (!paused) update(dt);
    var rd = rotTarget - rot;
    if (Math.abs(rd) > 0.002) rot += rd * Math.min(1, dt * 9); else rot = rotTarget;
    render();
    raf = root.requestAnimationFrame(frame);
  }

  function update(dt) {
    if (timer) {
      timer.t -= dt;
      if (timer.t <= 0) { var f = timer.fn; timer = null; f(); }
    }
    var i;
    if (phase === 'moving') {
      acc += dt;
      var ev = [], steps = 0;
      ev.hits = true;
      while (acc >= E.DT && steps < 40) { E.step(world, ev); acc -= E.DT; steps++; }
      for (i = 0; i < ev.length; i++) {
        var e = ev[i];
        if (e.t === 'pocket') {
          shotPocketed.push(e.b);
          fx.push({ kind: e.b.kind, x: e.x, y: e.y, p: e.p, t0: nowMs() });
          Snd.play('pocket');
          Snd.vibrate(e.b.kind === 'striker' ? 0 : 18);
        } else if (e.t === 'hit') Snd.play('hit', e.v);
        else Snd.play('wall', e.v);
      }
      moveT += dt;
      if (!E.isMoving(world)) { settleT += dt; if (settleT > 0.3) finishShot(); } else settleT = 0;
      if (moveT > 16) { E.stopAll(world); }
    } else if (phase === 'ai') {
      if (plan) { tween = { from: strikerX, to: plan.x, t: 0 }; phase = 'aiMove'; }
    } else if (phase === 'aiMove') {
      tween.t += dt / 0.55;
      var k = Math.min(1, tween.t), e2 = k * k * (3 - 2 * k);
      strikerX = tween.from + (tween.to - tween.from) * e2;
      if (k >= 1) {
        phase = 'aiAim'; hold = 0.55;
        aim.on = true; aim.angle = plan.angle; aim.power = plan.power;
        updateTrace();
      }
    } else if (phase === 'aiAim') {
      hold -= dt;
      if (hold <= 0) { var pl = plan; plan = null; fire(pl.angle, pl.power); }
    }
    if (fx.length) { var n = nowMs(); fx = fx.filter(function (f) { return n - f.t0 < 400; }); }
  }

  function updateTrace() {
    aim.trace = E.trace(world, strikerX, strikerY, Math.cos(aim.angle), Math.sin(aim.angle));
  }

  function showStriker() { return phase === 'place' || phase === 'ai' || phase === 'aiMove' || phase === 'aiAim'; }

  function render() {
    if (!world) return;
    R.draw({
      world: world, rot: rot,
      striker: showStriker() ? { x: strikerX, y: strikerY } : null,
      blocked: phase === 'place' && E.strikerBlocked(world, strikerX, strikerY),
      aim: aim.on ? { on: true, angle: aim.angle, power: aim.power, trace: aim.trace, guide: aim.guide, label: !!(drag && drag.mode === 'aim') } : null,
      held: !!(drag && (drag.mode === 'slide' || drag.mode === 'pending')),
      fx: fx, now: nowMs(),
      off: phase === 'moving' ? acc : 0,                       // draw between physics steps for smooth motion
      hint: phase === 'place' && !drag && !paused
    });
  }

  /* ---------- touch / mouse input ----------
     - Touch near the striker, or anywhere on your baseline strip, slides it sideways (it follows your finger).
     - A pull that starts on the striker is decided after ~10px: sideways = slide, otherwise = aim.
     - Anywhere else: pull back like a slingshot. Distance is measured in screen pixels so it feels the same
       on every phone; the shot direction is the opposite of the pull. */

  var GRAB = 84, BAND = 58;              // board units around the striker / half height of the baseline strip
  var AIM_SHOW_PX = 8, FIRE_MIN_PX = 22, PULL_MIN_PX = 14;

  function canAim() {
    return !paused && phase === 'place' && st && !curPlayer().ai && Math.abs(rot - rotTarget) < 0.06;
  }

  function pullMaxPx() {
    var r = canvas.getBoundingClientRect();
    return clamp(r.width * 0.30, 90, 160);
  }

  function pDown(e) {
    if (e.target && e.target.closest && e.target.closest('#slider-row')) return;    // the slider handles itself
    if (!canAim()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (drag) return;                                                // ignore a second finger
    e.preventDefault();
    try { surface.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    var p = R.toWorld(e.clientX, e.clientY);
    var dy = Math.abs(p.y - strikerY);
    var near = dy < GRAB && Math.abs(p.x - strikerX) < GRAB;
    var inBand = dy < BAND && p.x > E.BASE_MIN - 40 && p.x < E.BASE_MAX + 40;
    drag = { id: e.pointerId, x0: p.x, y0: p.y, cx0: e.clientX, cy0: e.clientY, sx0: strikerX,
             mode: near ? 'pending' : (inBand ? 'slide' : 'aim'), hist: [], L: 0 };
    aim.on = false;
    if (drag.mode === 'slide') { setStrikerX(p.x); drag.sx0 = strikerX; Snd.vibrate(5); }
    else if (drag.mode === 'pending') Snd.vibrate(4);
  }

  function pMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var p = R.toWorld(e.clientX, e.clientY);
    var px = e.clientX - drag.cx0, py = e.clientY - drag.cy0, Lp = Math.hypot(px, py);

    if (drag.mode === 'pending') {
      if (Lp < 10) return;
      drag.mode = Math.abs(px) > Math.abs(py) * 1.3 ? 'slide' : 'aim';
      drag.sx0 = strikerX; drag.x0 = p.x; drag.y0 = p.y;
      if (drag.mode === 'aim') { drag.cx0 = e.clientX - px; drag.cy0 = e.clientY - py; }
    }
    if (drag.mode === 'slide') { setStrikerX(drag.sx0 + (p.x - drag.x0)); return; }

    var vx = drag.x0 - p.x, vy = drag.y0 - p.y;
    if (Lp < AIM_SHOW_PX) { aim.on = false; drag.L = Lp; return; }
    aim.angle = Math.atan2(vy, vx);
    aim.power = clamp((Lp - PULL_MIN_PX) / (pullMaxPx() - PULL_MIN_PX), 0, 1);
    aim.on = true;
    drag.L = Lp;
    updateTrace();
    drag.hist.push({ t: nowMs(), angle: aim.angle, power: aim.power, L: Lp });
    if (drag.hist.length > 10) drag.hist.shift();
  }

  function pUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag; drag = null;
    if (d.mode !== 'aim') { emitHud(); return; }                     // a slide or a plain tap: nothing to shoot
    var h = d.hist;
    if (!aim.on || !h.length || !canAim()) { aim.on = false; return; }
    // a finger "rolls" as it lifts: aim with the last steady reading, power from the final one
    var last = h[h.length - 1], steady = last, tUp = nowMs();
    for (var i = h.length - 1; i >= 0; i--) { if (tUp - h[i].t >= 45) { steady = h[i]; break; } }
    aim.on = false;
    if (last.L < FIRE_MIN_PX) {
      if (hooks.onToast && nowMs() - toastAt > 900) { toastAt = nowMs(); hooks.onToast('Pull back further to shoot', 'info'); }
      return;
    }
    if (E.strikerBlocked(world, strikerX, strikerY)) {
      if (hooks.onToast && nowMs() - toastAt > 900) { toastAt = nowMs(); hooks.onToast('Striker is blocked — slide it to a free spot', 'bad'); }
      Snd.play('foul');
      return;
    }
    fire(steady.angle, last.power);
  }

  function pCancel(e) {
    if (e && drag && e.pointerId !== drag.id) return;
    if (!drag) return;
    drag = null; aim.on = false;
  }

  function onKey(e) {
    if (!canAim() || e.target && /INPUT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range') return;
    var k = e.key, used = true, dir = flipped() ? -1 : 1;
    if (k === 'ArrowLeft') { setStrikerX(strikerX - 12 * dir); }
    else if (k === 'ArrowRight') { setStrikerX(strikerX + 12 * dir); }
    else if (k === 'a' || k === 'A') { aim.angle -= 0.02 * dir; aim.on = true; }
    else if (k === 'd' || k === 'D') { aim.angle += 0.02 * dir; aim.on = true; }
    else if (k === 'w' || k === 'W' || k === 'ArrowUp') { aim.power = clamp(aim.power + 0.05, 0.05, 1); aim.on = true; }
    else if (k === 's' || k === 'S' || k === 'ArrowDown') { aim.power = clamp(aim.power - 0.05, 0.05, 1); aim.on = true; }
    else if (k === ' ' || k === 'Enter') {
      if (aim.on && !E.strikerBlocked(world, strikerX, strikerY)) fire(aim.angle, aim.power);
      else if (aim.on && hooks.onToast) hooks.onToast('Striker is blocked — slide it to a free spot', 'bad');
    } else used = false;
    if (used) { e.preventDefault(); if (aim.on) updateTrace(); }
  }

  /* ---------- striker position ---------- */

  function setStrikerX(x) {
    if (!st || phase !== 'place') return;
    strikerX = clamp(x, E.BASE_MIN, E.BASE_MAX);
    if (aim.on) updateTrace();
    if (hooks.onStriker) hooks.onStriker(strikerNorm());
    var bl = E.strikerBlocked(world, strikerX, strikerY);
    if (bl !== lastBlocked) { lastBlocked = bl; emitHud(); }
  }
  function setStrikerNorm(n) {
    var x = E.BASE_MIN + clamp(n, 0, 1) * (E.BASE_MAX - E.BASE_MIN);
    setStrikerX(flipped() ? E.BASE_MAX + E.BASE_MIN - x : x);
  }
  function strikerNorm() {
    var n = (strikerX - E.BASE_MIN) / (E.BASE_MAX - E.BASE_MIN);
    return flipped() ? 1 - n : n;
  }

  /* ---------- HUD ---------- */

  function titleText() {
    if (st.mode === 'practice') return 'Practice';
    var r = st.rules === 'freestyle' ? 'Freestyle' : 'Classic';
    return r + ' · ' + (st.mode === 'cpu' ? cap(st.difficulty) : '2 Players');
  }

  function hud() {
    if (!st) return null;
    var free = st.rules === 'freestyle';
    var out = { mode: st.mode, rules: st.rules, difficulty: st.difficulty, phase: phase, scores: [], status: '', canMove: false,
                norm: strikerNorm(), turnName: curPlayer().name, title: titleText() };

    if (st.mode === 'practice') {
      var left = world.bodies.filter(function (b) { return b.kind !== 'striker'; }).length;
      out.scores = [
        { name: 'Shots', text: String(st.shots) + (st.penalty ? ' +' + st.penalty : '') },
        { name: 'Coins left', text: String(left) }
      ];
    } else {
      var mk = function (i) {
        var p = st.players[i];
        var name = st.mode === 'cpu' ? (p.ai ? 'CPU' : 'Player') : p.name;
        return {
          name: name, color: free ? '' : p.color,
          text: free ? st.score[i] + ' pts' : st.pocketed[p.color] + '/9',
          queen: (!free && st.queen.owner === i) ? st.queen.status : '',
          active: st.turn === i && !st.over
        };
      };
      out.scores = st.mode === 'cpu' ? [mk(1), mk(0)] : [mk(0), mk(1)];     // CPU first, then Player
    }

    var pl = curPlayer();
    out.canMove = phase === 'place';
    if (phase === 'place') {
      var blocked = E.strikerBlocked(world, strikerX, strikerY);
      out.status = blocked ? 'Striker is blocked — slide it to a free spot'
        : (st.mode === 'two' ? pl.name + ' — slide the striker, pull back to shoot'
          : st.mode === 'cpu' ? 'Your turn — slide the striker, pull back to shoot'
            : 'Slide the striker, pull back anywhere to shoot');
      out.blocked = blocked;
    } else if (phase === 'ai' || phase === 'aiMove' || phase === 'aiAim') out.status = 'Computer is thinking…';
    else if (phase === 'moving') out.status = 'Shot in play…';
    else out.status = '';
    return out;
  }

  function emitHud() { if (hooks.onHud) hooks.onHud(hud()); }

  root.Game = {
    init: init, start: start, loadSaved: loadSaved, restart: restart, quit: quit,
    pause: pause, resume: resume, isPlaying: isPlaying, isPaused: isPaused,
    setStrikerNorm: setStrikerNorm, hud: hud, emitHud: emitHud,
    hasSave: function () { return St.hasGame(); },
    getSetup: function () { return setupCfg; },
    refreshView: function () { R.refreshTheme(); }
  };
})(window);
