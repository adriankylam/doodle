// Smoke test: serve dist/ under its real headers, open it in Chrome and check
// that draw.io starts in offline mode under our CSP, that nothing is fetched
// from anywhere but this site (and adrianlam.com for the shared look), that
// the shared switcher, theme and shortcuts work and drive draw.io's dark
// mode, and that the service worker installs and reloads the app offline.
//
//   CHROME=$(which google-chrome) node .github/smoke.mjs   (CI)
//   node .github/smoke.mjs                                  (with playwright installed)
//   SHOTS=dir node .github/smoke.mjs                        (also save screenshots)
import { start } from "../tools/serve.mjs";

let pw;
try { pw = await import("playwright-core"); } catch { pw = await import("playwright"); }
const chromium = pw.chromium || pw.default.chromium;

const PORT = 8790;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const BASE = `${ORIGIN}/`;
const server = await start(PORT);
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const shot = (page, name) => process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : null;

// adrianlam.com only lets https://*.adrianlam.com frame its app list, so from
// 127.0.0.1 that refusal is expected; on the real domain the list shows. From
// GitHub's runners Cloudflare may also answer adrianlam.com with a 403.
// "Failed to load resource" messages don't name the URL, so failed responses
// are checked by URL instead (bad, below).
const expected = (e) => /^Framing 'https:\/\/adrianlam\.com\/'.*frame-ancestors/.test(e) ||
  /^Refused to display 'https:\/\/adrianlam\.com\/' in a frame/.test(e) ||
  /^Failed to load resource/.test(e);

async function open(url, opts = {}, context = browser) {
  const page = await context.newPage({ viewport: { width: 1280, height: 800 }, ...opts });
  const errors = [];
  const outside = [];
  const bad = [];
  page.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith(ORIGIN)) bad.push(`${r.status()} ${r.url()}`); });
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => {
    const u = r.url();
    if (!u.startsWith(ORIGIN) && !/^(data|blob):/.test(u) && !u.startsWith("https://adrianlam.com/")) outside.push(u);
  });
  await page.goto(url);
  await page.waitForFunction(() => window.Doodle && Doodle.ui() && document.querySelector(".geDiagramContainer"), null, { timeout: 60000 });
  return { page, errors, outside, bad };
}

try {
  // 1. draw.io starts, in offline mode, with every online service off, even
  //    when the address asks for them.
  const { page, errors, outside, bad } = await open(BASE + "?offline=0&stealth=0&gapi=1&od=1&db=1&gh=1&gl=1&tr=1");
  const params = await page.evaluate(() => ({ ...urlParams }));
  check(params.offline === "1" && params.stealth === "1" && params.lockdown === "1", "offline, stealth and lockdown forced on");
  check(["gapi", "od", "db", "gh", "gl", "tr"].every((k) => params[k] === "0"), "Google Drive, OneDrive, Dropbox, GitHub, GitLab, Trello off");
  check(await page.evaluate(() => window.EXPORT_URL === null && !EditorUi.enableLogging), "no export server, no logging");
  check(await page.evaluate(() => [...document.querySelectorAll('script[src*="mini-stats"]')].every((s) => s.dataset.paths === "only")),
    "page-view counter (if loaded) sends paths only");
  check(await page.evaluate(() => Doodle.ui().isOffline() && !Doodle.ui().isRemoteExportEnabled()), "draw.io reports offline, no remote export");
  const title = await page.title();
  check(/^(Untitled Diagram - )?Doodle$/.test(title), `window title says Doodle (${title})`);

  // 2. Draw something and export it, all in the browser.
  const svg = await page.evaluate(() => {
    const ui = Doodle.ui(), g = ui.editor.graph, parent = g.getDefaultParent();
    g.getModel().beginUpdate();
    try {
      const a = g.insertVertex(parent, null, "Hello", 300, 200, 140, 60, "rounded=1;whiteSpace=wrap;");
      const b = g.insertVertex(parent, null, "World", 300, 340, 140, 60, "rounded=1;fillColor=#dae8fc;strokeColor=#6c8ebf;");
      g.insertEdge(parent, null, "", a, b);
    } finally { g.getModel().endUpdate(); }
    return mxUtils.getXml(g.getSvg());
  });
  check(/Hello/.test(svg) && /World/.test(svg), "draws shapes and exports SVG locally");
  await shot(page, "light");

  // 3. The shared look.
  check(await page.locator(".mini-apps--corner summary").isVisible(), "app switcher visible");
  check(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--mini-accent").trim() !== ""), "live shared stylesheet loaded");
  const panel = await page.evaluate(() => getComputedStyle(document.querySelector(".geEditor")).backgroundColor);
  check(panel === "rgb(255, 255, 255)", `draw.io panels use the shared surface (${panel})`);
  check(await page.locator(".doodle-brand").isVisible() && !(await page.locator(".geAppIcon").isVisible()), "Doodle icon + name in place of draw.io's logo");
  check((await page.locator(".doodle-brand .mini-brand-name").innerText()) === "Doodle", "header says Doodle");
  const gap = await page.evaluate(() => document.querySelector(".geFilename").getBoundingClientRect().left - document.querySelector(".doodle-brand").getBoundingClientRect().right);
  check(gap > 4 && gap < 60, `diagram name follows the brand (${Math.round(gap)}px gap)`);
  const overlap = await page.evaluate(() => {
    const s = document.querySelector(".mini-apps summary").getBoundingClientRect();
    return [...document.querySelectorAll(".geMenubarContainer *, .geToolbarContainer a, .geToolbarContainer button")]
      .filter((el) => el.offsetParent && el.children.length === 0)
      .some((el) => { const r = el.getBoundingClientRect(); return r.right > s.left && r.left < s.right && r.bottom > s.top && r.top < s.bottom; });
  });
  check(!overlap, "switcher doesn't cover draw.io's menus or toolbar");
  check(!(await page.evaluate(() => [...document.querySelectorAll("a[href*='github.com']")].some((a) => a.offsetParent))), "no visible GitHub links");

  await page.locator(".mini-apps--corner summary").click();
  await page.waitForSelector(".mini-apps-menu iframe", { state: "visible" });
  await page.waitForTimeout(2000);
  const fs = errors.filter((e) => /directive: "frame-src/.test(e));
  check(fs.length === 0, `our CSP lets the switcher's iframe load${fs.length ? ": " + fs.join(" | ") : ""}`);
  await page.locator(".mini-apps--corner summary").click();

  await page.keyboard.press("Shift+Slash");
  check(await page.locator("dialog.mini-help").isVisible().catch(() => false), "? opens the shortcuts dialog");
  check(/draw\.io/.test(await page.evaluate(() => document.querySelector(".mini-help")?.innerText || "")), "draw.io credit in the shortcuts dialog");
  await page.keyboard.press("Escape");

  // 4. The shared toggle drives draw.io's dark mode, and back.
  await page.evaluate(() => MiniTheme.set("dark"));
  check(await page.evaluate(() => document.body.classList.contains("geDarkMode")), "dark toggle -> draw.io dark mode");
  const dark = await page.evaluate(() => getComputedStyle(document.querySelector(".geEditor")).backgroundColor);
  // The shared dark surface comes from the live stylesheet (Kennel > Sites > Style can change it).
  const surface = await page.evaluate(() => { const t = document.createElement("div"); t.style.background = "var(--mini-surface)"; document.body.append(t); const c = getComputedStyle(t).backgroundColor; t.remove(); return c; });
  check(dark === surface, `dark panels are the shared dark surface (${dark}, expected ${surface})`);
  await shot(page, "dark");
  await page.evaluate(() => MiniTheme.set("light"));
  check(await page.evaluate(() => !document.body.classList.contains("geDarkMode")), "light toggle -> draw.io light mode");
  await page.evaluate(() => Doodle.ui().setAndPersistDarkMode(true));
  check(await page.evaluate(() => MiniTheme.get()) === "dark", "draw.io's dark mode setting -> shared toggle");
  await page.evaluate(() => Doodle.ui().setAndPersistDarkMode("auto"));
  check(await page.evaluate(() => MiniTheme.get()) === "system", "draw.io's automatic setting -> shared system mode");

  check(bad.length === 0, `no failed requests to the site${bad.length ? ": " + bad.join(" | ") : ""}`);
  check(outside.length === 0, `nothing fetched from other sites${outside.length ? ": " + outside.join(" | ") : ""}`);
  const csp = errors.filter((e) => /Content Security Policy|Refused to/i.test(e) && !expected(e));
  check(csp.length === 0, `no CSP violations${csp.length ? ": " + csp.join(" | ") : ""}`);
  const other = errors.filter((e) => !/Content Security Policy|Refused to/i.test(e) && !expected(e));
  check(other.length === 0, `no console errors${other.length ? ": " + other.join(" | ") : ""}`);
  await page.close();

  // 5. ?solo hides the switcher.
  const solo = await open(BASE + "?solo");
  check(!(await solo.page.locator(".mini-apps").isVisible()), "?solo hides the switcher");
  await solo.page.close();

  // 6. Phone width: switcher clear of draw.io's menus.
  const phone = await open(BASE, { viewport: { width: 390, height: 800 } });
  const clear = await phone.page.evaluate(() => {
    const s = document.querySelector(".mini-apps summary").getBoundingClientRect();
    const hits = [...document.querySelectorAll(".geMenubarContainer *")].filter((el) => el.offsetParent && el.children.length === 0 && el.textContent.trim())
      .filter((el) => { const r = el.getBoundingClientRect(); return r.right > s.left + 1 && r.left < s.right && r.bottom > s.top + 1 && r.top < s.bottom; });
    return hits.map((el) => el.className + ":" + el.textContent.slice(0, 20));
  });
  check(clear.length === 0, `phone: menus clear of the switcher${clear.length ? ": " + clear.join(" | ") : ""}`);
  await shot(phone.page, "phone");
  await phone.page.close();

  // 7. Offline: the service worker precaches the app (our files included) and
  //    the editor reloads with no network. (draw.io installs it on a second
  //    visit; enableSW=1 does it on the first.)
  const ctx = await browser.newContext();
  const sw = await open(BASE + "?enableSW=1", {}, ctx);
  const state = await sw.page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const w = reg.active;
    if (w.state !== "activated") await new Promise((r) => w.addEventListener("statechange", () => w.state === "activated" && r()));
    const keys = (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat();
    return { state: w.state, keys };
  });
  check(state.state === "activated", "service worker activated");
  for (const f of ["index.html", "js/PreConfig.js", "js/PostConfig.js", "js/app.min.js", "shared/mini.", "doodle/doodle."]) {
    check(state.keys.some((k) => k.includes(`/${f}`)), `offline cache has ${f}`);
  }
  await sw.page.close();
  await ctx.setOffline(true);
  const off = await ctx.newPage();
  await off.goto(BASE);
  const offOk = await off.waitForFunction(() => window.Doodle && Doodle.ui() && document.querySelector(".geDiagramContainer"), null, { timeout: 30000 }).then(() => true, () => false);
  check(offOk, "editor loads offline");
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}

if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
console.log("\nall smoke checks passed");
