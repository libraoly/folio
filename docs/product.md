# Product Scope & Boundaries

This document is the single source of truth for who Folio serves, its primary desktop workflow, what the application manages, and what belongs to the user's operating environment.

## Audience

Folio is built first for personal daily use and published as open-source software that others can build from source. Commercial distribution packaging (Apple Developer notarization, auto-updaters, or multi-platform installers) is out of scope.

## Primary Workflow

Folio operates downstream of Lightroom and Photoshop as a curated library for finished photographs:

1. **Organize into independent libraries**: Maintain separate libraries (similar to Lightroom Catalogs or Eagle libraries) for different bodies of work, referencing folders on local or external drives without copying originals.
2. **Browse finished outputs**: Primarily high-resolution PNG files exported from Lightroom or Photoshop, alongside broad support for JPEG, HEIC, WebP, TIFF, and camera RAW files.
3. **Edit metadata and flat tags**: Record titles, captions, alt text, 1–5 ratings, pick/reject flags, flat tags, and optional manual overrides for missing EXIF shooting parameters.
4. **Curate collections for sharing**: Group selected images into manually ordered collections with custom covers for batch export now and future public publishing later.
5. **Export with watermarks and EXIF frames**: Batch-export individual selections or entire collections to JPEG, PNG, HEIC, or WebP with configurable dimensions, quality, filename templates, text or PNG logo watermarks, and shooting-parameter border frames.

## Product Boundaries

- **Originals are read-only**: Folio never modifies, moves, renames, or deletes original media files. Removing a photo or root folder removes its index records from the library database only.
- **No pixel editing**: Cropping, rotation, flipping, and color grading happen upstream in Lightroom or Photoshop. Folio edits library metadata and applies watermarks or border frames only to exported copies.
- **Independent 1:1 file tracking**: RAW and same-name JPEG files are indexed as separate assets (`1:1` per physical file).
- **SQLite-only metadata**: All curation metadata, tags, collections, and manual EXIF overrides live in the library's SQLite database. XMP sidecar files are not read or written.
- **Single local user**: No user accounts, cloud sync, or visitor-generated content.
- **Desktop app first**: Current milestones focus on the `folio` desktop application. Public web serving (`folio-server`) is deferred to post-desktop milestones (see [docs/spec/public-api.md](spec/public-api.md) and [docs/ideas.md](ideas.md)).

## Runtime Environment Boundaries

Folio owns its core curation and export workflows. Operational concerns of the host environment belong to the user:

- **Network exposure**: TLS, domains, reverse proxies, and tunnels (such as Cloudflare Tunnel or Tailscale) for any future `folio-server` deployment are managed externally.
- **Host availability**: Server-side designs assume the host machine remains online; power management and uptime belong to the user.
- **Database backups and Time Machine**: Whether and how to back up a library's `library.db` (including Time Machine inclusion) is left to the user. Folio automatically excludes regenerable image caches (`thumbs/` and future default `derivatives/`) from macOS Time Machine.
- **Storage placement**: Libraries are expected on local filesystems for SQLite WAL reliability. If a library sits on network or cloud-synced storage, Folio warns on startup or when opening the library without blocking execution.
