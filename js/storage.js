/* Carrom - storage: settings, statistics and the autosaved game (localStorage, with in-memory fallback). */
(function (root) {
  'use strict';

  var PREFIX = 'carrom.v1.';
  var mem = {};

  function read(key, def) {
    try {
      var v = root.localStorage.getItem(PREFIX + key);
      if (v !== null) return JSON.parse(v);
    } catch (e) { /* storage blocked */ }
    return (key in mem) ? mem[key] : def;
  }
  function write(key, val) {
    mem[key] = val;
    try { root.localStorage.setItem(PREFIX + key, JSON.stringify(val)); } catch (e) { /* ignore */ }
  }
  function remove(key) {
    delete mem[key];
    try { root.localStorage.removeItem(PREFIX + key); } catch (e) { /* ignore */ }
  }

  var DEFAULT_SETTINGS = {
    appearance: 'system',   // light | dark | system
    theme: 'classic',       // classic | ocean | forest
    sfx: true,
    music: true,
    sfxVol: 0.8,
    musicVol: 0.5,
    vibration: true,
    aimGuide: true,
    flip: true,
    setup: { mode: 'cpu', rules: 'classic', difficulty: 'medium', color: 'white' }
  };

  function defaultStats() {
    return {
      games: 0, wins: 0, losses: 0, streak: 0, bestStreak: 0,
      coins: 0, queens: 0, fouls: 0, shots: 0,
      practiceGames: 0, practiceBest: null, twoPlayerGames: 0,
      cpuGames: { easy: 0, medium: 0, hard: 0 },
      cpuWins: { easy: 0, medium: 0, hard: 0 }
    };
  }

  function merge(base, saved) {
    var out = {};
    var k;
    for (k in base) out[k] = base[k];
    if (saved && typeof saved === 'object') {
      for (k in saved) {
        if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) && saved[k] && typeof saved[k] === 'object') {
          out[k] = merge(base[k], saved[k]);
        } else {
          out[k] = saved[k];
        }
      }
    }
    return out;
  }

  var Store = {
    getSettings: function () { return merge(DEFAULT_SETTINGS, read('settings', null)); },
    setSettings: function (patch) {
      var s = merge(this.getSettings(), patch);
      write('settings', s);
      return s;
    },
    getStats: function () { return merge(defaultStats(), read('stats', null)); },
    updateStats: function (fn) {
      var s = this.getStats();
      fn(s);
      write('stats', s);
      return s;
    },
    resetStats: function () { remove('stats'); },
    saveGame: function (data) { write('game', data); },
    loadGame: function () { return read('game', null); },
    hasGame: function () {
      var g = read('game', null);
      return !!(g && g.data && g.data.st && !g.data.st.over);
    },
    clearGame: function () { remove('game'); },
    resetAll: function () { remove('settings'); remove('stats'); remove('game'); }
  };

  root.Store = Store;
})(typeof window !== 'undefined' ? window : globalThis);
