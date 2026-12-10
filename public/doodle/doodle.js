/* Doodle (doodle.adrianlam.com): keeps draw.io's dark mode in step with the
 * shared light / dark / system toggle in the app switcher.
 *
 * js/PreConfig.js picks draw.io's starting mode from the shared toggle
 * (urlParams.dark = 1, 0 or auto). After that, draw.io's own Appearance
 * setting and the shared toggle drive each other: Doodle.hook() is called by
 * js/PostConfig.js once draw.io's code has loaded and before the editor
 * starts, and wraps two of its methods.
 *
 * Loaded in <head> before draw.io's bootstrap.js. No network, no inline
 * styles.
 */
(function () {
  "use strict";
  var ui = null;      // the editor (draw.io's App instance)
  var syncing = false;

  function toDrawio(mode) { return mode === "system" ? "auto" : mode === "dark"; }
  function toMini(value) { return value === "auto" ? "system" : value ? "dark" : "light"; }

  function hook() {
    var proto = window.EditorUi && EditorUi.prototype;
    if (!proto || !proto.setDarkMode || !proto.setAndPersistDarkMode) {
      // draw.io renamed something: the toggle still works through PreConfig.js
      // on the next load, just not live.
      if (window.console) console.warn("Doodle: draw.io's dark mode methods changed; live theme sync is off");
      return;
    }
    var setDark = proto.setDarkMode;
    proto.setDarkMode = function () {
      if (!ui && window.App && this instanceof App) ui = this;
      return setDark.apply(this, arguments);
    };
    var persist = proto.setAndPersistDarkMode;
    proto.setAndPersistDarkMode = function (value) {
      var result = persist.apply(this, arguments);
      // urlParams.dark wins over draw.io's saved setting, so keep it current.
      urlParams.dark = value === "auto" ? "auto" : value ? "1" : "0";
      if (!syncing && window.MiniTheme && this === ui) {
        syncing = true;
        try { MiniTheme.set(toMini(value)); } finally { syncing = false; }
      }
      return result;
    };
  }

  // The shared toggle (or the system setting changing in system mode).
  document.addEventListener("mini:theme", function (e) {
    if (syncing || !ui) return;
    syncing = true;
    try { ui.setAndPersistDarkMode(toDrawio(e.detail.mode)); } finally { syncing = false; }
  });

  // The header: draw.io's file name starts after the brand, whose width
  // depends on the font and on whether the name shows (phones hide it).
  function measureBrand() {
    var b = document.querySelector(".doodle-brand");
    if (!b) return;
    var w = Math.ceil(b.getBoundingClientRect().width);
    if (w) document.documentElement.style.setProperty("--doodle-brand-w", w + "px");
  }
  document.addEventListener("DOMContentLoaded", function () {
    measureBrand();
    window.addEventListener("resize", measureBrand);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureBrand);
  });

  // ui() is for the smoke test and for poking at the editor from the console.
  window.Doodle = { hook: hook, ui: function () { return ui; } };
})();
