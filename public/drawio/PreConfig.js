/*
 * {{APP_NAME}}: replaces draw.io's js/PreConfig.js, its documented hook for
 * self-hosted copies (loaded before the app). Written by tools/build.mjs from
 * public/drawio/PreConfig.js; draw.io {{VERSION}}.
 *
 * Everything stays in the browser:
 *  - offline=1 (except in embed mode, below) is draw.io's offline app: files are saved to this device or to
 *    the browser's own storage, never to a cloud service, and its service
 *    worker keeps the app working without a connection.
 *  - stealth=1 and lockdown=1 turn off every feature that calls an online
 *    service: the export server, icon search, real-time collaboration,
 *    usage logging, update and notification checks.
 *  - Google Drive, OneDrive, Dropbox, GitHub, GitLab and Trello are off.
 * They are set here, after draw.io has read the address, so a link can't turn
 * them back on. The Content-Security-Policy in _headers backs this up: the
 * page may only connect to this site.
 */
(function () {
  var force = {
    offline: '1', stealth: '1', lockdown: '1',
    gapi: '0', od: '0', db: '0', gh: '0', gl: '0', tr: '0',
    sync: 'manual', splash: '0', plugins: '0'
  };
  // Embed mode (?embed=1, used by Scout's page editor): the diagram goes back to
  // the page that opened Doodle, so there is no file to store. draw.io treats its
  // offline app as "standalone" and then hides the embed Save & Exit buttons, so
  // offline stays off here; stealth, lockdown and the CSP still block every
  // online service.
  if (urlParams.embed === '1') force.offline = '0';
  for (var k in force) urlParams[k] = force[k];

  // Dark mode follows the shared light / dark / system toggle
  // (doodle/doodle.js keeps the two in step after the app has started).
  var mode = window.MiniTheme ? MiniTheme.get() : 'system';
  urlParams.dark = mode === 'dark' ? '1' : mode === 'light' ? '0' : 'auto';

  var here = location.origin + location.pathname.replace(/[^/]*$/, '');
  window.DRAWIO_PUBLIC_BUILD = true;
  window.DRAWIO_BASE_URL = here.replace(/\/$/, '');
  window.DRAWIO_SERVER_URL = here;
  window.DRAWIO_LIGHTBOX_URL = here.replace(/\/$/, '');
  window.DRAWIO_VIEWER_URL = here + 'js/viewer-static.min.js';
  window.DRAW_MATH_URL = 'math4/es5';
  // null: no export server. PDF export uses the browser's print dialog and
  // PNG/SVG/JPEG are made in the browser.
  window.EXPORT_URL = null;
  window.DRAWIO_CONFIG = null;
})();
