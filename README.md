# **Hide LinkedIn Jobs**

Filter out unwanted job listings on LinkedIn by company, keyword, or promoted status.

## **Usage**

- The first time you use Hide LinkedIn Jobs, you'll need to grant permissions. You'll see a yellow alert notification bubble next to the extension icon on your browser's toolbar. Click the icon and then click "Enable Hide LinkedIn Jobs on LinkedIn".

- Block buttons are added next to every listing. Click one to block that job's keyword, its company, or the specific job (the default action can be changed in Settings > Block button action). By default, blocked listings are hidden behind an overlay. You can take them out of the list by enabling "Remove hidden jobs from the page".

- Click the toolbar button for additional options:
  - Block jobs by keyword (see below)
  - View and filter your blocked list. On other tabs, "Manage blocked list" opens it
  - Click "Unhide all jobs", then click again to confirm, to empty the list. "Undo unhide all" adds everything back, also after you blocked something else. Its number is how many blocks come back, including from earlier times you unhid all without undoing
  - Open Settings for the switches below, backup/restore, permissions, and release notes

- The number on the toolbar icon is how many jobs are blocked on the page. An orange "?" means job cards or company names were not recognized, probably because LinkedIn changed its layout.

### Keywords

| Keyword | Hides jobs whose card has |
| --- | --- |
| `senior` | the whole word, in any case (also works for `C++` or `C#`) |
| `/part[\s-]?time/i` | text matching the regular expression |
| `title:senior` | the word in the job title only |
| `title:/^senior/i` | a title matching the regular expression |

In plain keywords, `. * + ? ( ) [ ] |` keep their meaning from regular expressions when the keyword is a valid one. So `.NET` also hides "Net": use `/\.NET\b/i` for exactly ".NET".

`title:` keywords skip cards whose title is not recognized. Keywords that would hide every job, or that can freeze the page, are refused.

## **Features**

- Block by company name
- Block a specific job (company + job title)
- Block by keyword or regex pattern, on the whole card or only its title
- Block promoted/sponsored job listings
- Hide jobs behind an overlay or remove them from the page
- Remove block buttons, or hide all blocking symbols (blocked jobs are then shown uncovered, unless they are removed from the page)
- Hide French-only jobs in Quebec
- Hide jobs you applied to, or jobs you viewed (both off by default)
- Job highlights (see below)
- Backup and restore your settings
- Dark mode support

### Job highlights

On by default. The extension opens the full job description, highlights what it finds, and adds a summary above it. Click a colored label to jump to that line.

- **Experience**: years asked for. Green is under 4, yellow 4, orange 5, red 6 or more. "None mentioned" means no number of years was recognized, so check the description if it matters
- **Requirements**: French, citizenship or permanent residence, security clearance, driver's licence. Only shown when one is found
- **Pay**: from the description, or else from LinkedIn's own label
- **Company**: industry and size, a warning color for staffing agencies, and a button to block the company
- **People**: hires from your schools and employers, and connections, when LinkedIn shows them

The text is read with fixed rules, so unusual wording can be missed or misread. Turn it off with "Expand descriptions and show highlights" in Settings.

## **Privacy**

Everything is stored on your device, and syncs across your devices if browser synchronization is enabled. There is no analytics and no remote server.

The extension also sends your blocked companies, jobs, keywords and promoted labels to `http://127.0.0.1:3847`, on your own computer, whenever the list changes and whenever its background script starts. This is for the optional development server below. Without that server nothing receives them, but another program listening on that port could.

If you run that server, it saves your blocked values to `extension/chrome/data/blocked-values.json`. Git tracks this file and new installs start with its values, so committing and pushing it publishes your list.

## **Permissions**

- "Read and change your data on LinkedIn sites": to add block buttons, overlays and highlights. Asked for when you first use the extension. The script loads on all LinkedIn pages, because LinkedIn moves to job pages without a page load, but it only works on `/jobs/` pages.
- `tabs`: lets the extension see the addresses of your open tabs. It uses them to find LinkedIn tabs, to show the badge (also before you gave access to LinkedIn), and to reload job pages after an update. They are not stored or sent anywhere.
- `storage` and `scripting`: to save your settings and to add the script to LinkedIn pages.

## **Development**

No build process and no dependencies. Pure ES6 modules with vanilla JavaScript.

To test changes:
1. Run `npm test` (Node 24.5 or newer). The tests use fakes, not a browser or LinkedIn
2. Load extension in Chrome: `chrome://extensions/` → Enable "Developer mode" → "Load unpacked" → select `extension/chrome/` folder
3. Click refresh icon after code changes
4. Refresh LinkedIn job search page

Optional: a local server that keeps `extension/chrome/data/blocked-values.json` up to date with what you block (see Privacy):

```bash
npm run sync            # Run it in the foreground
npm run sync:install    # Keep it running in the background (macOS)
npm run sync:status     # Check the background server
npm run sync:uninstall  # Stop and remove it
```

Before a sync removes more than 10 values, the server copies the file to `.sync-backups/` (the newest 20 copies are kept, and Git ignores them).

## **Release Notes**

### 10.0.3, fork update (2026-12-24)
- Job highlights: experience, requirements, pay, company and people
- Hide jobs you applied to or viewed
- `title:` keywords; keywords with punctuation such as `C++` now work
- Blocked list: open it from any tab, filter it, confirm "Unhide all jobs", undo it after later blocks
- Blocks made on two devices are merged instead of replacing each other
- A message and an orange "?" when LinkedIn's layout is not recognized
- Works on job pages reached from the feed without a page load

### 10.0.3 (2026-12-02)
- Synced with upstream Hide n' Seek 10.0.3: block options menu, block specific jobs, "Block button action" and "Remove block buttons" settings, improved LinkedIn listing detection, accessibility improvements
- Code moved to `extension/chrome/`; settings now live in the popup's Settings > General

### 8.2.0 (2025-12-22)
- Update listing detection for new LinkedIn layout
- Add option to disable release notes popup after updates
- Apply light/dark theme to release notes based on device preference
- Fix duplicated overlays on blocked listings

### 8.1.0 (2025-12-12)
- Backup and restore now available for Firefox
- Settings page with job board permissions, release notes, and data management

### 8.0.0 (2025-12-11)
- Show extension info popup on install/update
- Adjust listing detection for LinkedIn job collections
- Reload page when LinkedIn job collection iframe is detected

### 7.1.3 (2025-12-07)
- Fix company name detection on LinkedIn company job pages

### 7.1.2 (2025-11-28)
- Fix old keyword toggles not being removed from listings

### 7.1.1 (2025-11-26)
- Fix search popup job search query not being executed

### 7.1.0 (2025-11-25)
- Add permission request buttons to job search popup

### 7.0.0 (2025-11-23)
- Optional permissions (requested when needed, not on install)

### 6.0.0 (2025-11-03)
- Block jobs by keyword with regex support

### 5.1.4 (2025-03-27)
- Update company name detection for LinkedIn

### 5.0.0 (2024-07-28)
- Backup and restore functionality
