#!/usr/bin/env node
// Points upstream.json at draw.io's newest GitHub release.
//
//   node tools/update-upstream.mjs            newest release
//   node tools/update-upstream.mjs v32.9.0    a specific tag
//
// Downloads the release's draw.war, checks it against the SHA-256 digest
// GitHub publishes for the asset (when there is one), records the checksum in
// upstream.json and refreshes public/licenses/drawio-LICENSE.txt from that
// tag. Prints changed=true|false (and version=…) for GitHub Actions.
// Set GITHUB_TOKEN to avoid the API's anonymous rate limit.
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(ROOT, "upstream.json");
const current = JSON.parse(readFileSync(file, "utf8"));
const api = `https://api.github.com/repos/${current.repo}`;
const headers = { Accept: "application/vnd.github+json", "User-Agent": "doodle-upstream-check" };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

function output(vars) {
  for (const [k, v] of Object.entries(vars)) {
    console.log(`${k}=${v}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
  }
}

async function get(url, as = "json") {
  const res = await fetch(url, { headers, redirect: "follow" });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return as === "json" ? res.json() : as === "text" ? res.text() : Buffer.from(await res.arrayBuffer());
}

const tag = process.argv[2];
const WAR = "draw.war";
const warOf = (r) => (r.assets || []).find((a) => a.name === WAR);
const isOut = (r) => !r.draft && !r.prerelease;

// The newest release that has a draw.war. A release can be published before (or without) its
// draw.war, so a new one that lacks it is skipped with a warning and looked at again next week.
async function newest() {
  const latest = await get(`${api}/releases/latest`);
  if (warOf(latest)) return latest;
  const names = (latest.assets || []).map((a) => a.name).join(", ") || "none";
  const days = (Date.now() - Date.parse(latest.published_at)) / 86400000;
  console.log(`::warning::${latest.tag_name} has no ${WAR} (its files: ${names}). Using the newest release that has one.`);
  const list = await get(`${api}/releases?per_page=30`);
  const found = list.filter((r) => isOut(r) && warOf(r)).sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))[0];
  // Fail once it looks permanent, so draw.io dropping or renaming the file doesn't go unnoticed.
  if (!found || (found.tag_name === current.tag && days > 30)) throw new Error(`No newer draw.io release has ${WAR} (${latest.tag_name} has: ${names})`);
  return found;
}

const release = tag ? await get(`${api}/releases/tags/${tag}`) : await newest();
if (!isOut(release)) throw new Error(`${release.tag_name} is a draft or prerelease`);
if (release.tag_name === current.tag || (!tag && older(release.tag_name, current.tag))) { output({ changed: false, version: current.version }); process.exit(0); }

function older(a, b) {
  const [x, y] = [a, b].map((v) => v.replace(/^v/, "").split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
}

const asset = warOf(release);
if (!asset) throw new Error(`${release.tag_name} has no ${WAR} asset`);
console.log(`Downloading ${asset.browser_download_url}`);
const war = await get(asset.browser_download_url, "buffer");
const sha256 = createHash("sha256").update(war).digest("hex");
if (asset.digest && asset.digest !== `sha256:${sha256}`) throw new Error(`checksum mismatch: GitHub says ${asset.digest}, got sha256:${sha256}`);

const version = release.tag_name.replace(/^v/, "");
// Keep the download where build.mjs looks for it.
mkdirSync(join(ROOT, ".cache"), { recursive: true });
writeFileSync(join(ROOT, ".cache", `drawio-${version}.war`), war);

const ref = await get(`${api}/git/ref/tags/${release.tag_name}`);
let commit = ref.object.sha;
if (ref.object.type === "tag") commit = (await get(`${api}/git/tags/${commit}`)).object.sha;

const next = {
  repo: current.repo,
  version,
  tag: release.tag_name,
  commit,
  asset: asset.name,
  url: asset.browser_download_url,
  sha256,
  size: war.length,
};
writeFileSync(file, JSON.stringify(next, null, 2) + "\n");

const licence = await get(`https://raw.githubusercontent.com/${current.repo}/${release.tag_name}/LICENSE`, "text");
writeFileSync(join(ROOT, "public", "licenses", "drawio-LICENSE.txt"), licence);

output({ changed: true, version, previous: current.version });
