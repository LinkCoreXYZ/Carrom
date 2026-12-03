/* Carrom - UI: screens, menus, settings, HUD, dialogs. */
(function (root) {
  'use strict';
  var doc = root.document, Store = root.Store, Sound = root.Sound, Game = root.Game, Render = root.Render;

  function $(s, r) { return (r || doc).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); }

  var settings = null, current = 'splash', installEvt = null;
  var setup = { mode: 'cpu', difficulty: 'medium', color: 'white' };
  var toastTimer = null, confirmCb = null, mq = null;

  /* ---------- screens ---------- */

  function show(id, keep) {
    current = id;
    $$('.screen').forEach(function (s) { s.classList.toggle('active', s.id === id || s.id === keep); });
    if (id === 'menu') refreshMenu();
    if (id === 'stats') renderStats();
    if (id === 'game') layoutBoard();
    if (id === 'settings') syncSettings();
  }

  function back() {
    if (current === 'settings' && $('#game').dataset.paused === '1') { show('game'); return; }
    Sound.play('back');
    if (current === 'setup' || current === 'how' || current === 'stats' || current === 'settings' || current === 'about') show('menu');
  }

  function modal(id, open) { $('#' + id).classList.toggle('open', !!open); }

  function click() { Sound.play('click'); }

  /* ---------- appearance ---------- */

  function applyAppearance() {
    var dark = settings.appearance === 'dark' || (settings.appearance === 'system' && root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches);
    var h = doc.documentElement;
    h.dataset.theme = settings.theme;
    h.dataset.scheme = dark ? 'dark' : 'light';
    var meta = $('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', root.getComputedStyle(h).getPropertyValue('--bg').trim() || '#f7f2ea');
    Render.refreshTheme();
    Sound.configure(settings);
  }

  function saveSetting(k, v) {
    var p = {}; p[k] = v;
    settings = Store.setSettings(p);
  }

  function syncSettings() {
    $$('#seg-appearance button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === settings.appearance); });
    $$('#theme-chips button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === settings.theme); });
    $$('[data-set]').forEach(function (el) {
      var k = el.dataset.set;
      if (el.type === 'checkbox') el.checked = !!settings[k];
      else if (el.type === 'range') el.value = Math.round(settings[k] * 100);
    });
  }

  function bindSettings() {
    $$('#seg-appearance button').forEach(function (b) {
      b.addEventListener('click', function () { click(); saveSetting('appearance', b.dataset.v); applyAppearance(); syncSettings(); });
    });
    $$('#theme-chips button').forEach(function (b) {
      b.addEventListener('click', function () { click(); saveSetting('theme', b.dataset.v); applyAppearance(); syncSettings(); });
    });
    $$('[data-set]').forEach(function (el) {
      var k = el.dataset.set;
      el.addEventListener('input', function () {
        if (el.type === 'checkbox') { saveSetting(k, el.checked); Sound.configure(settings); if (k === 'music' && el.checked) Sound.startMusic(); if (el.checked) Sound.play('click'); }
        else { saveSetting(k, el.value / 100); Sound.configure(settings); }
      });
      if (el.type === 'range') el.addEventListener('change', function () { Sound.play('hit', 600); });
    });
    if (root.matchMedia) {
      mq = root.matchMedia('(prefers-color-scheme: dark)');
      var onChange = function () { if (settings.appearance === 'system') applyAppearance(); };
      if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
    }
  }

  /* ---------- menu / setup ---------- */

  function refreshMenu() {
    var has = Game.hasSave(), b = $('#m-continue');
    b.hidden = !has;
    if (has) {
      var g = Store.loadGame(), s = g && g.data && g.data.st;
      var label = !s ? '' : s.mode === 'cpu' ? 'vs Computer · ' + cap(s.difficulty) : s.mode === 'two' ? 'Two Players' : 'Practice';
      $('#m-continue-sub').textContent = label;
    }
    var inst = !!installEvt;
    $('#m-install').hidden = !inst; $('#btn-install2').hidden = !inst;
  }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

  function syncSetup() {
    $$('#seg-mode button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === setup.mode); });
    $$('#seg-diff button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === setup.difficulty); });
    $$('#seg-color button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === setup.color); });
    $('#row-diff').hidden = $('#row-color').hidden = setup.mode !== 'cpu';
    $('#setup-hint').textContent = setup.mode === 'cpu' ? 'White always breaks first.'
      : setup.mode === 'two' ? 'Pass the device between turns. The board turns to face the shooter.'
        : 'Pocket every coin in as few shots as you can.';
  }

  function bindMenu() {
    $('#m-continue').addEventListener('click', function () {
      click();
      if (Game.loadSaved()) show('game'); else refreshMenu();
    });
    $('#m-play').addEventListener('click', function () { click(); syncSetup(); show('setup'); });
    $('#m-how').addEventListener('click', function () { click(); show('how'); });
    $('#m-stats').addEventListener('click', function () { click(); show('stats'); });
    $('#m-settings').addEventListener('click', function () { click(); $('#game').dataset.paused = '0'; show('settings'); });
    $('#m-about').addEventListener('click', function () { click(); show('about'); });
    $$('[data-back]').forEach(function (b) { b.addEventListener('click', back); });

    [['seg-mode', 'mode'], ['seg-diff', 'difficulty'], ['seg-color', 'color']].forEach(function (p) {
      $$('#' + p[0] + ' button').forEach(function (b) {
        b.addEventListener('click', function () { click(); setup[p[1]] = b.dataset.v; syncSetup(); });
      });
    });

    $('#btn-start').addEventListener('click', function () {
      click();
      saveSetting('setup', setup);
      var go = function () { Game.start(setup); show('game'); };
      if (Game.hasSave()) {
        askConfirm('Start a new game?', 'Your saved game will be replaced.', 'Start new', go);
      } else go();
    });

    $('#btn-reset-stats').addEventListener('click', function () {
      askConfirm('Reset statistics?', 'All wins, streaks and records will be cleared.', 'Reset', function () { Store.resetStats(); renderStats(); });
    });
    $('#btn-reset-all').addEventListener('click', function () {
      askConfirm('Reset all data?', 'Settings, statistics and any saved game will be erased.', 'Erase everything', function () {
        Store.resetAll(); settings = Store.getSettings(); applyAppearance(); syncSettings(); toast('All data reset', 'info');
      });
    });

    root.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; refreshMenu(); });
    root.addEventListener('appinstalled', function () { installEvt = null; refreshMenu(); });
    function doInstall() {
      if (!installEvt) return;
      var ev = installEvt; installEvt = null; refreshMenu();
      try { ev.prompt(); } catch (e) { /* ignore */ }
    }
    $('#m-install').addEventListener('click', doInstall);
    $('#btn-install2').addEventListener('click', doInstall);
  }

  /* ---------- stats ---------- */

  function renderStats() {
    var s = Store.getStats();
    var rate = s.games ? Math.round(s.wins / s.games * 100) + '%' : '—';
    var tiles = [
      ['Games vs computer', s.games], ['Win rate', rate], ['Wins', s.wins], ['Losses', s.losses],
      ['Current streak', s.streak], ['Best streak', s.bestStreak], ['Coins pocketed', s.coins], ['Queens won', s.queens],
      ['Fouls', s.fouls], ['Shots taken', s.shots], ['Practice best', s.practiceBest == null ? '—' : s.practiceBest + ' shots'], ['Two-player games', s.twoPlayerGames]
    ];
    $('#stats-grid').innerHTML = tiles.map(function (t) { return '<div class="stat"><b>' + t[1] + '</b><span>' + t[0] + '</span></div>'; }).join('');
    $('#stats-diff').innerHTML = ['easy', 'medium', 'hard'].map(function (d) {
      return '<div class="diff-row"><span>' + cap(d) + '</span><span>' + s.cpuWins[d] + ' won of ' + s.cpuGames[d] + '</span></div>';
    }).join('');
  }

  /* ---------- game HUD ---------- */

  function esc(t) { return String(t).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }

  function renderTray(el, c) {
    if (!c) { el.hidden = true; return; }
    el.hidden = false;
    el.classList.toggle('active', !!c.active);
    if (c.practice) {
      el.classList.add('stat-tray');
      var lbl = c.practice === 'shots' ? 'shots' : 'left';
      el.innerHTML = '<div class="t-big"><b>' + c.value + '</b><span>' + lbl + '</span>' +
        (c.extra ? '<em>+' + c.extra + ' foul</em>' : '') + '</div>';
      return;
    }
    el.classList.remove('stat-tray');
    var dots = '';
    for (var i = 0; i < c.total; i++) dots += '<i class="' + (i < c.left ? 'on' : '') + '"></i>';
    var q = c.queen === 'scored' ? '<span class="t-queen scored" title="Queen won">Q</span>'
      : c.queen === 'pending' ? '<span class="t-queen pending" title="Cover the queen">Q</span>' : '<span class="t-queen"></span>';
    el.innerHTML = '<span class="chip ' + c.color + '"></span>' +
      '<div class="t-name"><span class="t-short">' + esc(c.short || '') + '</span><span class="t-full">' + esc(c.name) + '</span></div>' +
      '<div class="t-dots ' + c.color + '">' + dots + '</div>' +
      '<b class="t-count">' + c.left + '</b>' + q;
  }

  function onHud(h) {
    if (!h) return;
    renderTray($('#tray-top'), h.cards[0]);
    renderTray($('#tray-bottom'), h.cards[1]);
    $('#status').textContent = h.status;
    $('#status').classList.toggle('empty', !h.status);
    $('#g-title').textContent = h.mode === 'cpu' ? 'vs Computer \u00b7 ' + cap(h.difficulty) : h.mode === 'two' ? 'Two Players' : 'Practice';
  }

  function toast(text, kind) {
    var t = $('#toast');
    t.textContent = text;
    t.className = 'toast ' + (kind || 'info');
    void t.offsetWidth;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1900);
  }

  function layoutBoard() {
    var play = $('#play'), tray = $('#tray-bottom');
    var availW = play.clientWidth - 2 * ((tray.offsetWidth || 36) + 6);
    var availH = play.clientHeight - $('#status').offsetHeight - 12;
    var s = Math.floor(Math.min(availW, availH));
    if (s > 60) { $('#game').style.setProperty('--bs', s + 'px'); Render.resize(s); }
  }

  function pauseGame() {
    if (!Game.isPlaying() || Game.isPaused()) return;
    Game.pause();
    $('#game').dataset.paused = '1';
    modal('pause', true);
  }
  function resumeGame() {
    modal('pause', false);
    $('#game').dataset.paused = '0';
    Game.resume();
  }

  function bindGame() {
    Game.init($('#board'), {
      onHud: onHud,
      onToast: toast,
      onTurn: function (pl, st) {
        if (st.mode === 'two') toast(pl.name + '’s turn', 'info');
        else if (st.mode === 'cpu') toast(pl.ai ? 'Computer’s turn' : 'Your turn', 'info');
        Sound.play('tick');
      },
      onOver: showResult
    });

    $('#btn-pause').addEventListener('click', function () { click(); pauseGame(); });
    $('#p-resume').addEventListener('click', function () { click(); resumeGame(); });
    $('#p-restart').addEventListener('click', function () {
      click(); modal('pause', false); $('#game').dataset.paused = '0'; Game.restart(); layoutBoard();
    });
    $('#p-settings').addEventListener('click', function () { click(); show('settings', 'game'); });
    $('#p-quit').addEventListener('click', function () {
      click(); modal('pause', false); $('#game').dataset.paused = '0'; Game.quit(); show('menu');
    });
    $('#r-again').addEventListener('click', function () { click(); modal('result', false); Game.restart(); layoutBoard(); });
    $('#r-menu').addEventListener('click', function () { click(); modal('result', false); Game.quit(); show('menu'); });

    if (root.ResizeObserver) new root.ResizeObserver(layoutBoard).observe($('#play'));
    root.addEventListener('resize', layoutBoard);
    root.addEventListener('orientationchange', function () { setTimeout(layoutBoard, 250); });

    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) { if (current === 'game') pauseGame(); Sound.suspend(); }
      else Sound.resume();
    });
    root.addEventListener('pagehide', function () { /* the game autosaves at each turn */ });

    root.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if ($('#confirm').classList.contains('open')) { closeConfirm(); return; }
      if (current === 'game') {
        if ($('#result').classList.contains('open')) return;
        if (Game.isPaused()) resumeGame(); else pauseGame();
      } else if (current === 'settings' && $('#game').dataset.paused === '1') show('game');
      else if (current !== 'menu' && current !== 'splash') back();
    });
  }

  function showResult(r) {
    $('#r-badge').textContent = r.mode === 'practice' ? '✓' : (r.mode === 'cpu' && !r.win ? '✕' : '★');
    $('#r-title').textContent = r.title;
    $('#r-sub').textContent = r.sub + (r.best ? ' — new best!' : '');
    $('#r-lines').innerHTML = r.lines.map(function (l) { return '<div><span>' + esc(l[0]) + '</span><span>' + esc(l[1]) + '</span></div>'; }).join('');
    modal('result', true);
  }

  /* ---------- confirm dialog ---------- */

  function askConfirm(title, text, ok, cb) {
    $('#c-title').textContent = title;
    $('#c-text').textContent = text;
    $('#c-ok').textContent = ok || 'Confirm';
    confirmCb = cb;
    modal('confirm', true);
  }
  function closeConfirm() { modal('confirm', false); confirmCb = null; }

  function bindConfirm() {
    $('#c-ok').addEventListener('click', function () { var cb = confirmCb; closeConfirm(); if (cb) cb(); });
    $('#c-cancel').addEventListener('click', function () { click(); closeConfirm(); });
  }

  /* ---------- init ---------- */

  function init() {
    settings = Store.getSettings();
    setup = {
      mode: settings.setup.mode || 'cpu', difficulty: settings.setup.difficulty || 'medium', color: settings.setup.color || 'white'
    };
    bindSettings(); bindMenu(); bindGame(); bindConfirm();
    applyAppearance();
    syncSetup(); syncSettings();
    $('#game').dataset.paused = '0';

    // unlock audio + start music on the first touch / click
    var unlocked = false;
    function unlock() {
      Sound.unlock();
      if (!unlocked) { unlocked = true; Sound.startMusic(); }
    }
    ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) { doc.addEventListener(ev, unlock, { passive: true }); });
  }

  root.UI = { init: init, show: show, toast: toast };
})(window);
