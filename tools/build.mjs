#!/usr/bin/env node
// Builds dist/: the official draw.io release named in upstream.json (its
// draw.war, which is a zip of the static web app), with the shared
// adrianlam.com look added around it.
//
//   node tools/build.mjs            download (or reuse .cache/), verify, build
//   node tools/build.mjs --war F    use a local copy of draw.war
//
// draw.io's own files are copied byte for byte, except:
//   - index.html gets the marked head and body blocks of public/index.html
//     (app switcher, theme and shortcuts, icons, our CSS and JS) and our title
//     and icons in place of draw.io's;
//   - js/PreConfig.js and js/PostConfig.js, draw.io's documented hooks for
//     self-hosting, are replaced by ours from public/drawio/ (offline mode, no
//     cloud storage or external services, theme in step with the toggle);
//   - service-worker.js gets our files added to its offline list, with the
//     checksums it verifies, so the app keeps working offline.
// If any of draw.io's files ever changes so an insertion point is missing, the
// build fails instead of shipping a half-styled or half-configured app.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readZip } from "./unzip.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const CACHE = join(ROOT, ".cache");
const PUB = join(ROOT, "public");
const APP = "doodle"; // folder and file names of our overlay
const APP_NAME = "Doodle";

const up = JSON.parse(readFileSync(join(ROOT, "upstream.json"), "utf8"));
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const md5 = (buf) => createHash("md5").update(buf).digest("hex");
const short = (buf) => sha256(buf).slice(0, 10);

async function getWar() {
  const i = process.argv.indexOf("--war");
  if (i > 0) return readFileSync(process.argv[i + 1]);
  const cached = join(CACHE, `drawio-${up.version}.war`);
  if (existsSync(cached)) {
    const buf = readFileSync(cached);
    if (sha256(buf) === up.sha256) return buf;
  }
  console.log(`Downloading ${up.url}`);
  const res = await fetch(up.url, { redirect: "follow" });
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(cached, buf);
  return buf;
}

// Insert `text` once at a marker that must appear exactly once.
function insertAt(html, marker, text, where) {
  const first = html.indexOf(marker);
  if (first < 0 || html.indexOf(marker, first + 1) >= 0) {
    throw new Error(`draw.io changed: expected exactly one ${JSON.stringify(marker)}. Update tools/build.mjs.`);
  }
  const at = where === "after" ? first + marker.length : first;
  return html.slice(0, at) + text + html.slice(at);
}

// Replace something that must be there exactly once.
function replaceOnce(text, find, by, what) {
  const hits = typeof find === "string" ? text.split(find).length - 1 : (text.match(new RegExp(find.source, "g")) || []).length;
  if (hits !== 1) throw new Error(`draw.io changed: expected exactly one ${what}, found ${hits}. Update tools/build.mjs.`);
  return text.replace(find, by);
}

const fill = (tpl, vars) => tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => {
  if (!(k in vars)) throw new Error(`no value for ${m}`);
  return vars[k];
});

const war = await getWar();
const got = sha256(war);
if (got !== up.sha256) throw new Error(`draw.war checksum mismatch: got ${got}, upstream.json says ${up.sha256}`);

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

// 1. draw.io's files, unchanged. Left out:
//    - WEB-INF/ and META-INF/: the Java servlets of draw.io's own server
//      (export, proxy, OAuth for Google Drive, OneDrive, Dropbox, GitHub),
//      which a static site can't run and mustn't serve;
//    - source maps, and the pages that only exist for Microsoft Teams,
//      OneDrive and monday.com integrations.
const SKIP = [/^(WEB-INF|META-INF)\//, /\.map$/, /^(teams|onedrive3)\.html$/, /^monday-app-association\.json$/];
const REPLACED = ["js/PreConfig.js", "js/PostConfig.js"];
const files = new Map();
let count = 0;
for (const { name, data } of readZip(war)) {
  const clean = normalize(name).split(sep).join("/");
  if (clean.startsWith("..") || clean.startsWith("/") || clean.includes("../")) throw new Error(`unsafe path in draw.war: ${name}`);
  if (SKIP.some((re) => re.test(clean))) continue;
  files.set(clean, data);
}
for (const need of ["index.html", "service-worker.js", "js/bootstrap.js", "js/app.min.js", ...REPLACED]) {
  if (!files.has(need)) throw new Error(`${need} not found in draw.war. Update tools/build.mjs.`);
}
// bootstrap.js must still load our two hooks on a self-hosted domain.
const boot = files.get("js/bootstrap.js").toString("utf8");
for (const hook of REPLACED) {
  if (!boot.includes(`mxscript('${hook}'`)) throw new Error(`draw.io's bootstrap.js no longer loads ${hook}. Update tools/build.mjs.`);
}
for (const [name, data] of files) {
  if (name === "index.html" || name === "service-worker.js" || REPLACED.includes(name)) continue;
  const out = join(DIST, name);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, data);
  count++;
}

// 2. Our files from public/: shared script, icons, manifest, licence notices.
//    index.html and _headers there are templates (filled in below); the
//    doodle/ and drawio/ sources are written below.
cpSync(PUB, DIST, {
  recursive: true,
  filter: (src) => ![join(PUB, "index.html"), join(PUB, "_headers"), join(PUB, APP), join(PUB, "drawio")].includes(src),
});

// 3. Our CSS and JS, named by content hash so they can be cached for a year.
mkdirSync(join(DIST, APP), { recursive: true });
const hashed = {};
for (const file of [`${APP}.css`, `${APP}.js`]) {
  const buf = readFileSync(join(PUB, APP, file));
  hashed[file] = file.replace(/\.(\w+)$/, `.${short(buf)}.$1`);
  writeFileSync(join(DIST, APP, hashed[file]), buf);
}

// 4. draw.io's configuration hooks.
for (const hook of REPLACED) {
  const src = fill(readFileSync(join(PUB, "drawio", hook.split("/").pop()), "utf8"), { VERSION: up.version, APP_NAME });
  writeFileSync(join(DIST, hook), src);
}

// 5. The page: draw.io's index with the marked blocks of public/index.html.
const help = {
  groups: [
    ["Diagrams (Cmd on a Mac)", [
      ["Ctrl+S", "Save"],
      ["Ctrl+O", "Open a file"],
      ["Ctrl+Z / Ctrl+Shift+Z", "Undo / redo"],
      ["Ctrl+D", "Duplicate"],
      ["Ctrl+G / Ctrl+Shift+U", "Group / ungroup"],
      ["Alt+Shift+X / R / L", "Fit the window / reset view / show layers"],
      ["Ctrl+Shift+P", "Format panel"],
      ["F2 or Enter", "Edit the label"],
    ]],
    ["Shapes", [
      ["Alt+click a shape", "Insert and connect it"],
      ["Shift+drag", "Move along one axis"],
      ["Alt+drag", "Move without snapping to the grid"],
      ["Space+drag", "Pan the canvas"],
    ]],
  ],
  credits: `Diagrams by draw.io ${up.version} (JGraph Ltd, Apache License 2.0), the official release with cloud storage and online services turned off: diagrams stay in this browser or the files you save. Licence and notice at /NOTICE.txt. Not affiliated with or endorsed by draw.io. All shortcuts: Help, Keyboard Shortcuts.`,
};
const vars = {
  APP_NAME,
  VERSION: up.version,
  HELP_JSON: JSON.stringify(help).replace(/</g, "\\u003c"),
};
const template = readFileSync(join(PUB, "index.html"), "utf8");
function block(name) {
  const m = template.match(new RegExp(`<!-- ${APP}:${name} -->\\n([\\s\\S]*?)\\s*<!-- /${APP}:${name} -->`));
  if (!m) throw new Error(`public/index.html has no ${APP}:${name} block`);
  let text = fill(m[1].replace(/^  /gm, ""), vars);
  for (const [file, name2] of Object.entries(hashed)) {
    if (!text.includes(`${APP}/${file}"`) && name === "head") throw new Error(`head block doesn't load ${APP}/${file}`);
    text = text.split(`${APP}/${file}"`).join(`${APP}/${name2}"`);
  }
  return text + "\n";
}
const head = block("head");
const body = block("body");
const miniJs = (head.match(/shared\/(mini\.\d+\.\d+\.\d+\.js)/) || [])[1];
if (!miniJs || !existsSync(join(PUB, "shared", miniJs))) throw new Error("head block must load a shared/mini.X.Y.Z.js that exists in public/shared/");
// Page views only: data-paths="only" sends the path and nothing after # or ?
// (draw.io keeps file names there), and never an event.
const statsJs = (head.match(/shared\/(mini-stats\.\d+\.\d+\.\d+\.js)" data-paths="only"/) || [])[1];
if (statsJs && !existsSync(join(PUB, "shared", statsJs))) throw new Error(`head block loads shared/${statsJs}, which isn't in public/shared/`);

let page = files.get("index.html").toString("utf8");
page = replaceOnce(page, /<title>[^<]*<\/title>/, `<title>${APP_NAME}</title>`, "<title>");
// Our icons, manifest and theme colour replace draw.io's (its files are still
// served, its own pages use them). The canonical link and preview image point
// at app.diagrams.net and Google, so they go.
for (const [re, what] of [
  [/\s*<meta name="theme-color"[^>]*>/, "theme-color meta"],
  [/\s*<link rel="canonical"[^>]*>/, "canonical link"],
  [/\s*<link rel="manifest"[^>]*>/, "manifest link"],
  [/\s*<link rel="icon"[^>]*>/, "icon link"],
  [/\s*<link rel="shortcut icon"[^>]*>/, "shortcut icon link"],
  [/\s*<link rel="apple-touch-icon"[^>]*>/, "apple-touch-icon link"],
  [/\s*<meta itemprop="image"[^>]*>/, "itemprop image meta"],
]) page = replaceOnce(page, re, "", what);
// The splash shows our dog instead of draw.io's logo (draw.io asks that its
// logo isn't used in ways that suggest endorsement).
page = replaceOnce(page, /<svg class="geSplashLogo"[\s\S]*?<\/svg>/,
  `<img class="geSplashLogo" src="icons/icon.v2.svg" alt="${APP_NAME}" width="72" height="72">`, "splash logo");
// Before bootstrap.js, so MiniTheme exists when draw.io reads PreConfig.js,
// and after grapheditor.css, so our colours win.
page = insertAt(page, `<script src="js/bootstrap.js"></script>`, head.trimStart(), "before");
page = insertAt(page, `<body class="geEditor geClassic">`, "\n" + body.trimEnd(), "after");
writeFileSync(join(DIST, "index.html"), page);

// 6. The service worker. draw.io precaches its app for offline use, keyed by
//    each file's MD5 ("revision"; index.html, a document, gets MD5-version),
//    so our changed and added files get their own checksums and offline use
//    picks them up when they change.
let sw = files.get("service-worker.js").toString("utf8");
const ours = ["js/PreConfig.js", "js/PostConfig.js", `shared/${miniJs}`, ...(statsJs ? [`shared/${statsJs}`] : []), ...Object.values(hashed).map((f) => `${APP}/${f}`),
  "icons/icon.v2.svg", "icons/favicon.v2.ico", "manifest.webmanifest"];
const entry = (url) => `  {"url":"${url}","revision":"${md5(readFileSync(join(DIST, url)))}"},\n`;
sw = replaceOnce(sw, /\{"url":"index\.html","revision":"[0-9a-f]{32}-([^"]+)"\}/,
  (_, v) => `{"url":"index.html","revision":"${md5(Buffer.from(page))}-${v}"}`, "index.html entry in service-worker.js");
sw = insertAt(sw, "var MANIFEST = [\n", ours.map(entry).join(""), "after");
// Every MANIFEST entry must exist in dist/, or the worker's install fails and
// offline use silently stops. Entries can also carry an "integrity" value,
// which the worker enforces; upstream doesn't use it yet, and if it starts
// to, our files would need one too.
const listStart = sw.indexOf("var MANIFEST = [");
const list = sw.slice(listStart, sw.indexOf("];", listStart));
if (/"integrity"/.test(list)) throw new Error("service-worker.js entries now carry integrity values; add them for our files in tools/build.mjs");
let swCount = 0;
for (const m of list.matchAll(/\{"url":"([^"]+)","revision":"[^"]+"\}/g)) {
  swCount++;
  if (!existsSync(join(DIST, m[1]))) throw new Error(`service-worker.js lists ${m[1]}, which isn't in dist/`);
}
if (swCount < ours.length + 20) throw new Error("service-worker.js's MANIFEST looks different; check tools/build.mjs");
writeFileSync(join(DIST, "service-worker.js"), sw);

// 7. _headers, with a CSP hash for each inline script in draw.io's pages.
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const all = walk(DIST);
const hashes = new Set();
for (const file of all.filter((f) => f.endsWith(".html"))) {
  const html = readFileSync(file, "utf8");
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const [, attrs, code] = m;
    if (/\bsrc=/.test(attrs) || /application\/json/.test(attrs) || !code.trim()) continue;
    hashes.add(`'sha256-${createHash("sha256").update(code, "utf8").digest("base64")}'`);
  }
}
writeFileSync(join(DIST, "_headers"), fill(readFileSync(join(PUB, "_headers"), "utf8"), {
  SCRIPT_HASHES: [...hashes].map((h) => " " + h).join(""),
}));

// 8. Cloudflare Workers static assets limits: 20,000 files, 25 MiB each.
const big = all.filter((f) => statSync(f).size > 25 * 1024 * 1024);
if (big.length) throw new Error(`over Cloudflare's 25 MiB per-file limit: ${big.map((f) => relative(DIST, f)).join(", ")}`);
if (all.length > 20000) throw new Error(`${all.length} files is over Cloudflare's 20,000 file limit`);

// 9. Record what was built (also handy when debugging the live site).
writeFileSync(join(DIST, "upstream.json"), JSON.stringify({ ...up, built: new Date().toISOString() }, null, 2) + "\n");

console.log(`Built dist/ from draw.io ${up.tag}: ${count} upstream files (${all.length + 1} in all), ${hashed[`${APP}.css`]}, ${hashed[`${APP}.js`]}, shared/${miniJs}`);
