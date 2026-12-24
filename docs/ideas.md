# Ideas & Deferred Backlog

This file records planned directions and unrefined ideas that are intentionally outside the active S1–S6 desktop roadmap ([docs/roadmap.md](roadmap.md)). Items move into specs and roadmap slices only when their workflow and contracts are settled.

## Public Publishing (Deferred to S7+)

- **`folio-server` read-only HTTP service**: Standalone read-only JSON API and pre-generated sRGB WebP serving, managed as a user-level OS service (see [docs/spec/public-api.md](spec/public-api.md)). In the multi-library model, a server instance targets a single configured library directory (or published snapshot directory).
- **Collection visibility & disclosure**: `private`, `unlisted` (`share_token`), and `public` (`slug`) modes, plus per-collection opt-in flags for shooting EXIF, GPS, and device serials (added via a forward SQLite migration when S7+ starts).
- **Static snapshot publishing vs. live read-only DB**: Re-evaluate having the desktop app publish an atomic snapshot directory (collection JSON + WebP files) for `folio-server` to serve, instead of opening a live `library.db` read-only. Snapshots isolate private library data completely, decouple DB schema upgrades from a running server, and double as static export bundles.
- **Object storage / CDN sync**: Optional post-publish upload of a snapshot directory to R2, S3, or similar static hosts when no local server is desired.
- **External site integration**: Deploy webhooks triggered on collection publish, collection-level ETag/version headers for cheap static-site polling, and an Astro or Next.js reference consumer.

## Browse & Organization

- **Visual RAW + JPEG pairing**: Display same-name RAW and JPEG files as a grouped card in the grid while keeping them as independent `1:1` rows in SQLite.
- **Date timeline**: Calendar/chronological scrubber over capture dates.
- **Local map view**: Browse geotagged photos on a local map inside the desktop app (independent of any public GPS opt-in).
- **Duplicate detection**: Identify identical files across folders using `xxhash` or perceptual hashing.
- **Hierarchical tags**: Parent/child tag trees (e.g., `location/japan/kyoto`) added via a nullable `parent_id` column on `tags` if flat tags outgrow large libraries.

## Editing & Export Extensions

- **Selective EXIF write-back on export**: Optionally embed sanitized shooting EXIF (excluding GPS and serials) back into exported JPEG, PNG (`eXIf`), HEIC, or WebP files.
- **Export presets**: Named reusable export configurations (dimensions, format, quality, watermark, or EXIF frame template).
- **Custom EXIF frame template editor**: User-editable layout templates beyond the built-in S6 frame styles.
- **Non-destructive image edits**: Crop, rotation (`orientation_override`), or basic color adjustments stored as parameters and applied at export time.

## Scanning

- **Filesystem watching**: Evaluate macOS FSEvents (or platform equivalents) for live change detection versus manual and scheduled rescans.

## Settings

- **Timing**: Decide which values become settings and which stay code constants once the S5–S6 core features ship. Start by reviewing Go `Default*` constants (such as `DefaultThumbCapBytes`) and frontend magic numbers, and promote only values a user would actually change.
- **Form**: A modal inside the main window with left section navigation, reusing the `Dialog` primitive. Changes apply immediately without a Save button; irreversible actions (cache purge, removing a library from the registry) confirm through `AlertDialog`. Entry points are `⌘,`, a `Settings…` command in `⌘K`, and a native Wails application menu item (`Folio → Settings…`), which also gives future About and export menu items a home.
- **Scope by resource ownership**: Each setting lives in exactly one scope, with no global-default and library-override chain. Library-scoped settings (thumbnail cache cap, library name, a possible default export directory) live in `<libraryDir>/library.json`, are initialized from code constants when a library is created, are readable before the database opens, and move with the library without a SQLite migration. Global settings (appearance, watermark signature and logo, export presets) live in a `settings` field of `~/.folio/config.json` behind a Go `SettingsService`. Implicit view state (grid density, inspector and sidebar visibility) is remembered in `localStorage` and does not appear in Settings.
- **Candidate sections**: General (appearance: system, light, dark), Library (current library name, path, and format version; registered library list with open, reveal in Finder, and remove from list), Storage (thumbnail cache cap, current usage, purge, read-only data directory with the `--data-dir` override noted), Keyboard (read-only shortcut list generated from the command registry), and About (version, commit, open log directory). Export presets arrive after S5 and watermark identity with S6.
- **Out of scope for now**: custom key bindings, user-defined scan ignore rules (the canonical ignore list stays the single source of truth), scheduler tuning such as prewarm budget or worker counts, configurable export metadata policy, and UI language.

## Engineering & Cross-Platform

- **Test fixture storage**: Keep large or copyrighted PNG/RAW verification fixtures outside the main git history (local fixture directory or Git LFS).
- **Non-macOS media parity & CI**: Implement Windows and Linux `internal/media` decode/encode backends (pure Go/WASM or native OS APIs) alongside macOS CI runners for `purego` tests.
