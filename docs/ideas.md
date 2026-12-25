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
- **Custom EXIF frame template editor**: User-editable layout templates beyond the built-in S6 frame styles.
- **Non-destructive image edits**: Crop, rotation (`orientation_override`), or basic color adjustments stored as parameters and applied at export time.

## Scanning

- **Filesystem watching**: Evaluate macOS FSEvents (or platform equivalents) for live change detection versus manual and scheduled rescans.

## Settings (Deferred Items)

The core Settings modal (`General`, `Library`, `Storage`, `Export`, `Keyboard`, `About`), single-owner global/library persistence, global watermark identity, and named export presets are shipped. Remaining items stay out of scope unless prioritized later:

- **Custom key bindings**: User-remappable keyboard shortcuts.
- **User-defined scan ignore rules**: Additional per-library ignore globs beyond the canonical ignore list.
- **Scheduler tuning**: User-configurable prewarm budget or worker concurrency.
- **Configurable export metadata policy & UI language**: Selective EXIF preservation presets and localization.

## Engineering & Cross-Platform

- **Test fixture storage**: Keep large or copyrighted PNG/RAW verification fixtures outside the main git history (local fixture directory or Git LFS).
- **Non-macOS media parity & CI**: Implement Windows and Linux `internal/media` decode/encode backends (pure Go/WASM or native OS APIs) alongside macOS CI runners for `purego` tests.
