/* Carrom - game controller: turn flow, input, computer turns, autosave, statistics. */
(function (root) {
  'use strict';
  var E = root.Engine, R = root.Render, A = root.AI, Snd = root.Sound, St = root.Store;
  var S = E.S;

  var canvas = null, hooks = {};
  var st = null, world = null, setupCfg = null;
  var phase = 'idle';          // idle | place | ai | aiMove | aiAim | moving | resolving | over
  var paused = false, running = false, last = 0, acc = 0, raf = 0;
  var strikerX = S / 2, strikerY = 0;
  var rot = 0, rotTarget = 0;
  var timer = null, fx = [], shotPocketed = [], settleT = 0, moveT = 0;
  var aim = { on: false, angle: 0, power: 0, trace: null, guide: true };
  var drag = null, plan = null, tween = null, hold = 0, token = 0, blockedToastAt = 0;

  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var nowMs = function () { return (root.performance || Date).now(); };
  var settings = function () { return St.getSettings(); };
  var flipped = function () { return Math.abs(rotTarget - Math.PI) < 0.1; };
  var curPlayer = function () { return st.players[st.turn]; };

  /* ---------- setup / lifecycle ---------- */

  function init(c, h) {
    canvas = c; hooks = h || {};
    R.init(canvas);
    canvas.addEventListener('pointerdown', pDown);
    canvas.addEventListener('pointermove', pMove);
    canvas.addEventListener('pointerup', pUp);
    canvas.addEventListener('pointercancel', pCancel);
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
    setupCfg = { mode: setup.mode, difficulty: setup.difficulty, color: setup.color };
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
    setupCfg = g.setup || { mode: r.st.mode, difficulty: r.st.difficulty, color: r.st.players[0].color };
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
    plan = null; tween = null;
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
    aim.on = false;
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

    if (res.over) {
      phase = 'resolving';
      emitHud();
      schedule(1.0, endGame);
    } else {
      phase = 'resolving';
      emitHud();
      schedule(res.msgs.length ? 1.0 : 0.35, function () { beginTurn(!res.cont && st.mode !== 'practice'); });
    }
  }

  function endGame() {
    phase = 'over';
    St.clearGame();
    var win = false, practice = st.mode === 'practice', best = false;
    var human = st.mode === 'cpu' ? st.players[0] : null;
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
        else { s.losses++; s.streak = 0; }
      } else {
        s.twoPlayerGames++;
      }
    });
    Snd.play(practice || win || st.mode === 'two' ? 'win' : 'lose');
    Snd.vibrate(practice || win ? [30, 50, 30, 50, 60] : [80]);

    var lines = [];
    var res = { mode: st.mode, win: win, winner: st.winner, winnerName: winnerName, points: st.points, lines: lines, best: best, difficulty: st.difficulty };
    if (practice) {
      res.title = 'Board cleared!';
      res.sub = st.points + (st.points === 1 ? ' shot' : ' shots') + (st.penalty ? ' (incl. ' + st.penalty + ' penalty)' : '');
      lines.push(['Shots taken', st.shots]);
      if (st.penalty) lines.push(['Foul penalty', '+' + st.penalty]);
      lines.push(['Your score', st.points + ' (lower is better)']);
      lines.push(['Best', St.getStats().practiceBest]);
    } else {
      res.title = st.mode === 'cpu' ? (win ? 'You win!' : 'Computer wins') : winnerName + ' wins!';
      res.sub = '+' + st.points + ' point' + (st.points === 1 ? '' : 's') + ' this board';
      st.players.forEach(function (p) { lines.push([p.name + ' (' + p.color + ')', (9 - st.pocketed[p.color]) + ' coins left']); });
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
      emitStriker();
      if (k >= 1) {
        phase = 'aiAim'; hold = 0.55;
        aim.on = true; aim.angle = plan.angle; aim.power = plan.power;
        updateTrace();
      }
    } else if (phase === 'aiAim') {
      hold -= dt;
      if (hold <= 0) { var pl = plan; plan = null; fire(pl.angle, pl.power); }
    }
    // drop finished pocket animations
    if (fx.length) { var n = nowMs(); fx = fx.filter(function (f) { return n - f.t0 < 340; }); }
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
      aim: aim.on ? { on: true, angle: aim.angle, power: aim.power, trace: aim.trace, guide: aim.guide } : null,
      fx: fx, now: nowMs(),
      off: phase === 'moving' ? acc : 0,                       // draw between physics steps for smooth motion
      hint: phase === 'place' && !drag && !paused
    });
  }

  /* ---------- input ---------- */

  function canAim() {
    return !paused && phase === 'place' && st && !curPlayer().ai && Math.abs(rot - rotTarget) < 0.06;
  }

  var GRAB = 64;                 // how close a touch must start to the striker to drag it sideways
  var lastBlocked = false;

  function pDown(e) {
    if (!canAim()) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    var p = R.toWorld(e.clientX, e.clientY);
    var near = Math.abs(p.y - strikerY) < GRAB && Math.abs(p.x - strikerX) < GRAB;
    drag = { id: e.pointerId, x0: p.x, y0: p.y, sx0: strikerX, mode: near ? 'pending' : 'aim' };
    aim.on = false;
  }

  function pMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var p = R.toWorld(e.clientX, e.clientY);
    if (drag.mode === 'pending') {
      var mx = p.x - drag.x0, my = p.y - drag.y0;
      if (Math.hypot(mx, my) < 9) return;
      drag.mode = Math.abs(mx) > Math.abs(my) * 1.1 ? 'move' : 'aim';   // sideways = slide, otherwise = pull back
    }
    if (drag.mode === 'move') { setStrikerX(drag.sx0 + (p.x - drag.x0)); return; }
    var vx = drag.x0 - p.x, vy = drag.y0 - p.y, L = Math.hypot(vx, vy);
    if (L < 7) { aim.on = false; aim.power = 0; return; }
    aim.angle = Math.atan2(vy, vx);
    aim.power = clamp((L - 8) / 190, 0, 1);
    aim.on = true;
    updateTrace();
  }

  function pUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var mode = drag.mode;
    drag = null;
    if (mode === 'move') { emitHud(); return; }
    if (aim.on && aim.power > 0.04 && canAim()) {
      if (E.strikerBlocked(world, strikerX, strikerY)) {
        aim.on = false;
        if (hooks.onToast && nowMs() - blockedToastAt > 800) { blockedToastAt = nowMs(); hooks.onToast('Striker is blocked \u2014 slide it to a free spot', 'bad'); }
        Snd.play('foul');
        return;
      }
      fire(aim.angle, aim.power);
    } else aim.on = false;
  }

  function pCancel() { drag = null; aim.on = false; }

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
  function emitStriker() { if (hooks.onStriker) hooks.onStriker(strikerNorm()); }

  /* ---------- HUD ---------- */

  function hud() {
    if (!st) return null;
    var out = { mode: st.mode, difficulty: st.difficulty, phase: phase, cards: [], status: '', canMove: false, norm: strikerNorm(), turnName: curPlayer().name };
    if (st.mode === 'practice') {
      var left = world.bodies.filter(function (b) { return b.kind !== 'striker'; }).length;
      out.cards = [{ practice: 'shots', value: st.shots, extra: st.penalty, active: false }, { practice: 'left', value: left, active: true }];
    } else {
      var mk = function (i) {
        var p = st.players[i];
        return { name: p.name, short: st.mode === 'cpu' ? (p.ai ? 'CPU' : 'YOU') : 'P' + (i + 1), color: p.color, left: 9 - st.pocketed[p.color], total: 9, queen: st.queen.owner === i ? st.queen.status : '', active: st.turn === i && !st.over };
      };
      var bottom = (st.mode === 'two' && rotTarget > 1) ? 1 : 0;
      out.cards = [mk(1 - bottom), mk(bottom)];
    }
    var pl = curPlayer();
    out.canMove = phase === 'place';
    if (phase === 'place') {
      var blocked = E.strikerBlocked(world, strikerX, strikerY);
      out.status = blocked ? 'Striker is blocked \u2014 slide it to a free spot'
        : (st.mode === 'two' ? pl.name + ' \u2014 slide the striker, pull back to shoot'
          : st.mode === 'cpu' ? 'Your turn \u2014 slide the striker, pull back to shoot'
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
