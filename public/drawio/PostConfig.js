/*
 * {{APP_NAME}}: replaces draw.io's js/PostConfig.js, its documented hook for
 * self-hosted copies (loaded after the app script). Written by
 * tools/build.mjs from public/drawio/PostConfig.js; draw.io {{VERSION}}.
 */
window.ICONSEARCH_PATH = null;
window.ICON_SERVICE_PATH = null;
EditorUi.enableLogging = false;

// Keep draw.io's dark mode and the shared theme toggle in step (doodle/doodle.js).
if (window.Doodle) Doodle.hook();

// The window title says Doodle ("Untitled Diagram - Doodle"), not draw.io app.
Editor.prototype.appName = '{{APP_NAME}}';
(function (update) {
  App.prototype.updateDocumentTitle = function () {
    update.apply(this, arguments);
    var t = document.title.replace(/ - {{APP_NAME}} app$/, ' - {{APP_NAME}}').replace(/^{{APP_NAME}} app$/, '{{APP_NAME}}');
    if (t !== document.title) document.title = t;
  };
})(App.prototype.updateDocumentTitle);
