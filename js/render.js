/* Carrom - renderer: draws the board (cached), coins, striker, aim guide and pocket animations on a canvas. */
(function (root) {
  'use strict';
  var E = root.Engine;
  var S = E.S, FRAME = 46, TOTAL = S + FRAME * 2;

  var canvas = null, ctx = null, stat = null;
  var dpr = 1, scale = 1, cssSize = 0;
  var T = {};                       // theme colours (read from CSS variables)
  var rotNow = 0;

  function cssVar(n, d) {
    var v = '';
    try { v = getComputedStyle(root.document.documentElement).getPropertyValue(n).trim(); } catch (e) { /* ignore */ }
    return v || d;
  }

  function refreshTheme() {
    T = {
      frame1: cssVar('--b-frame1', '#8a5a2e'), frame2: cssVar('--b-frame2', '#5c3817'),
      surface: cssVar('--b-surface', '#ecd3a0'), line: cssVar('--b-line', '#5a3b1e'),
      pocket: cssVar('--b-pocket', '#1b120b'), accent: cssVar('--accent', '#c0502a'),
      white: cssVar('--c-white', '#f6efe0'), whiteEdge: cssVar('--c-white-edge', '#b9a77d'),
      black: cssVar('--c-black', '#2a2a30'), blackEdge: cssVar('--c-black-edge', '#0b0b0d'),
      queen: cssVar('--c-queen', '#d6334a'), queenEdge: cssVar('--c-queen-edge', '#8f1a2d')
    };
    if (canvas) buildStatic();
  }

  function init(c) {
    canvas = c; ctx = c.getContext('2d');
    refreshTheme();
  }

  function resize(size) {
    if (!canvas) return;
    dpr = Math.min(root.devicePixelRatio || 1, 2.5);
    cssSize = size;
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    scale = canvas.width / TOTAL;
    buildStatic();
  }

  function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function buildStatic() {
    if (!canvas || !canvas.width) return;
    stat = root.document.createElement('canvas');
    stat.width = canvas.width; stat.height = canvas.height;
    var g = stat.getContext('2d');
    g.setTransform(scale, 0, 0, scale, 0, 0);

    // wooden frame
    var gr = g.createLinearGradient(0, 0, TOTAL, TOTAL);
    gr.addColorStop(0, T.frame1); gr.addColorStop(1, T.frame2);
    rr(g, 0, 0, TOTAL, TOTAL, 30); g.fillStyle = gr; g.fill();
    g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,0.20)'; rr(g, 3, 3, TOTAL - 6, TOTAL - 6, 28); g.stroke();
    g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(FRAME - 5, FRAME - 5, S + 10, S + 10);

    // playing surface
    g.fillStyle = T.surface; g.fillRect(FRAME, FRAME, S, S);
    var vg = g.createRadialGradient(TOTAL / 2, TOTAL / 2, S * 0.25, TOTAL / 2, TOTAL / 2, S * 0.78);
    vg.addColorStop(0, 'rgba(255,255,255,0.10)'); vg.addColorStop(1, 'rgba(0,0,0,0.10)');
    g.fillStyle = vg; g.fillRect(FRAME, FRAME, S, S);

    g.save();
    g.translate(FRAME, FRAME);
    g.strokeStyle = T.line; g.fillStyle = T.line; g.lineWidth = 2.2; g.globalAlpha = 0.8;

    // inner border + corner dots
    g.strokeRect(62, 62, S - 124, S - 124);
    g.globalAlpha = 0.9; g.fillStyle = T.accent;
    [[62, 62], [S - 62, 62], [62, S - 62], [S - 62, S - 62]].forEach(function (p) {
      g.beginPath(); g.arc(p[0], p[1], 11, 0, 7); g.fill();
    });

    // baselines
    g.globalAlpha = 0.8; g.strokeStyle = T.line;
    [E.BASE_OFF, S - E.BASE_OFF].forEach(function (y) {
      rr(g, E.BASE_MIN - 24, y - 24, E.BASE_MAX - E.BASE_MIN + 48, 48, 24); g.stroke();
      g.fillStyle = T.accent; g.globalAlpha = 0.9;
      [E.BASE_MIN, E.BASE_MAX].forEach(function (x) { g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); });
      g.globalAlpha = 0.8;
    });

    // centre rings
    g.strokeStyle = T.line;
    g.beginPath(); g.arc(S / 2, S / 2, 104, 0, 7); g.stroke();
    g.beginPath(); g.arc(S / 2, S / 2, 46, 0, 7); g.stroke();
    g.fillStyle = T.accent; g.globalAlpha = 0.9;
    g.beginPath(); g.arc(S / 2, S / 2, 9, 0, 7); g.fill();
    g.globalAlpha = 0.8;
    for (var a = 0; a < 8; a++) {
      var an = a * Math.PI / 4 + Math.PI / 8;
      g.beginPath();
      g.moveTo(S / 2 + Math.cos(an) * 56, S / 2 + Math.sin(an) * 56);
      g.lineTo(S / 2 + Math.cos(an) * 96, S / 2 + Math.sin(an) * 96);
      g.stroke();
    }

    // corner arrows
    [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(function (c) {
      function P(x, y) { return [c[0] ? S - x : x, c[1] ? S - y : y]; }
      var p1 = P(92, 92), p2 = P(176, 176), l1 = P(150, 182), l2 = P(182, 150);
      g.beginPath(); g.moveTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.stroke();
      g.beginPath(); g.moveTo(l1[0], l1[1]); g.lineTo(p2[0], p2[1]); g.lineTo(l2[0], l2[1]); g.stroke();
    });
    g.restore();

    // pockets
    g.save();
    g.translate(FRAME, FRAME);
    E.POCKETS.forEach(function (p) {
      var rg = g.createRadialGradient(p[0], p[1], 2, p[0], p[1], E.POCKET_R + 4);
      rg.addColorStop(0, '#000'); rg.addColorStop(0.75, T.pocket); rg.addColorStop(1, T.pocket);
      g.beginPath(); g.arc(p[0], p[1], E.POCKET_R + 3, 0, 7); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fill();
      g.beginPath(); g.arc(p[0], p[1], E.POCKET_R, 0, 7); g.fillStyle = rg; g.fill();
      g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,255,255,0.16)'; g.stroke();
    });
    g.restore();
  }

  /* ---- coins ---- */

  function drawBody(k, x, y, r, alpha) {
    var c = ctx;
    c.save();
    c.globalAlpha = alpha == null ? 1 : alpha;
    // shadow
    c.beginPath(); c.arc(x + 1.6, y + 3, r, 0, 7); c.fillStyle = 'rgba(0,0,0,0.28)'; c.fill();

    var base, edge, ring;
    if (k === 'white') { base = T.white; edge = T.whiteEdge; ring = 'rgba(120,100,60,0.45)'; }
    else if (k === 'black') { base = T.black; edge = T.blackEdge; ring = 'rgba(255,255,255,0.22)'; }
    else if (k === 'queen') { base = T.queen; edge = T.queenEdge; ring = 'rgba(255,255,255,0.35)'; }
    else { base = 'rgba(255,255,255,0.9)'; edge = T.accent; ring = T.accent; }

    if (k === 'striker') {
      var sg = c.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
      sg.addColorStop(0, 'rgba(255,255,255,0.98)'); sg.addColorStop(1, 'rgba(235,235,240,0.9)');
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = sg; c.fill();
      c.lineWidth = 3; c.strokeStyle = T.accent; c.stroke();
      c.beginPath(); c.arc(x, y, r * 0.58, 0, 7); c.lineWidth = 2; c.strokeStyle = T.accent; c.globalAlpha = (alpha == null ? 1 : alpha) * 0.7; c.stroke();
      c.beginPath(); c.arc(x, y, r * 0.16, 0, 7); c.fillStyle = T.accent; c.fill();
    } else {
      var rg = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
      rg.addColorStop(0, lighten(base, k === 'black' ? 0.28 : 0.12)); rg.addColorStop(1, base);
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = rg; c.fill();
      c.lineWidth = 1.8; c.strokeStyle = edge; c.stroke();
      c.beginPath(); c.arc(x, y, r * 0.66, 0, 7); c.lineWidth = 1.3; c.strokeStyle = ring; c.stroke();
      c.beginPath(); c.arc(x, y, r * 0.3, 0, 7); c.stroke();
    }
    c.restore();
  }

  function lighten(col, amt) {
    var m = /^#([0-9a-f]{6})$/i.exec(col);
    if (!m) return col;
    var n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    function f(v) { return Math.min(255, Math.round(v + (255 - v) * amt)); }
    return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
  }

  /* view: { world, rot, striker:{x,y}|null, blocked, aim:{on,angle,power,trace}|null, fx:[], now } */
  function draw(v) {
    if (!ctx || !stat) return;
    rotNow = v.rot || 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(stat, 0, 0);

    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.translate(TOTAL / 2, TOTAL / 2);
    ctx.rotate(rotNow);
    ctx.translate(-S / 2, -S / 2);

    var i, b;
    var bodies = v.world ? v.world.bodies : [];
    for (i = 0; i < bodies.length; i++) {
      b = bodies[i];
      if (b.kind !== 'striker') drawBody(b.kind, b.x, b.y, b.r);
    }
    for (i = 0; i < bodies.length; i++) {
      b = bodies[i];
      if (b.kind === 'striker') drawBody('striker', b.x, b.y, b.r);
    }

    // pocket animations
    if (v.fx) {
      for (i = 0; i < v.fx.length; i++) {
        var f = v.fx[i], t = (v.now - f.t0) / 300;
        if (t < 0 || t >= 1) continue;
        var p = E.POCKETS[f.p], e = t * t;
        drawBody(f.kind, f.x + (p[0] - f.x) * e, f.y + (p[1] - f.y) * e, E.COIN_R * (1 - 0.55 * t), 1 - t);
      }
    }

    var st = v.striker;
    if (st) {
      if (v.aim && v.aim.on) drawAim(st, v.aim);
      if (v.blocked) {
        ctx.beginPath(); ctx.arc(st.x, st.y, E.STRIKER_R + 5, 0, 7);
        ctx.lineWidth = 3; ctx.strokeStyle = '#e5384f'; ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
      }
      drawBody('striker', st.x, st.y, E.STRIKER_R, v.blocked ? 0.55 : 1);
    }
  }

  function drawAim(st, aim) {
    var c = ctx, dx = Math.cos(aim.angle), dy = Math.sin(aim.angle);
    var tr = aim.trace;
    if (aim.guide && tr) {
      c.save();
      c.lineCap = 'round';
      c.setLineDash([2, 12]); c.lineWidth = 4.5; c.strokeStyle = T.accent; c.globalAlpha = 0.95;
      c.beginPath(); c.moveTo(st.x + dx * 26, st.y + dy * 26); c.lineTo(tr.x, tr.y); c.stroke();
      c.setLineDash([]);
      c.beginPath(); c.arc(tr.x, tr.y, E.STRIKER_R, 0, 7);
      c.lineWidth = 2; c.globalAlpha = 0.7; c.stroke();
      if (tr.kind === 'coin' && tr.hit) {
        var ox = tr.hit.x - tr.x, oy = tr.hit.y - tr.y, ol = Math.hypot(ox, oy) || 1;
        c.setLineDash([2, 9]); c.lineWidth = 3.5; c.globalAlpha = 0.6;
        c.beginPath(); c.moveTo(tr.hit.x, tr.hit.y); c.lineTo(tr.hit.x + ox / ol * 80, tr.hit.y + oy / ol * 80); c.stroke();
      }
      c.restore();
    }
    // pull indicator (behind the striker)
    var len = 24 + aim.power * 96;
    c.save();
    c.lineCap = 'round';
    c.lineWidth = 8;
    c.strokeStyle = 'hsl(' + Math.round(130 - 130 * aim.power) + ',78%,48%)';
    c.beginPath(); c.moveTo(st.x - dx * 26, st.y - dy * 26); c.lineTo(st.x - dx * (26 + len), st.y - dy * (26 + len)); c.stroke();
    c.restore();
  }

  /* client coordinates -> board coordinates (undoing the view rotation) */
  function toWorld(cx, cy) {
    var r = canvas.getBoundingClientRect();
    var px = (cx - r.left) / r.width * TOTAL - TOTAL / 2;
    var py = (cy - r.top) / r.height * TOTAL - TOTAL / 2;
    var cs = Math.cos(rotNow), sn = Math.sin(rotNow);
    return { x: px * cs + py * sn + S / 2, y: -px * sn + py * cs + S / 2 };
  }

  root.Render = { init: init, resize: resize, refreshTheme: refreshTheme, draw: draw, toWorld: toWorld, TOTAL: TOTAL };
})(typeof window !== 'undefined' ? window : globalThis);
