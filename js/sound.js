/* Carrom - sound: synthesised effects + a calm generative background loop (Web Audio, no files needed). */
(function (root) {
  'use strict';

  var ctx = null, master = null, sfxG = null, musG = null, noiseBuf = null;
  var cfg = { sfx: true, music: true, sfxVol: 0.8, musicVol: 0.5, vibration: true };
  var musicWanted = false, timer = null, nextT = 0, stepIdx = 0;
  var lastHit = 0, lastWall = 0;

  // A-minor feel: Am - F - C - G
  var CHORDS = [
    { n: [220.00, 261.63, 329.63, 440.00], b: 110.00 },
    { n: [174.61, 220.00, 261.63, 349.23], b: 87.31 },
    { n: [261.63, 329.63, 392.00, 523.25], b: 130.81 },
    { n: [196.00, 246.94, 293.66, 392.00], b: 98.00 }
  ];
  var ARP = [0, 1, 2, 3, 2, 1, 2, 1];
  var STEP = 60 / 80 / 2;

  function ensure() {
    if (ctx) return ctx;
    try {
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 1; master.connect(ctx.destination);
      sfxG = ctx.createGain(); sfxG.connect(master);
      musG = ctx.createGain(); musG.connect(master);
      var len = ctx.sampleRate * 0.5;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      applyVol();
    } catch (e) { ctx = null; }
    return ctx;
  }

  function applyVol() {
    if (!ctx) return;
    sfxG.gain.value = cfg.sfx ? cfg.sfxVol : 0;
    musG.gain.value = cfg.music ? cfg.musicVol * 0.45 : 0;
  }

  function tone(freq, dur, type, gain, t, dest, slideTo) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || sfxG);
    o.start(t); o.stop(t + dur + 0.03);
  }

  function noise(dur, gain, t, freq, type) {
    var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf;
    f.type = type || 'lowpass'; f.frequency.value = freq || 1200;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(sfxG);
    s.start(t); s.stop(t + dur + 0.02);
  }

  var FX = {
    click: function (t) { tone(760, 0.06, 'sine', 0.22, t, null, 980); },
    back: function (t) { tone(520, 0.07, 'sine', 0.2, t, null, 380); },
    tick: function (t) { tone(640, 0.05, 'sine', 0.12, t); },
    strike: function (t, p) {
      p = p == null ? 0.6 : p;
      noise(0.07, 0.35 + 0.3 * p, t, 1600);
      tone(170, 0.14, 'sine', 0.35 + 0.35 * p, t, null, 70);
    },
    hit: function (t, v) {
      var i = Math.min(1, (v || 300) / 900);
      tone(1500 + Math.random() * 500, 0.06, 'triangle', 0.05 + 0.3 * i, t, null, 900);
      noise(0.025, 0.05 + 0.12 * i, t, 4500, 'highpass');
    },
    wall: function (t, v) {
      var i = Math.min(1, (v || 300) / 900);
      tone(240, 0.1, 'sine', 0.06 + 0.28 * i, t, null, 150);
      noise(0.04, 0.04 + 0.08 * i, t, 700);
    },
    pocket: function (t) {
      tone(660, 0.24, 'sine', 0.32, t, null, 190);
      noise(0.14, 0.22, t, 520);
      tone(110, 0.2, 'sine', 0.3, t + 0.05, null, 70);
    },
    good: function (t) { tone(660, 0.12, 'triangle', 0.22, t); tone(880, 0.18, 'triangle', 0.22, t + 0.09); },
    foul: function (t) {
      tone(190, 0.28, 'sawtooth', 0.16, t, null, 110);
      tone(150, 0.32, 'sawtooth', 0.14, t + 0.1, null, 80);
    },
    win: function (t) {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) { tone(f, 0.34, 'triangle', 0.26, t + i * 0.12); });
      tone(1046.5, 0.8, 'sine', 0.16, t + 0.5);
    },
    lose: function (t) {
      [392, 329.63, 261.63].forEach(function (f, i) { tone(f, 0.38, 'triangle', 0.22, t + i * 0.18); });
    }
  };

  function note(freq, t, dur, type, gain) { tone(freq, dur, type, gain, t, musG); }

  function playStep(i, t) {
    var bar = Math.floor(i / 8) % 4, s = i % 8, ch = CHORDS[bar];
    note(ch.n[ARP[s]], t, STEP * 2.2, 'triangle', 0.10);
    if (s === 0 || s === 4) note(ch.b, t, STEP * 3.8, 'sine', 0.2);
    var k = i % 16;
    if (k === 6 || k === 11 || k === 14) note(ch.n[3] * 2, t, 0.9, 'sine', 0.05);
  }

  function pump() {
    if (!ctx || !musicWanted || ctx.state !== 'running') return;
    if (nextT < ctx.currentTime) nextT = ctx.currentTime + 0.05;
    while (nextT < ctx.currentTime + 0.7) {
      playStep(stepIdx, nextT);
      nextT += STEP; stepIdx++;
    }
  }

  var Sound = {
    configure: function (c) {
      for (var k in c) if (k in cfg) cfg[k] = c[k];
      applyVol();
      if (cfg.music && musicWanted) this.startMusic(); else if (!cfg.music) this._stopTimer();
    },
    unlock: function () {
      var c = ensure();
      if (c && c.state === 'suspended') { try { c.resume(); } catch (e) { /* ignore */ } }
    },
    play: function (name, x) {
      if (!cfg.sfx || !ensure() || ctx.state !== 'running') return;
      var now = ctx.currentTime;
      if (name === 'hit') { if (now - lastHit < 0.025) return; lastHit = now; }
      if (name === 'wall') { if (now - lastWall < 0.04) return; lastWall = now; }
      var f = FX[name];
      if (f) f(now + 0.005, x);
    },
    startMusic: function () {
      musicWanted = true;
      if (!cfg.music || !ensure()) return;
      if (timer) return;
      nextT = ctx.currentTime + 0.1;
      timer = setInterval(pump, 120);
      pump();
    },
    stopMusic: function () { musicWanted = false; this._stopTimer(); },
    _stopTimer: function () { if (timer) { clearInterval(timer); timer = null; } },
    suspend: function () { if (ctx && ctx.state === 'running') { try { ctx.suspend(); } catch (e) { /* ignore */ } } },
    resume: function () { if (ctx && ctx.state === 'suspended') { try { ctx.resume(); } catch (e) { /* ignore */ } } },
    vibrate: function (p) {
      if (!cfg.vibration) return;
      try { if (root.navigator && root.navigator.vibrate) root.navigator.vibrate(p); } catch (e) { /* ignore */ }
    }
  };

  root.Sound = Sound;
})(typeof window !== 'undefined' ? window : globalThis);
