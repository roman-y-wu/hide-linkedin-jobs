# Repository Guidelines

## Project Structure & Module Organization
- `extension/chrome/` contains the browser extension source.
  - `extension/chrome/content/` injects UI overlays and blocking logic into job boards.
  - `extension/chrome/runtime/` hosts popup UI, background service worker, and shared modules.
  - `extension/chrome/assets/` stores extension images and icons.
  - `extension/chrome/data/blocked-values.json` holds the default blocked values (see the dev sync server in `scripts/`).
- `docs/` holds upstream's README and marketing assets.
- `scripts/` holds the local dev sync server and its launchd helper.
- `test/` holds the automated tests; `test/helpers/index.js` explains the fakes they use.

## Build, Test, and Development Commands
- No build step or package manager is used; the code is plain ES6 modules.
- `npm test` runs the automated tests (Node 24.5 or newer).
- Local testing (manual):
  - Chrome: open `chrome://extensions/`, enable Developer Mode, click “Load unpacked”, select `extension/chrome/`.
  - After edits: click the refresh icon on the extension card, then refresh the job board tab.
- Validate the manifest by loading `extension/chrome/manifest.json` in the browser’s extension UI if needed.

## Coding Style & Naming Conventions
- JavaScript is vanilla ES6; keep modules small and readable.
- Match existing file and class naming patterns in `extension/chrome/content/` and `extension/chrome/runtime/`.
- Prefer descriptive identifiers for job board selectors and attributes (see `extension/chrome/runtime/modules/job-boards.js`).

## Testing Guidelines
- Run `npm test` before every commit; add a test for each fix in logic that needs no browser.
- The tests use a fake `chrome` and no real page, so manual testing on LinkedIn Jobs pages is still required for selectors and layout.
- Verify both popup UI behavior and in-page overlays for blocked listings.

## Commit & Pull Request Guidelines
- Recent commits use Conventional Commit-style prefixes like `feat:` and `style:`; follow that format when possible.
- PRs should include a clear description, manual test steps, and screenshots/GIFs for UI changes.
- Link relevant issues (if any), and note any job-board-specific behavior changes.

## Additional Notes
- See `CLAUDE.md` for architecture notes, key directories, and patterns like message routing and storage keys.
