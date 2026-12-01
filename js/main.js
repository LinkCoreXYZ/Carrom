/* Carrom - boot: splash -> main menu, service worker registration. */
(function (root) {
  'use strict';

  function registerSW() {
    try {
      if ('serviceWorker' in root.navigator && /^https?:$/.test(root.location.protocol)) {
        root.navigator.serviceWorker.register('sw.js').catch(function () { /* offline support is optional */ });
      }
    } catch (e) { /* ignore */ }
  }

  function boot() {
    root.UI.init();
    registerSW();
    setTimeout(function () { root.UI.show('menu'); }, 1700);
  }

  if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
