# animaEngine website

The source of **[animaengine.eu](https://animaengine.eu)**, the official website of
[animaEngine](https://github.com/Alexandru2984/animaEngine) — a Rust desktop overlay
that puts animated characters on Linux (and, as a preview, Windows) desktops.

The site is built with [Astro](https://astro.build) as static files and served by
[Cloudflare Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/).
There is no server, no database, no tracking and no third-party script. One tiny Worker
handles byte-range requests for the video clips (see [Why there is a Worker](#why-there-is-a-worker));
everything else is plain files.

## Contents

- [What is in the site](#what-is-in-the-site)
- [Requirements](#requirements)
- [Getting started](#getting-started)
- [Commands](#commands)
- [Architecture](#architecture)
- [Downloads and GitHub Releases](#downloads-and-github-releases)
- [The Android preview](#the-android-preview)
- [Automatic updates](#automatic-updates)
- [When animaEngine releases a new version](#when-animaengine-releases-a-new-version)
- [Download statistics](#download-statistics)
- [Content](#content)
- [Assets](#assets)
- [Deploying to Cloudflare](#deploying-to-cloudflare)
- [Custom domain and www redirect](#custom-domain-and-www-redirect)
- [Testing and checks](#testing-and-checks)
- [Security](#security)
- [Performance](#performance)
- [Accessibility](#accessibility)
- [Known limitations](#known-limitations)

## What is in the site

| Route | Purpose |
|---|---|
| `/` | Homepage: hero with a real recording, features, clip showcase, compatibility, architecture, download section |
| `/features/` | Every shipped feature, grouped, plus the supported file formats |
| `/showcase/` | The four product clips, the screenshots (with a lightbox) and the ten built-in characters in all their states |
| `/download/` | Suggested download for the visitor's system, every file of the latest release with SHA-256, what is new in each app, verify and install steps, and the Android preview APK |
| `/docs/` | Documentation landing page; guides under `/docs/<slug>/` |
| `/changelog/` | Release notes of every GitHub release of the desktop app (Windows and Linux), newest first |
| `/changelog/android/` | Release notes of the Android app's previews, up to the one the download page offers |
| `/privacy/` | What the apps and the website collect (nothing); `#android` is the Android app's privacy policy, which its Google Play listing links to, so the URL must not change |
| `/404` | Custom not-found page (`dist/404.html`, served with status 404) |
| `/sitemap.xml`, `/robots.txt` | For search engines |

All public content is in English. Every product claim comes from the animaEngine
repository (README, `docs/`, `ROADMAP.md`, release notes) as of release 1.7.0; the
source of each data file is noted at its top.

## Requirements

- **Node.js 22.23.4 or newer** and npm. Development only — production needs no Node.
  The `nodejs` package of a distribution may be older (Ubuntu's is 22.22): install a
  current Node 22 another way, for example with nvm.
- **Optional:** `ffmpeg` (with libx264), only to regenerate the derived clips
  (`npm run assets:derive`). A normal build does not need it.
- **For deploying:** a Cloudflare account with access to the `animaengine.eu` zone.

Astro is pinned to an exact version, **7.4.14**, and moved on deliberately. Since 7.4.2
it requires Node 22.23.4 or newer; the GitHub Actions deploy installs the latest Node 22.

## Getting started

```bash
npm install
npm run dev          # http://localhost:4321
```

The dev server serves the site with hot reload. It does not apply `_headers` or the
range Worker; use `npm run preview` for a production-like run.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Astro dev server with hot reload |
| `npm run build` | Static production build into `dist/` |
| `npm run preview` | Build, then serve `dist/` through `wrangler dev` (real Workers runtime, `_headers`, 404 handling, range Worker) at http://localhost:8787 |
| `npm run preview:astro` | Serve `dist/` with Astro's simple static server |
| `npm run check` | Type-check `.astro`, `.ts` and the JSDoc-typed `.js`/`.mjs` files (`astro check`) |
| `npm test` | Unit tests (Vitest) |
| `npm run verify:dist` | Checks the built `dist/` (links, anchors, asset references, CSP compatibility, SEO tags, file-size limits) |
| `npm run validate` | `check` + `test` + `build` + `verify:dist` — run before every deploy |
| `npm run releases:sync` | Refresh release data and notes of both apps from the GitHub Releases API |
| `npm run android:preview -- <tag>` | Point the Android download at an Android release, after checking its APK (`--check`, `--clear`; see [The Android preview](#the-android-preview)) |
| `npm run downloads:stats` | Print GitHub's download counts per release and platform (`--json` for machine-readable output) |
| `npm run downloads:count` | Write the download figure the site shows to `src/data/download-count.json` (not committed) |
| `npm run assets:derive` | Regenerate the derived files from `site-assets/` |
| `npm run deploy:dry-run` | Build, verify, and bundle the Worker without uploading anything |
| `npm run deploy` | Build, verify and deploy to Cloudflare (needs `wrangler login`) |

## Architecture

```
astro.config.mjs        static output, trailing slashes, no inline CSS/JS
wrangler.jsonc          Cloudflare Workers Static Assets configuration
worker/                 the range-request Worker (video files only)
public/                 files served at fixed URLs: _headers, robots.txt, icons, OG image
site-assets/            original assets, never modified (see "Assets")
scripts/                maintenance scripts (plain Node ESM, no TypeScript loader needed)
  sync-releases.mjs     GitHub Releases -> src/data/releases.json + src/content/changelog/,
                        and the Android app's -> src/data/android-releases.json + src/content/changelog-android/
  android-preview.mjs   an Android release -> src/data/android-preview.json
  derive-assets.mjs     site-assets -> public/ copies and 720p H.264 clips
  verify-dist.mjs       post-build checks
src/
  content.config.ts     content collections: docs, changelog, androidChangelog
  content/docs/         hand-written guides (Markdown)
  content/changelog/    release notes (generated — do not edit)
  content/changelog-android/  the Android app's release notes (generated — do not edit)
  data/                 product facts: site.ts, features.ts, platforms.ts, architecture.ts, media.ts, android.ts,
                        releases.json, android-releases.json, android-preview.json
  lib/                  logic: os-detect.ts, downloads.ts, releases.ts, release-manifest.js, android-preview.ts,
                        apk-signing.js, …
  components/           Astro components (one per UI piece)
  layouts/              BaseLayout (head, SEO, header, footer), DocsLayout
  pages/                one file per route
  scripts/              small client scripts (bundled, no framework)
  styles/global.css     design tokens and base styles
tests/                  Vitest unit tests
```

Key decisions:

- **Static first.** Every page is prerendered. All the site's JavaScript together is
  about 25 KB, split per page; nothing is hydrated by a framework.
- **Progressive enhancement.** Without JavaScript every page works: clips have native
  controls, the clip list uses links and CSS `:target`, the download page lists every
  file with direct links, and the mobile menu is a native `popover`. Scripts add OS
  detection, the characters, the play/pause buttons, tabs, the lightbox and the model
  sheet.
- **Content separate from presentation.** Product facts live in `src/data/*.ts` and
  Markdown in `src/content/`; components only render them.
- **No inline code.** Astro is configured to emit every script and stylesheet as a
  hashed file, Markdown code is highlighted with Prism (classes, not inline styles),
  and data for scripts is passed in non-executed `<script type="application/json">`
  blocks. This keeps the CSP at `script-src 'self'; style-src 'self'`.
- **The dusk desktop.** The design (colours sampled from the app's own wallpaper,
  Bricolage Grotesque and Atkinson Hyperlegible Next, self-hosted) and the character
  animation system are documented in [DESIGN.md](DESIGN.md).

### The characters

The homepage hero, the edge of the download section and the 404 page are small scenes in
which animaEngine's built-in characters live, drawn from the app's own sprite sheets:

- `src/components/Stage.astro` renders the sky and hills and passes the cast to
  `src/scripts/stage.ts`, which moves DOM sprites with one `requestAnimationFrame` loop
  per stage (stopped off screen, in background tabs and while everyone sleeps).
- `src/lib/stage/actor.ts` is the behaviour (fall, land, idle, walk, hop, drift, sleep)
  and `src/lib/stage/hills.ts` the ground; both are pure and unit-tested.
- `src/data/stage.ts` re-encodes the sheets as WebP at build time and holds the lines the
  characters say when clicked.
- To change who appears where, edit the `cast` arrays in `src/pages/index.astro` and
  `src/pages/404.astro`.

### Why there is a Worker

Cloudflare Workers Static Assets answers a `Range` request with the whole file and
status 200. Safari, and every browser on iOS, will not play a `<video>` unless the
server answers `Range: bytes=0-1` with `206 Partial Content`. Without help the clips
would not play there.

`worker/index.ts` (about 30 lines, plus `worker/range.ts`) runs **only** for
`/_astro/*.mp4` and `/_astro/*.webm` (`assets.run_worker_first` in `wrangler.jsonc`).
It fetches the file from the `ASSETS` binding and returns the requested bytes. All
other requests are served by the asset layer without invoking any code, and keep
the headers from `_headers` (the binding applies them to the video responses too).

If Cloudflare adds range support to static assets, delete `main`, `assets.binding`
and `assets.run_worker_first` from `wrangler.jsonc` and remove `worker/`.

## Downloads and GitHub Releases

The download buttons link straight to files on
[GitHub Releases](https://github.com/Alexandru2984/animaEngine/releases). The site
never calls GitHub at runtime; it builds from a committed manifest:

1. `npm run releases:sync` calls the public GitHub REST API
   (`/repos/Alexandru2984/animaEngine/releases` and `/tags`, with pagination),
   skips drafts, downloads each release's `SHA256SUMS-<tag>.txt`, and cross-checks
   every digest against GitHub's own `digest` field — a mismatch aborts the sync.
2. It writes `src/data/releases.json` (versions, files, sizes, SHA-256, URLs) and one
   Markdown file per release into `src/content/changelog/`. Relative links in the
   release notes are rewritten to the repository at that tag.
3. The build validates the manifest with a schema (`src/lib/releases.ts`); a manifest
   with links outside `https://github.com/` or malformed digests fails the build.

The same run reads the `android-v*` releases of
[the Android app's repository](#the-android-preview) into `src/data/android-releases.json`
and `src/content/changelog-android/`, for `/changelog/android/`. Both repositories are read
before anything is written.

On a network error, an API error or a rate limit, the sync prints the reason and
changes nothing. When GitHub has nothing new, every file stays byte-for-byte the same
(`updatedAt` in the manifest only moves when the release data changes), so automated
runs have nothing to commit. An empty release list is refused unless `--allow-empty` is passed.
`GITHUB_TOKEN` (optional) raises the API limit from 60 to 5,000 requests an hour;
`--dry-run` shows what would change.

How files are matched to platforms (`src/lib/downloads.ts`):

| File | Platform | Shown as |
|---|---|---|
| `*.AppImage` | Linux | AppImage (suggested on Linux) |
| `*.deb` | Linux | .deb package (suggested when the browser reveals a Debian-family distribution) |
| `*windows*-setup.exe` | Windows | Installer (suggested on Windows) |
| `*windows*.zip` | Windows | Portable ZIP |
| `*.apk` | — | Ignored in desktop releases: Android files come from [the Android app's repository](#the-android-preview) |
| `SHA256SUMS*` | — | Checksum list, linked from the download page |

`.rpm`, `.flatpak`, Linux `.tar.*`, `.msi`, `.dmg` and `.pkg` files, and `aarch64`/`arm64`
builds, are recognised too, so a future release that publishes them appears without
code changes. A file whose CPU architecture cannot be told from its name is not offered.

The latest stable release is the highest semantic version that is not a pre-release
and has at least one installable file. If there is none, the download page says so and
links to GitHub Releases. A platform without a file in the release shows its status
instead of a button: macOS "Not supported". Android has its own source, below: its card
offers the preview APK, or says "Coming soon" when no preview is published.

**OS detection** (`src/lib/os-detect.ts`) uses User-Agent Client Hints where the browser
offers them (Chromium), including the CPU architecture, and falls back to the User-Agent
string. Android, iOS/iPadOS (including iPads that report "Macintosh") and ChromeOS are
told apart from desktop systems; Android visitors are offered the preview APK, with its warning
(or told the Android version is coming soon, when there is none), iOS and ChromeOS visitors where
animaEngine runs. The result only chooses which file is suggested first;
nothing is downloaded until the visitor clicks, and every file stays listed. Visitors can
switch systems by hand.

## The Android preview

animaEngine for Android is a separate app, in its own repository:
[Alexandru2984/animeEngine_android](https://github.com/Alexandru2984/animeEngine_android)
("anime", not "anima"). Until it is on Google Play, the site offers its preview APK: the
build for 64-bit phones (`arm64-v8a`), signed by the owner, attached to a GitHub
pre-release tagged `android-v<version>` in that repository. The site never hosts it.

The download comes from one small entry, `src/data/android-preview.json`, rather than
from the release sync:

- the sync runs unattended every six hours, and the downloads it offers skip
  pre-releases; Android previews are pre-releases, and each one should reach the site
  only when someone has decided it should;
- the page shows the signing certificate's SHA-256, which GitHub's API does not give.

The sync does read the Android releases' notes and files, for `/changelog/android/` and
the "What's new" section of `/download/`, but the site shows only the notes of the
preview the entry offers and older ones (`upToOffered` in `src/lib/release-notes.ts`).
A test checks that the offered APK's SHA-256 is the one the sync read from GitHub.

`npm run android:preview -- android-v0.1.0-alpha.1` fills the entry. It reads that
release through the GitHub API and requires exactly one `*-arm64-v8a.apk` with its
`.sha256` beside it. It downloads both, and the APK's SHA-256 must match the `.sha256`
file and GitHub's own `digest` of the upload. It reads the certificate from the APK's
v2/v3 signature (`src/lib/apk-signing.js`), so the digest on the page is always the
certificate of the file people download. The certificate's subject (a name and a place)
is never read. On any mismatch it writes nothing.
`--dry-run` shows the entry without writing it; `--check` compares the committed entry
with GitHub again; `--clear` sets `preview` to `null`, and the site goes back to
"Coming soon" for Android. The build validates the entry (`src/lib/android-preview.ts`):
links must be files of that release in the Android repository.

The words come from the Android repository (`docs/android/site-download.md`,
`privacy-policy.md`, `README.md`) and live in `src/data/android.ts`,
`src/lib/site-downloads.ts` (the warning shown before every Android download button),
`src/pages/download.astro` (`#android-install`: before you install, permissions, checking
the file, good to know, problems) and `src/pages/privacy.astro` (`#android`).
`androidApp.playSigning` in `src/data/android.ts` chooses the sentence about moving to
Google Play: `'own-key'` if Google Play signs with the key that signs the website's APK,
`'google-key'` if Google made its own.

For a new Android preview:

1. In the Android repository, the owner tags the release, builds and signs the APK with
   `scripts/android-site-apk.sh` and publishes the pre-release with the APK and its
   `.sha256` (its `docs/android/release.md`).
2. Here: `npm run android:preview -- android-v<version>` and `npm run releases:sync`
   (for its notes), check `git diff`, then `npm run validate` and look at `/download/`
   and `/changelog/android/` with `npm run preview`.
3. Review the hand-written text above against the release, then commit and push.

## Automatic updates

`.github/workflows/deploy.yml` keeps the site in step with GitHub:

| Trigger | What happens |
|---|---|
| Push to `main` | Validate, then deploy what was pushed |
| `repository_dispatch` (`animaengine-release`) | Sync release data; if anything changed, commit it, validate, deploy |
| Every six hours (cron) | Same as above — the safety net if the dispatch is not set up |
| *Run workflow* in the Actions tab | Sync, validate, deploy |

Nothing is deployed unless `npm run validate` passes. Release-data commits are made by
`github-actions[bot]`; a push made by the workflow does not start another run.

**One-time setup:**

1. Cloudflare dashboard → *My Profile → API Tokens → Create Token* → template
   **Edit Cloudflare Workers**, limited to your account and the `animaengine.eu` zone.
2. Add two repository secrets (*Settings → Secrets and variables → Actions*), or with
   the GitHub CLI:
   ```bash
   gh secret set CLOUDFLARE_API_TOKEN       # paste the token when asked
   gh secret set CLOUDFLARE_ACCOUNT_ID      # the ID shown by `npx wrangler whoami`
   ```
3. Push this repository. From then on a push to `main` deploys.

**Instant updates on release (optional, recommended).** animaEngine's release workflow
opens a draft that a person publishes. Add this workflow to the **animaEngine**
repository (`.github/workflows/notify-website.yml`) so publishing a release tells this
repository straight away instead of waiting for the next six-hourly run:

```yaml
name: Notify website
on:
  release:
    types: [published]
permissions: {}
jobs:
  notify:
    runs-on: ubuntu-24.04
    steps:
      - name: Ask animaengine.eu to sync
        env:
          GH_TOKEN: ${{ secrets.WEBSITE_DISPATCH_TOKEN }}
        run: gh api repos/Alexandru2984/animaEngine_website/dispatches -f event_type=animaengine-release
```

`WEBSITE_DISPATCH_TOKEN` is a fine-grained personal access token with access to the
`animaEngine_website` repository only and the **Contents: Read and write** permission
(what the dispatches endpoint requires), stored as a secret in the animaEngine repository.

GitHub disables scheduled workflows in a public repository after 60 days without
activity; pushes and dispatches still work, and *Enable workflow* in the Actions tab
turns the schedule back on.

## When animaEngine releases a new version

With the automatic updates set up, the release data, download buttons, checksums,
version numbers and changelog update by themselves. By hand:

1. Publish the GitHub release with its files and `SHA256SUMS-<tag>.txt` as usual.
2. If the workflow is not set up, in this repository:
   ```bash
   npm run releases:sync
   git diff --stat            # releases.json and a new changelog entry
   npm run validate
   ```
3. Review what the release changes on the site and update the hand-written parts:
   - `src/data/features.ts` — new or changed features;
   - `src/data/platforms.ts` — support status (e.g. Windows leaving "preview",
     Flatpak or AUR becoming published);
   - `src/lib/site-downloads.ts` (`OS_INFO`) — per-platform notes on the download page;
   - `src/content/docs/*.md` — what the guides say, and `checkedAgainst` in each page's
     front matter. Commands that name a file of the release write `LATEST_DEB`,
     `LATEST_APPIMAGE` or `LATEST_SUMS`, which the build fills in from the latest stable
     release (`src/lib/release-tokens.ts`); a token with no such file fails the build;
   - the release named in `src/pages/docs/index.astro` ("checked against") and in
     `src/data/site.ts`.
4. Commit and push (the workflow deploys), or `npm run deploy` by hand.

The download page, the homepage download section, the version shown in the hero and
the changelog all update from the manifest automatically.

## Download statistics

The site tracks nobody: no cookies, no analytics, no click counting. Downloads are
counted where they happen — every button links to GitHub Releases, and GitHub keeps a
`download_count` for each file:

```bash
npm run downloads:stats          # per release, per file, per platform, total
npm run downloads:stats -- --json
```

The counts include automated downloads (mirrors, CI, bots) and repeated downloads, and
the totals leave out the `SHA256SUMS` files.

**On the site.** The homepage hero and the download page show the total rounded *down* to
the hundred ("downloaded over 1,100 times"), and nothing while it is under 100. Rounding
keeps the figure honest given the automated downloads, and it is called downloads, never
users. The figure is fetched at build time by `npm run downloads:count`
(`scripts/fetch-download-count.mjs`, logic in `src/lib/download-count.js`) into
`src/data/download-count.json`, which is git-ignored: no commits, no request from the
visitor's browser. `npm run deploy` fetches it first; a failed fetch keeps the previous
figure or shows none, and never fails a build. In CI every run fetches it, and the
scheduled run redeploys when the rounded figure differs from the one on the live site
(read from the `data-downloads-floor` attribute in the hero), so the site moves on in
steps of a hundred.

There are no reviews or star ratings on the site on purpose: hosting reviews would need a
server, a database and moderation, and GitHub stars are linked, not counted, until the
number speaks for itself. Real quotes, with permission and a link to their source, can be
added once there are some (for example from GitHub Discussions). For visits to the site itself, Cloudflare's
dashboard (*Analytics & Logs* for the zone, *Metrics* for the Worker) shows requests and
visitors from its own logs, with nothing added to the pages.

## Content

- **Docs** are Markdown files in `src/content/docs/` with `title`, `description`, `order`,
  `sources` (links to the upstream documents) and `checkedAgainst` (the release they were
  checked against). They are adapted from the animaEngine repository; the repository stays
  the reference, and each page says so.
- **Changelog** entries are generated — edit the release on GitHub and re-sync instead.
- **Features, platforms, architecture** are typed data in `src/data/`. Strings may use
  `backticks` for code; `InlineText.astro` renders them as `<code>`.
- **Benchmarks:** `src/data/architecture.ts` has an empty `benchmarks` list. Add an entry
  only with a reproducible method and a public source; the homepage shows a table as soon
  as the list is not empty.

## Assets

`site-assets/` holds the original assets (characters, clips, screenshots, icons, social
previews, press kit). **They are never modified or renamed.** Only what the site uses ends
up in the build:

- Screenshots, posters and character drawings are imported from `site-assets/` in
  `src/data/media.ts` and optimised by Astro at build time (AVIF/WebP at several widths,
  JPEG fallback); unused originals are not emitted.
- The clips' WebM (VP9, 720p) files are used as they are. `npm run assets:derive` makes
  720p H.264 MP4s (`src/assets/derived/clips/`, about half the size of the provided
  1080p MP4s); they are offered first, with the WebM as an alternative for browsers
  without H.264.
- Files that need a stable URL (favicon, icons, web manifest, the Open Graph image) are
  copied by the same script into `public/`.
- Derived files are committed, so a build needs no ffmpeg. The press kit, the per-language
  Open Graph images, the sprite sheets other than the cat's, the 1080p clips and the group
  pictures are not used.

Every built file is far below Cloudflare's 25 MiB per-file limit (the largest is about
230 KB); `verify:dist` enforces the limit. Installers are never part of the site — they
are downloaded from GitHub.

## Deploying to Cloudflare

The Worker is named `animaengine-website` and targets Workers Static Assets (not Pages).

```bash
npx wrangler login            # once, opens the browser
npm run deploy:dry-run        # build, verify, bundle; uploads nothing
npm run deploy                # build, verify, upload
```

The first deploy makes the site available at
`https://animaengine-website.<your-subdomain>.workers.dev`. Check it there, then attach
the custom domain.

`compatibility_date` is `2026-11-10`. `observability` is off because the Worker runs
only for video requests and logs nothing; turn it on in `wrangler.jsonc` if needed.

## Custom domain and www redirect

`animaengine.eu` is the canonical host: every page's `<link rel="canonical">`, the
sitemap and the Open Graph URLs use it.

**Attach the apex domain** (the `animaengine.eu` zone is already on Cloudflare):

- Dashboard: *Workers & Pages → animaengine-website → Settings → Domains & Routes →
  Add → Custom domain →* `animaengine.eu`. Cloudflare creates the DNS record and the
  certificate.
- Or in `wrangler.jsonc`, uncomment the `routes` block
  (`{ "pattern": "animaengine.eu", "custom_domain": true }`) and run `npm run deploy`.

A custom domain cannot be attached while another DNS record exists for the same name;
remove a conflicting `A`/`AAAA`/`CNAME` for `animaengine.eu` first (for example, one
left from GitHub Pages).

**Redirect `www.animaengine.eu` to the apex** with a zone rule, not with the Worker:

1. DNS: add a proxied record for `www` (for example `AAAA www 100::`, proxied), so
   requests reach Cloudflare.
2. *Rules → Redirect Rules → Create rule*: when *Hostname equals* `www.animaengine.eu`,
   *Dynamic* redirect to `concat("https://animaengine.eu", http.request.uri.path)`,
   status **301**, *Preserve query string* on.

**Afterwards:** set `"workers_dev": false` in `wrangler.jsonc` and deploy again, so the
site is reachable under one hostname only. Optionally enable *Always Use HTTPS* on the
zone.

Status (10 November 2026): the apex custom domain is attached (`routes` in
`wrangler.jsonc`). The `www` record and redirect rule are set up in the dashboard; *Always Use HTTPS* is on;
`workers_dev` is off in `wrangler.jsonc`.

## Testing and checks

```bash
npm run validate
```

- **Unit tests** (`tests/`, Vitest): OS detection from real User-Agent strings and client
  hints, including failing or hanging hint lookups; asset classification with the real
  1.5.1 file names and future formats; reading signing certificates out of an APK's
  signing block, and the Android preview entry's validation; latest-stable selection; the suggestion for every
  kind of system (Linux, Debian-family, Fedora, Windows, macOS, ARM, phones, unknown, no
  release); SHA-256 list parsing and digest cross-checks; manifest normalisation and schema
  validation; release-notes processing; the range Worker's parsing and responses; and
  sanity checks on the committed manifest.
- **`verify:dist`** checks the built site: internal links and `#anchors`, image, video,
  script, stylesheet and CSS `url()` references, URLs inside JSON data, sitemap entries,
  one `<h1>` and the SEO tags on every page, no inline scripts/styles/handlers, no off-site
  assets, file sizes and counts, unreferenced build files.
- **Browser checks** are not automated in this repository. To measure, run
  `npm run preview` and point Lighthouse at `http://localhost:8787/`.

## Security

- **Headers** (`public/_headers`, applied to every response including the videos):
  `Content-Security-Policy` (`default-src 'none'`, everything else `'self'`,
  `frame-ancestors 'none'`, `form-action 'none'`, `base-uri 'none'`),
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: strict-origin-when-cross-origin`, a restrictive `Permissions-Policy`,
  `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy: same-origin`, and
  `Strict-Transport-Security: max-age=31536000` (without `includeSubDomains`; add it, and
  consider preload, only once every subdomain is HTTPS).
- In `_headers`, the first rule that sets a header replaces Cloudflare's default and a
  later rule setting the same header **appends** to it. `Cache-Control` is therefore set
  only in path-specific rules.
- No cookies, no storage, no analytics, no third-party requests. External links use
  `rel="noopener noreferrer"`. No secrets are needed to build; `GITHUB_TOKEN` is optional
  and only read by the sync script on your machine.
- If Cloudflare security features that set cookies (such as Bot Fight Mode challenges)
  are enabled on the zone, update the privacy page accordingly.

## Performance

- Static HTML, about 25 KB of JavaScript in total (per page less), CSS split per page.
- Images: AVIF/WebP with `srcset`, explicit dimensions, lazy loading below the fold.
- The two Latin font files are preloaded (77 KB + 34 KB); the showcase preloads its first
  clip poster.
- Clips are not downloaded until they are about to play: `preload="none"`, played only
  while at least half visible, paused off screen and in background tabs, never
  auto-played under `prefers-reduced-motion`.
- Character sprite sheets (~27 KB each as WebP) load after the page's `load` event: the
  hero needs four to seven depending on screen size, the model sheet loads one sheet at a
  time as it is chosen.
- Caching: `/_astro/*` (content-hashed) `max-age=31536000, immutable`; icons and the OG
  image one day; HTML, `sitemap.xml` and `robots.txt` revalidate on every request.
- The character loop runs only while its scene is visible and someone is awake; under
  `prefers-reduced-motion` the characters stand still.

## Accessibility

Semantic landmarks and one `<h1>` per page, a skip link, visible focus rings, keyboard
operation everywhere (ARIA tabs with arrow keys, native `<dialog>` lightbox and `popover`
menu with Escape, buttons in the model sheet), text alternatives for every
clip and screenshot, colour contrast of at least 4.5:1, touch targets of at least 24 px
(most controls 40–48 px), and
`prefers-reduced-motion` support. WCAG 2.2 AA is the target.

## Known limitations

- Without the dispatch workflow in the animaEngine repository, a new release can take
  up to six hours to appear (the scheduled sync).
- The documentation pages are adapted from the repository at 1.5.1 and must be reviewed
  for new releases (see the checklist above).
- The site has no language versions, although the app and the press kit cover ten
  languages; only the English Open Graph image is used.
- Without JavaScript the clip list highlights the first clip even when the URL selects
  another one.
- The characters are decoration: they are hidden from assistive technology and only
  react to a pointer, not the keyboard.
- Range support for video is provided by the Worker until Cloudflare's asset layer
  supports it natively.
