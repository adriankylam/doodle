# Doodle

Diagrams in the browser: flowcharts, UML, network diagrams, org charts and more. Doodle is the official [draw.io](https://www.drawio.com) web app in the shared adrianlam.com look, with everything that talks to an online service turned off, so diagrams never leave your device.

It replaces the self-hosted draw.io Docker container that served draw.adrianlam.com. This repo holds only the styling and a small build script: every build downloads draw.io's official release, checks its pinned checksum and adds the shared look around it. A weekly GitHub Action opens a PR when draw.io publishes a new release, so fixes and features arrive without keeping a fork.

## What it changes in draw.io

| | |
| --- | --- |
| **Privacy** | draw.io's offline mode (`offline=1`, plus `stealth=1` and `lockdown=1`): files are saved to your device or to the browser's own storage. Google Drive, OneDrive, Dropbox, GitHub, GitLab and Trello, the export server, icon search, collaboration, AI and logging are off, set in `js/PreConfig.js` after draw.io reads the address so a link can't turn them back on. The Content-Security-Policy only lets the page connect to its own site, as a backstop. PDF export uses the browser's print dialog; PNG, SVG and JPEG are made in the browser. |
| **Offline** | draw.io's own service worker precaches the app. The build adds our files to its list, so Doodle works with no connection after the first visit. |
| **Look** | The shared app switcher (with the theme toggle and `?` shortcuts dialog), the live shared stylesheet, and `doodle/doodle.css`, which points draw.io's interface colours at the shared tokens. Diagrams keep their own colours. |
| **Theme** | draw.io's dark mode follows the shared light / dark / system toggle, and draw.io's own Appearance setting moves the toggle (`doodle/doodle.js`). |
| **Branding** | Doodle's dog icon replaces draw.io's logo in the corner, on the loading screen and as the favicon; the window title says Doodle. draw.io asks that its name and logo aren't used in ways that suggest endorsement, so credit is plain text in the `?` dialog and `/NOTICE.txt`. No GitHub links. |
| **Left out** | draw.io's Java server (`WEB-INF/`), source maps, and the Teams, OneDrive and monday.com integration pages. |

`?solo` hides the switcher, like in the other apps.

## Build and run locally

Needs Node 22.

```sh
node tools/build.mjs        # downloads the release in upstream.json to .cache/, verifies it, writes dist/
node tools/serve.mjs        # serves dist/ with its real _headers at http://127.0.0.1:8787/
```

| Path | What it is |
| --- | --- |
| `upstream.json` | The draw.io release in use: tag, commit, `draw.war` URL and SHA-256 |
| `tools/build.mjs` | Builds `dist/`: draw.io's files unchanged, plus our page blocks, config hooks, service worker list, `_headers` and the Cloudflare size checks |
| `tools/update-upstream.mjs` | Points `upstream.json` at a newer release (what the weekly Action runs) |
| `public/index.html` | The head and body blocks inserted into draw.io's page (a real page, so the shared style check can read it) |
| `public/drawio/` | Our `PreConfig.js` and `PostConfig.js`, draw.io's hooks for self-hosted copies |
| `public/doodle/` | `doodle.css` (colours) and `doodle.js` (theme sync), served under content-hashed names |
| `public/_headers` | Caching and the Content-Security-Policy (template) |
| `public/shared/` | The shared mini-apps script (see below). Don't edit here |
| `public/icons/` | The Doodle icon set |
| `public/NOTICE.txt`, `public/licenses/` | draw.io's licence, credit and the list of changes |

If draw.io ever changes one of the places the build edits (its page, its config hooks or its service worker list), the build stops with a message instead of shipping a half-configured app.

## Tests

```sh
node .github/mini-style-check.mjs
node tools/build.mjs
npm install --no-save playwright-core
node .github/smoke.mjs
```

The smoke test opens the build in headless Chrome under the real headers. It checks that offline mode and every service switch are forced on even when the address asks otherwise, that drawing and SVG export work, that nothing is fetched from any other site (adrianlam.com's stylesheet aside), the switcher, `?` dialog and theme sync, `?solo`, the phone layout, and that the service worker caches the app and it reloads offline. GitHub Actions runs it on every push, with `wrangler deploy --dry-run`.

## Updating draw.io

`.github/workflows/upstream.yml` runs every Monday morning (Sydney). When draw.io has a new release it updates `upstream.json` and the licence copy, builds, runs the smoke test and opens a "draw.io X.Y.Z" PR. Nothing merges by itself; merging deploys. It needs **Settings > Actions > General > Allow GitHub Actions to create and approve pull requests**. Run it by hand from the Actions tab, optionally with a tag.

## Deploy

The Cloudflare Worker `doodle` (static assets only, `wrangler.jsonc`), deployed by Workers Builds from `main` with the build command `node tools/build.mjs`. There is no workers.dev address and no preview URLs. Workers Builds doesn't build other branches, so check a branch with `npx wrangler deploy --dry-run`. The build is about 3,300 files; the largest is 21 MB, under Cloudflare's 25 MiB per-file limit (the build checks both limits).

## Shared look

The switcher, `?` shortcuts dialog, theme toggle and colours come from Adrian's shared mini-apps template ([mini-apps-shared](https://github.com/adriankylam/mini-apps-shared), private). `public/shared/` is a copy made by its `sync.sh`, with the template version in the file names. The stylesheet and the app list load live from [adrianlam.com](https://github.com/adriankylam/adrianlam.com). The icon comes from the template's `icons/gen.py`.

## Credits and licence

draw.io is © JGraph Ltd and draw.io AG, under the Apache License 2.0 (`public/licenses/drawio-LICENSE.txt`); the changes made to its files are listed in `public/NOTICE.txt`, which the site serves. draw.io is a registered EU trademark of draw.io AG; Doodle is an independent copy, not affiliated with or endorsed by draw.io. The stencil and icon libraries keep their own terms (`/stencils/LICENSE` and friends in the release). The build scripts, styles and Doodle's own files in this repo are MIT.
