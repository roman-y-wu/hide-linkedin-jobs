# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Hide LinkedIn Jobs is a Chrome extension that hides unwanted job listings on LinkedIn. It is a fork of [Hide n' Seek](https://github.com/damianmgarcia/Hide-n-Seek) (remote `upstream`), trimmed to LinkedIn and restyled. Built with vanilla JavaScript using Manifest V3.

## Development

**No build process** - Pure ES6 modules, no bundler or npm dependencies.

**Automated tests**: `npm test` (Node 24.5+, `node:test`, no dependencies, also run by `.github/workflows/test.yml`). `test/helpers/index.js` explains how to load content scripts and runtime modules with a fake `chrome`. There is no DOM or LinkedIn page in them, so they do not prove that a selector works.

**Development sync server** (saves blocked values to `extension/chrome/data/blocked-values.json`, which new installs load as their defaults):
```bash
npm run sync            # Run the sync server in the foreground
npm run sync:install    # Keep it running in the background (macOS launchd, starts at login)
npm run sync:uninstall  # Stop and remove the background server
npm run sync:status     # Check whether the background server is running
```
The server merges instead of overwriting: every value blocked in the extension is added to the file, and a value is removed only when it is explicitly unblocked (a list that shrinks, never a deleted key; restoring a smaller backup or a synced removal counts too). The extension pushes on every blocked-list change and each time its service worker starts, so blocks made while the server was down are caught up later. The server only accepts `chrome-extension://` origins, refuses to overwrite an unreadable data file, and copies the file to `.sync-backups/` (newest 20, ignored by Git) before a sync removes more than 10 values. The extension posts in every install, server or not; README's Privacy section discloses this.

**To test changes:**
1. Load extension in Chrome: `chrome://extensions/` → Enable "Developer mode" → "Load unpacked" → select `extension/chrome/` folder
2. Click refresh icon on extension card after code changes
3. Refresh the LinkedIn jobs page

**Manual testing required** - Test on actual LinkedIn Jobs pages (`/jobs/` paths only). Content scripts are registered for every LinkedIn page, because LinkedIn reaches `/jobs/` pages without a page load (e.g. from the feed); `content.js` starts when the URL matches `listingPaths` and stops (removing its UI and observers) when the tab leaves them, so profiles and the feed are never touched.

## Syncing with upstream

```bash
git fetch upstream
git merge upstream/main
```
Fork-specific changes to keep when resolving conflicts: LinkedIn-only boards and manifest, "Hide LinkedIn Jobs" branding, no donation footer or upstream links, the popup/content restyle with dark mode, the block icon button anchored under LinkedIn's dismiss "x", and the fork settings listed below. Upstream's `docs/README.md` is left as upstream's; the fork's README is the root `README.md`.

## Architecture

Three execution contexts communicate via Chrome messaging API:

```
Content Scripts (job board pages)     Popup UI (extension icon click)
        ↓                                      ↓
        └──────→ Background Service Worker ←───┘
                 (message router, state)
```

### Key Directories

- `extension/chrome/content/` - Injected into job board pages, handles UI overlays and blocking
- `extension/chrome/runtime/popup/` - Popup when clicking extension icon (`job-board/`, `job-search/`, `settings/`)
- `extension/chrome/runtime/background/` - Service worker for message routing
- `extension/chrome/runtime/modules/` - Shared utilities (storage, job board configs, permissions, dev sync)
- `extension/chrome/data/blocked-values.json` - Default blocked values (written by the dev sync server)

### Core Files

- `runtime/modules/job-boards.js` - Job board definitions with CSS selectors and attribute configs
- `runtime/modules/storage.js` - `initializeStorage` (migrations + defaults), local↔sync syncing with chunking
- `runtime/modules/install.js` - Install/update: initializes storage, registers content scripts (they load in the order listed there)
- `runtime/modules/tabs.js` - Badge, and reloading LinkedIn tabs without a working content script once they reach a job page
- `content/classes/attribute-blocker.js` - Core blocking logic per attribute type
- `content/modules/job-listings.js` - Per-listing UI, display settings, fork features (dismissed jobs, French-only, applied, viewed). Returns `companyBlocker`, which `content.js` passes to `jobDescription.start`
- `content/modules/status.js` - Tab status for the badge and popup. `health` is `"ok"`, `"listings"` or `"company"`: which selectors stopped matching
- `content/modules/keyword-pattern.js` - What a keyword means: whole words, `/regex/flags`, and the `title:` prefix. `runtime/modules/keyword-pattern.js` is the popup's copy; keep both the same (a test compares them)
- `content/modules/job-text.js`, `content/modules/language.js` - Pure parsers for the description (years, pay, requirements, company facts) and the French-only title check
- `content/modules/job-description.js` - Fork: expands the job description and highlights years of experience (green < 4, yellow 4, orange 5, red 6+), hard requirements (French, citizenship, clearance, driver's licence) and salary, and adds a Block company chip and grey chips for company industry and size, how many people the company hired from the user's schools and employers, and LinkedIn's connections count (all read from the page: the "About the company" section, the Premium "hires candidates from" lines and the selected job's card)
- `runtime/popup/` - `manage-blocked.js` (opens the blocked list from any tab), `page-status.js` and `health.js` (page count and layout warning), `announce.js` (screen reader messages), `job-board/blocked-values.js` (reading and changing the lists)

## Key Patterns

### Storage Keys
```
{jobBoardId}.{attributeId}.blocked          e.g. linkedIn.company.blocked, linkedIn.keyword.blocked
{jobBoardId}.{attributeId}.blocked.backup
removeHiddenJobs, removeBlockButtons, blockButtonAttribute   (upstream settings)
hideSymbols, hideFrenchOnlyJobs, highlightExperience,
hideAppliedJobs, hideViewedJobs                              (fork settings)
lastCleared, lastSynced                                      (LOCAL_ONLY_KEYS: never synced or backed up)
```
`initializeStorage` deletes every key it does not know about (local and sync) on install, update and restore. **Any new setting must be registered in its `settings` array**, otherwise it is wiped on the next update.

- `lastCleared` is what "Unhide all jobs" emptied, for undo. The `.backup` lists are only read, to undo a clear made by an older version.
- `lastSynced` is the blocked lists at the last successful sync. Local, synced and `lastSynced` lists are merged three ways, so blocks and unblocks from two devices both survive.
- Change a blocked list only through `changeBlocked()` in `storage.js`, which takes a lock (content scripts send it the "change blocked" message). Writing the list directly can lose a block made at the same time.
- `initializeStorage(storage, { replace: true })` makes the given lists win over the synced ones. Use it only to restore a backup.

### Message Routing
```javascript
// Background registers handler
addMessageListener("get job board", ({ message, sendResponse }) =>
  sendResponse(getJobBoardByUrl(message.data.url))
);
```

### CSS-Driven State
Display preferences use data attributes on `<html>` element:
```css
html[data-hns-hide-symbols="true"] .hns-container { display: none; }
```

### Job Board Configuration
Each board in `job-boards.js` defines `id`, `listingPaths`, `listingSelector` and `attributes` (keyword, company, job, promoted) built with `valueComposition` selectors and processors. Domains come from `optional_host_permissions` in the manifest, matched by board id.

## Adding a New Setting Toggle

1. Add a checkbox to `#display-settings` in `runtime/popup/popup.html`
2. Add `{ storageKey, selector }` to `generalSettings` in `runtime/popup/settings/display-settings.js`
3. Add `{ storageKey, attribute, defaultValue }` to `displaySettings` in `content/modules/job-listings.js`
4. Add the CSS rule in `content/content.css`
5. Register the key in `initializeStorage` (`runtime/modules/storage.js`)

A setting that hides jobs by what the card says goes in `filters` in `job-listings.js` instead of steps 3 and 4, and in `hidingSettings` in `runtime/modules/tabs.js` so the badge is updated.

## Releasing

Use the same version and date in `extension/chrome/manifest.json`, `extension/chrome/status.html` and README's release notes. The notes open by themselves only after a major or minor version bump. If upstream has the same version after a merge, bump the minor above upstream's.

## Commit Conventions

Use Conventional Commit prefixes: `feat:`, `fix:`, `style:`, `docs:`. See [AGENTS.md](AGENTS.md) for full guidelines.
