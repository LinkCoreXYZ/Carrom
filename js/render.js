/* Carrom - renderer: cached wooden board, soft-shadowed coins, glass striker, animated aim guide and pocket effects. */
(function (root) {
  'use strict';
  var E = root.Engine;
  var S = E.S, FRAME = 48, TOTAL = S + FRAME * 2;

  var canvas = null, ctx = null, stat = null;
  var dpr = 1, scale = 1;
  var T = {};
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
    canvas = c;
    ctx = c.getContext('2d');
    refreshTheme();
  }

  function resize(size) {
    if (!canvas) return;
    dpr = Math.min(root.devicePixelRatio || 1, 3);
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

  function rng(seed) {                       // small deterministic PRNG so the grain never changes
    var a = seed;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function grain(g, x, y, w, h, count, len, cA, cB, rnd) {
    g.lineCap = 'round';
    for (var i = 0; i < count; i++) {
      var gx = x + rnd() * w, gy = y + rnd() * h, l = len * (0.4 + rnd());
      g.strokeStyle = rnd() < 0.5 ? cA : cB;
      g.lineWidth = 0.6 + rnd() * 1.3;
      g.beginPath();
      g.moveTo(gx, gy);
      g.bezierCurveTo(gx + l * 0.3, gy + (rnd() - 0.5) * 3, gx + l * 0.7, gy + (rnd() - 0.5) * 3, gx + l, gy + (rnd() - 0.5) * 2);
      g.stroke();
    }
  }

  function lighten(col, amt) {
    var m = /^#([0-9a-f]{6})$/i.exec(col);
    if (!m) return col;
    var n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    function f(v) { return Math.min(255, Math.round(v + (255 - v) * amt)); }
    return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
  }
  function darken(col, amt) {
    var m = /^#([0-9a-f]{6})$/i.exec(col);
    if (!m) return col;
    var n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    function f(v) { return Math.max(0, Math.round(v * (1 - amt))); }
    return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
  }

  /* ---------------- static layer (board) ---------------- */

  function buildStatic() {
    if (!canvas || !canvas.width) return;
    stat = root.document.createElement('canvas');
    stat.width = canvas.width; stat.height = canvas.height;
    var g = stat.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.setTransform(scale, 0, 0, scale, 0, 0);
    var rnd = rng(7);

    // --- wooden frame with grain
    var gr = g.createLinearGradient(0, 0, TOTAL, TOTAL);
    gr.addColorStop(0, lighten(T.frame1, 0.1)); gr.addColorStop(0.5, T.frame1); gr.addColorStop(1, T.frame2);
    rr(g, 0, 0, TOTAL, TOTAL, 34); g.fillStyle = gr; g.fill();
    g.save();
    rr(g, 0, 0, TOTAL, TOTAL, 34); g.clip();
    g.beginPath(); g.rect(FRAME - 6, FRAME - 6, S + 12, S + 12); g.rect(0, 0, TOTAL, TOTAL);
    g.clip('evenodd');
    grain(g, -40, 0, TOTAL + 80, TOTAL, 520, 340, 'rgba(0,0,0,0.075)', 'rgba(255,255,255,0.06)', rnd);
    g.restore();
    // bevels
    g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,255,255,0.28)'; rr(g, 2.5, 2.5, TOTAL - 5, TOTAL - 5, 32); g.stroke();
    g.lineWidth = 2; g.strokeStyle = 'rgba(0,0,0,0.28)'; rr(g, 8, 8, TOTAL - 16, TOTAL - 16, 28); g.stroke();
    // shadow where the frame meets the playing surface
    var sg = g.createLinearGradient(0, FRAME - 10, 0, FRAME + 4);
    sg.addColorStop(0, 'rgba(0,0,0,0)'); sg.addColorStop(1, 'rgba(0,0,0,0.45)');
    g.fillStyle = 'rgba(0,0,0,0.42)'; g.fillRect(FRAME - 6, FRAME - 6, S + 12, S + 12);

    // --- playing surface
    g.fillStyle = T.surface; g.fillRect(FRAME, FRAME, S, S);
    g.save();
    g.beginPath(); g.rect(FRAME, FRAME, S, S); g.clip();
    grain(g, FRAME - 40, FRAME, S + 80, S, 300, 260, 'rgba(110,80,40,0.05)', 'rgba(255,255,255,0.09)', rnd);
    var vg = g.createRadialGradient(TOTAL / 2, TOTAL / 2, S * 0.2, TOTAL / 2, TOTAL / 2, S * 0.78);
    vg.addColorStop(0, 'rgba(255,255,255,0.14)'); vg.addColorStop(1, 'rgba(0,0,0,0.12)');
    g.fillStyle = vg; g.fillRect(FRAME, FRAME, S, S);
    // soft inner edge shadow on all four sides
    var edge = 22, c0 = 'rgba(0,0,0,0.30)', c1 = 'rgba(0,0,0,0)', lg;
    lg = g.createLinearGradient(0, FRAME, 0, FRAME + edge); lg.addColorStop(0, c0); lg.addColorStop(1, c1); g.fillStyle = lg; g.fillRect(FRAME, FRAME, S, edge);
    lg = g.createLinearGradient(0, FRAME + S, 0, FRAME + S - edge); lg.addColorStop(0, c0); lg.addColorStop(1, c1); g.fillStyle = lg; g.fillRect(FRAME, FRAME + S - edge, S, edge);
    lg = g.createLinearGradient(FRAME, 0, FRAME + edge, 0); lg.addColorStop(0, c0); lg.addColorStop(1, c1); g.fillStyle = lg; g.fillRect(FRAME, FRAME, edge, S);
    lg = g.createLinearGradient(FRAME + S, 0, FRAME + S - edge, 0); lg.addColorStop(0, c0); lg.addColorStop(1, c1); g.fillStyle = lg; g.fillRect(FRAME + S - edge, FRAME, edge, S);
    g.restore();

    // --- markings
    g.save();
    g.translate(FRAME, FRAME);
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = T.line; g.lineWidth = 2.4; g.globalAlpha = 0.78;
    g.strokeRect(64, 64, S - 128, S - 128);
    g.globalAlpha = 0.95; g.fillStyle = T.accent;
    [[64, 64], [S - 64, 64], [64, S - 64], [S - 64, S - 64]].forEach(function (p) {
      g.beginPath(); g.arc(p[0], p[1], 12, 0, 7); g.fill();
      g.beginPath(); g.arc(p[0], p[1], 12, 0, 7); g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1.4; g.stroke();
    });

    // baselines
    g.strokeStyle = T.line; g.lineWidth = 2.4;
    [E.BASE_OFF, S - E.BASE_OFF].forEach(function (y) {
      g.globalAlpha = 0.07; g.fillStyle = T.line;
      rr(g, E.BASE_MIN - 26, y - 26, E.BASE_MAX - E.BASE_MIN + 52, 52, 26); g.fill();
      g.globalAlpha = 0.78;
      rr(g, E.BASE_MIN - 26, y - 26, E.BASE_MAX - E.BASE_MIN + 52, 52, 26); g.stroke();
      g.fillStyle = T.accent; g.globalAlpha = 0.95;
      [E.BASE_MIN, E.BASE_MAX].forEach(function (x) { g.beginPath(); g.arc(x, y, 10, 0, 7); g.fill(); });
    });

    // centre rings + spokes
    g.globalAlpha = 0.78; g.strokeStyle = T.line; g.lineWidth = 2.4;
    g.beginPath(); g.arc(S / 2, S / 2, 106, 0, 7); g.stroke();
    g.beginPath(); g.arc(S / 2, S / 2, 48, 0, 7); g.stroke();
    for (var a = 0; a < 8; a++) {
      var an = a * Math.PI / 4 + Math.PI / 8;
      g.beginPath();
      g.moveTo(S / 2 + Math.cos(an) * 58, S / 2 + Math.sin(an) * 58);
      g.lineTo(S / 2 + Math.cos(an) * 98, S / 2 + Math.sin(an) * 98);
      g.stroke();
    }
    g.fillStyle = T.accent; g.globalAlpha = 0.95;
    g.beginPath(); g.arc(S / 2, S / 2, 10, 0, 7); g.fill();

    // corner arrows
    g.globalAlpha = 0.78; g.strokeStyle = T.line;
    [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(function (c) {
      function P(x, y) { return [c[0] ? S - x : x, c[1] ? S - y : y]; }
      var p1 = P(96, 96), p2 = P(180, 180), l1 = P(152, 186), l2 = P(186, 152);
      g.beginPath(); g.moveTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.stroke();
      g.beginPath(); g.moveTo(l1[0], l1[1]); g.lineTo(p2[0], p2[1]); g.lineTo(l2[0], l2[1]); g.stroke();
    });
    g.restore();

    // --- pockets (drawn last, they bite into the frame corner)
    g.save();
    g.translate(FRAME, FRAME);
    E.POCKETS.forEach(function (p) {
      var R0 = E.POCKET_R;
      var halo = g.createRadialGradient(p[0], p[1], R0 - 2, p[0], p[1], R0 + 9);
      halo.addColorStop(0, 'rgba(0,0,0,0.5)'); halo.addColorStop(1, 'rgba(0,0,0,0)');
      g.beginPath(); g.arc(p[0], p[1], R0 + 9, 0, 7); g.fillStyle = halo; g.fill();
      var rim = g.createLinearGradient(p[0] - R0, p[1] - R0, p[0] + R0, p[1] + R0);
      rim.addColorStop(0, 'rgba(255,255,255,0.35)'); rim.addColorStop(1, 'rgba(0,0,0,0.5)');
      g.beginPath(); g.arc(p[0], p[1], R0 + 2.5, 0, 7); g.fillStyle = rim; g.fill();
      var hole = g.createRadialGradient(p[0] + 3, p[1] + 3, 2, p[0], p[1], R0);
      hole.addColorStop(0, '#000'); hole.addColorStop(0.7, T.pocket); hole.addColorStop(1, darken(T.pocket === '#000' ? '#101010' : '#1b120b', 0));
      g.beginPath(); g.arc(p[0], p[1], R0, 0, 7); g.fillStyle = hole; g.fill();
      g.lineWidth = 2; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.stroke();
      // netting hint
      g.lineWidth = 0.8; g.strokeStyle = 'rgba(255,255,255,0.08)';
      g.beginPath(); g.arc(p[0], p[1], R0 * 0.66, 0, 7); g.stroke();
      g.beginPath(); g.arc(p[0], p[1], R0 * 0.36, 0, 7); g.stroke();
    });
    g.restore();
  }

  /* ---------------- bodies ---------------- */

  function shadow(x, y, r, alpha) {
    var c = ctx, sx = x + r * 0.1, sy = y + r * 0.22;
    var g = c.createRadialGradient(sx, sy, r * 0.25, sx, sy, r * 1.38);
    g.addColorStop(0, 'rgba(0,0,0,' + (0.34 * alpha).toFixed(3) + ')');
    g.addColorStop(0.62, 'rgba(0,0,0,' + (0.16 * alpha).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.beginPath(); c.arc(sx, sy, r * 1.4, 0, 7); c.fillStyle = g; c.fill();
  }

  function arc(c, x, y, r, a0, a1, w, col) {
    c.beginPath(); c.arc(x, y, r, a0, a1); c.lineWidth = w; c.strokeStyle = col; c.lineCap = 'round'; c.stroke();
  }

  function drawCoin(k, x, y, r, alpha) {
    var c = ctx, base, edge, groove, spec;
    c.save();
    c.globalAlpha = alpha;
    if (k === 'white') { base = T.white; edge = T.whiteEdge; groove = 'rgba(120,100,60,0.40)'; spec = 'rgba(255,255,255,0.75)'; }
    else if (k === 'black') { base = T.black; edge = T.blackEdge; groove = 'rgba(255,255,255,0.16)'; spec = 'rgba(255,255,255,0.32)'; }
    else { base = T.queen; edge = T.queenEdge; groove = 'rgba(255,255,255,0.40)'; spec = 'rgba(255,255,255,0.5)'; }

    var g = c.createRadialGradient(x - r * 0.38, y - r * 0.42, r * 0.08, x, y, r * 1.02);
    g.addColorStop(0, lighten(base, k === 'black' ? 0.32 : 0.16));
    g.addColorStop(0.55, base);
    g.addColorStop(1, darken(base, k === 'white' ? 0.1 : 0.0));
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = g; c.fill();
    c.lineWidth = 1.7; c.strokeStyle = edge; c.stroke();
    // grooves
    arc(c, x, y, r * 0.72, 0, 7, 1.3, groove);
    arc(c, x, y, r * 0.72 + 1.3, 0, 7, 0.7, k === 'black' ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.45)');
    if (k === 'queen') {
      for (var i = 0; i < 6; i++) {
        var a = i * Math.PI / 3;
        c.beginPath(); c.arc(x + Math.cos(a) * r * 0.42, y + Math.sin(a) * r * 0.42, r * 0.11, 0, 7);
        c.fillStyle = 'rgba(255,255,255,0.55)'; c.fill();
      }
      c.beginPath(); c.arc(x, y, r * 0.2, 0, 7); c.fillStyle = 'rgba(255,255,255,0.8)'; c.fill();
    } else {
      arc(c, x, y, r * 0.34, 0, 7, 1.1, groove);
    }
    // specular highlight
    arc(c, x, y, r * 0.84, Math.PI * 1.08, Math.PI * 1.5, 1.8, spec);
    c.restore();
  }

  function drawStriker(x, y, r, alpha, glow) {
    var c = ctx;
    c.save();
    c.globalAlpha = alpha;
    // dark outline so it reads on any board colour
    c.beginPath(); c.arc(x, y, r + 2.5, 0, 7); c.fillStyle = 'rgba(15,10,5,0.75)'; c.fill();
    if (glow) { c.shadowColor = T.accent; c.shadowBlur = 20; }
    var g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.75, '#f1f3f8'); g.addColorStop(1, '#cfd4e2');
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = g; c.fill();
    c.shadowBlur = 0;
    c.lineWidth = 4.5; c.strokeStyle = T.accent; c.beginPath(); c.arc(x, y, r - 2.2, 0, 7); c.stroke();
    c.beginPath(); c.arc(x, y, r * 0.5, 0, 7); c.fillStyle = T.accent; c.fill();
    c.lineWidth = 2.6; c.strokeStyle = '#fff'; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x - r * 0.28, y); c.lineTo(x + r * 0.28, y); c.moveTo(x, y - r * 0.28); c.lineTo(x, y + r * 0.28); c.stroke();
    c.restore();
  }

  function drawBody(k, x, y, r, alpha, glow) {
    if (k === 'striker') drawStriker(x, y, r, alpha == null ? 1 : alpha, glow);
    else drawCoin(k, x, y, r, alpha == null ? 1 : alpha);
  }

  /* ---------------- frame ---------------- */

  /* view: { world, rot, striker:{x,y}|null, blocked, aim:{...}|null, fx:[], now, off, hint } */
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

    var i, b, off = v.off || 0;
    var bodies = v.world ? v.world.bodies : [];

    for (i = 0; i < bodies.length; i++) { b = bodies[i]; shadow(b.x + b.vx * off, b.y + b.vy * off, b.r, 1); }

    for (i = 0; i < bodies.length; i++) {
      b = bodies[i];
      if (b.kind !== 'striker') drawBody(b.kind, b.x + b.vx * off, b.y + b.vy * off, b.r);
    }
    for (i = 0; i < bodies.length; i++) {
      b = bodies[i];
      if (b.kind === 'striker') drawBody('striker', b.x + b.vx * off, b.y + b.vy * off, b.r);
    }

    // pocket effects: ripple + coin spiralling into the hole
    if (v.fx) {
      for (i = 0; i < v.fx.length; i++) {
        var f = v.fx[i], t = (v.now - f.t0) / 380;
        if (t < 0 || t >= 1) continue;
        var p = E.POCKETS[f.p], e = t * t * (3 - 2 * t);
        var px = f.x + (p[0] - f.x) * e, py = f.y + (p[1] - f.y) * e;
        var rad = E.COIN_R * (1 - 0.5 * e);
        shadow(px, py, rad, 1 - t);
        drawBody(f.kind, px, py, rad, 1 - t * t);
        ctx.beginPath(); ctx.arc(p[0], p[1], E.POCKET_R * (0.55 + 0.75 * t), 0, 7);
        ctx.lineWidth = 3.2 * (1 - t) + 0.4;
        ctx.strokeStyle = f.kind === 'striker' ? 'rgba(229,56,79,' + (0.7 * (1 - t)) + ')' : 'rgba(255,255,255,' + (0.55 * (1 - t)) + ')';
        ctx.stroke();
      }
    }

    var st = v.striker;
    if (st) {
      var aiming = v.aim && v.aim.on;
      if (v.hint && !aiming && !v.blocked) drawHint(st, v.now);
      if (aiming) drawAim(st, v.aim, v.now, v.rot);
      if (v.blocked) {
        ctx.beginPath(); ctx.arc(st.x, st.y, E.STRIKER_R + 6, 0, 7);
        ctx.lineWidth = 3; ctx.strokeStyle = '#e5384f'; ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
      }
      shadow(st.x, st.y, E.STRIKER_R, v.blocked ? 0.5 : 1);
      drawBody('striker', st.x, st.y, E.STRIKER_R, v.blocked ? 0.55 : 1, !!aiming || !!v.held);
    }
  }

  /* gentle pulse + sideways chevrons: "this striker can be dragged" */
  function drawHint(st, now) {
    var c = ctx, k = (Math.sin(now / 340) + 1) / 2;
    c.save();
    c.beginPath(); c.arc(st.x, st.y, E.STRIKER_R + 5 + k * 4, 0, 7);
    c.lineWidth = 2.4; c.strokeStyle = T.accent; c.globalAlpha = 0.55 - 0.3 * k; c.stroke();
    var nudge = k * 5;
    c.globalAlpha = 0.85; c.fillStyle = T.accent;
    [-1, 1].forEach(function (d) {
      var bx = st.x + d * (E.STRIKER_R + 20 + nudge);
      c.beginPath();
      c.moveTo(bx + d * 8, st.y); c.lineTo(bx - d * 2, st.y - 9); c.lineTo(bx - d * 2, st.y + 9);
      c.closePath(); c.fill();
    });
    c.restore();
  }

  function drawAim(st, aim, now, rot) {
    var c = ctx, dx = Math.cos(aim.angle), dy = Math.sin(aim.angle), tr = aim.trace;
    if (aim.guide && tr) {
      c.save();
      c.lineCap = 'round'; c.lineJoin = 'round';
      var x0 = st.x + dx * (E.STRIKER_R + 6), y0 = st.y + dy * (E.STRIKER_R + 6);
      var line = function (xa, ya, xb, yb, w, col, dash) {
        c.setLineDash(dash || []); c.lineWidth = w; c.strokeStyle = col;
        c.beginPath(); c.moveTo(xa, ya); c.lineTo(xb, yb); c.stroke();
      };
      // bold path: dark outline, bright dashes that march forward
      line(x0, y0, tr.x, tr.y, 14, 'rgba(0,0,0,0.5)');
      line(x0, y0, tr.x, tr.y, 9, '#ffffff', [16, 11]);
      c.lineDashOffset = -(now / 22) % 27;
      line(x0, y0, tr.x, tr.y, 9, '#ffffff', [16, 11]);
      c.setLineDash([]);
      // arrow head at the contact point
      var ah = 22, ax = tr.x - dx * 4, ay = tr.y - dy * 4, nx = -dy, ny = dx;
      c.beginPath(); c.moveTo(ax + dx * 2, ay + dy * 2); c.lineTo(ax - dx * ah + nx * 13, ay - dy * ah + ny * 13); c.lineTo(ax - dx * ah - nx * 13, ay - dy * ah - ny * 13); c.closePath();
      c.fillStyle = T.accent; c.lineWidth = 3.5; c.strokeStyle = '#fff'; c.stroke(); c.fill();
      // ghost striker where it will meet the coin / wall
      c.beginPath(); c.arc(tr.x, tr.y, E.STRIKER_R, 0, 7);
      c.fillStyle = 'rgba(255,255,255,0.22)'; c.fill();
      c.lineWidth = 3.5; c.strokeStyle = '#fff'; c.stroke();
      c.lineWidth = 1.6; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.beginPath(); c.arc(tr.x, tr.y, E.STRIKER_R + 2, 0, 7); c.stroke();
      if (tr.kind === 'coin' && tr.hit) {
        var ox = tr.hit.x - tr.x, oy = tr.hit.y - tr.y, ol = Math.hypot(ox, oy) || 1, ux = ox / ol, uy = oy / ol;
        var ex = tr.hit.x + ux * 110, ey = tr.hit.y + uy * 110;
        line(tr.hit.x, tr.hit.y, ex, ey, 8, 'rgba(0,0,0,0.45)');
        line(tr.hit.x, tr.hit.y, ex, ey, 5, T.accent, [12, 9]);
        c.lineDashOffset = -(now / 26) % 21;
        line(tr.hit.x, tr.hit.y, ex, ey, 5, T.accent, [12, 9]);
      }
      c.restore();
    }
    // pull bar (behind the striker) + power ring
    var len = 20 + aim.power * 100, col = 'hsl(' + Math.round(130 - 130 * aim.power) + ',80%,50%)';
    c.save();
    c.lineCap = 'round';
    var bx = st.x - dx * 30, by = st.y - dy * 30, ex2 = st.x - dx * (30 + len), ey2 = st.y - dy * (30 + len);
    c.lineWidth = 17; c.strokeStyle = 'rgba(0,0,0,0.45)'; c.beginPath(); c.moveTo(bx, by + 1.5); c.lineTo(ex2, ey2 + 1.5); c.stroke();
    c.lineWidth = 12; c.strokeStyle = col; c.beginPath(); c.moveTo(bx, by); c.lineTo(ex2, ey2); c.stroke();
    c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,0.55)'; c.beginPath(); c.moveTo(bx, by - 1.5); c.lineTo(ex2, ey2 - 1.5); c.stroke();
    arc(c, st.x, st.y, E.STRIKER_R + 8, 0, 7, 3, 'rgba(0,0,0,0.12)');
    arc(c, st.x, st.y, E.STRIKER_R + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, aim.power), 4, col);
    c.restore();
    if (aim.label) {                                   // power read-out, kept upright for the viewer
      var lx = st.x - dx * (30 + len + 22), ly = st.y - dy * (30 + len + 22);
      c.save(); c.translate(lx, ly); c.rotate(-(rot || 0));
      c.font = '800 22px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 5; c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineJoin = 'round';
      var txt = Math.round(aim.power * 100) + '%';
      c.strokeText(txt, 0, 0); c.fillStyle = '#fff'; c.fillText(txt, 0, 0);
      c.restore();
    }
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
