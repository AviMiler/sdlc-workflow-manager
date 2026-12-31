# ARCHITECTURE

## Decisions and Reasons

### Release happens only from the page (2026-12-31)
- The MCP server has no release tool. Releasing a version writes the export files (CSV, PDF) to the export and backup folders, and only the page path does that.
- **Warning:** do not restore `release_version` (or add another release path) without making it write the same completion export files.

### Completion export: the page builds the contents, the server decides where (2026-12-31)
- The page builds the CSV and the report HTML from the saved version, because the model that reads field values, components and side lists for display is in the page. Rebuilding it in C# would be a second copy to keep in step.
- The server computes the target path from the saved version and settings, never from the request, so a caller cannot choose where files are written. It also re-checks on disk that the version is released.
- The export runs after the release was saved and is a separate call: a missing folder or a failed PDF can never undo or block a release.
- Each folder is written on its own, so one failing folder does not cost the other its files.

### PDF by the installed browser (2026-12-31)
- The server prints the HTML with the installed Chrome (else Edge), headless, with a temporary profile. Why: Hebrew RTL and page breaks come out right, and it needs no new package. Rejected: a PDF library (new dependency, weak RTL), `window.print()` (needs the user to pick a file each time).
- The HTML is limited to an allowlist of static tags and a CSP that blocks scripts and loading, because it is opened by a browser on the user's computer.

### Folder dialog through the local server (2026-12-31)
- A page cannot learn a full Windows path from the browser's own picker, so the local server opens the Windows dialog. Only when the server is bound to loopback: otherwise it would open on someone else's screen.

### Systems screen: derived only, live files before the archive (2026-12-31)
- "מצב המערכות" stores nothing: `js/model/systemsStatus.js` aggregates plain version rows and the settings' systems; the view only loads and draws. Data from other sources is the owner's later step; no adapter or plugin layer until there is a real one.
- It reads `versions/` first and the archive after it: a version the sweep moves in between is then seen twice (merged by document id), never missed.

## Data Flow
Release: page saves `meta.status` → page builds CSV + HTML from the saved document → `exportVersion` → server resolves the target, prints the PDF, writes both folders → page shows the per-folder result. "ייצוא לתיקייה" enters at the second step.

## External Integrations
- Chrome or Edge installed on the computer that runs the local server.
- Two shared folders from `config/settings.json` (`exportFolder`, `backupFolder`), written with the Windows account that runs the local server.

## Do Not
- Do not add a release path that skips the completion export (see above).
- Do not take a target folder or file name from the request in `exportVersion`: the server would become a way to write files anywhere.
- Do not put personal side lists (`owner`) or hidden items in the report, including in its history appendix: the files are read by everyone.
