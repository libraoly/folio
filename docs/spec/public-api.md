# Public HTTP API Contract (`folio-server`)

> **Status: Deferred (S7+)**
> Current development focuses on the `folio` desktop application (S1–S6 in [docs/roadmap.md](../roadmap.md)). This specification is retained as the reference contract for future `folio-server` work. When publishing resumes, each `folio-server` instance will target a single library directory (or a published static snapshot directory, see [docs/ideas.md](../ideas.md)), and publishing columns on `collections` will be added via a forward SQLite migration.

`cmd/folio-server` exposes a read-only JSON REST API and static WebP derivative endpoints for external consumers (personal websites, portfolios, blogs, static site generators, and custom clients).

---

## 1. General Rules

- **Methods**: `GET`, `HEAD`, and `OPTIONS` (CORS preflight) only. All mutating methods return `405 Method Not Allowed`.
- **No Built-in UI**: Root `/` is not an HTML gallery; health check lives at `/healthz`.
- **Allow-list DTOs**: Never expose local file paths, sequential integer DB `id`s, `missing` asset status, internal curation tags, or raw EXIF blobs.
- **Privacy by Default**: `private` collections and unlisted collections accessed by `slug` return `404 Not Found` (not `403`, to avoid confirming existence).
- **Error Envelope**:
  ```json
  {
    "error": {
      "code": "not_found",
      "message": "collection not found"
    }
  }
  ```

---

## 2. Endpoints

### `GET /healthz`
- Returns `200 OK` (`Content-Type: text/plain; charset=utf-8`, body `ok\n`) when the server is alive and can read `library.db`. Returns `503 Service Unavailable` if SQLite read checks fail.

---

### `GET /v1/collections`
Lists **`public`** collections only, ordered by `updated_at DESC`. `private` and `unlisted` collections are never returned here.

#### Response `200 OK`
```json
{
  "collections": [
    {
      "slug": "kyoto-autumn",
      "token": "k9M2xP7qR4vW",
      "title": "Kyoto Autumn",
      "description": "Late November walks around Arashiyama.",
      "item_count": 18,
      "updated_at": "2026-11-28T14:20:00Z",
      "cover": {
        "uuid": "019374a2-8c1b-7d40-9e12-4a8b90c1d2e3",
        "rev": 2,
        "width": 2560,
        "height": 1707,
        "thumbhash": "1QcSHQRnh493V4dIh4eHh1h4eA==",
        "alt": "Maple leaves framing a wooden bridge",
        "variants": {
          "sm": "/v1/assets/k9M2xP7qR4vW/019374a2-8c1b-7d40-9e12-4a8b90c1d2e3/2/sm.webp",
          "md": "/v1/assets/k9M2xP7qR4vW/019374a2-8c1b-7d40-9e12-4a8b90c1d2e3/2/md.webp",
          "lg": "/v1/assets/k9M2xP7qR4vW/019374a2-8c1b-7d40-9e12-4a8b90c1d2e3/2/lg.webp"
        }
      }
    }
  ]
}
```
- `cover` is `null` if no cover is set and the collection has zero items (if `cover_asset_id` is unset, `folio-server` may fall back to the first ordered item).

---

### `GET /v1/collections/{tokenOrSlug}`
Resolves:
- `public` collections by either `slug` or `share_token`.
- `unlisted` collections **strictly by `share_token`** (never by `slug`).
- `private` collections → `404 Not Found`.

#### Response `200 OK` (Default opt-in flags all `false`)
```json
{
  "collection": {
    "slug": "kyoto-autumn",
    "token": "k9M2xP7qR4vW",
    "visibility": "public",
    "title": "Kyoto Autumn",
    "description": "Late November walks around Arashiyama.",
    "item_count": 1,
    "updated_at": "2026-11-28T14:20:00Z",
    "disclosure": {
      "exif": false,
      "gps": false,
      "serial": false
    }
  },
  "items": [
    {
      "uuid": "019374a2-8c1b-7d40-9e12-4a8b90c1d2e3",
      "rev": 2,
      "position": 0,
      "width": 2560,
      "height": 1707,
      "thumbhash": "1QcSHQRnh493V4dIh4eHh1h4eA==",
      "title": "Morning Mist",
      "caption": "Early light over Katsura River.",
      "alt": "Misty river and autumn trees at sunrise",
      "captured_at": "2026-11-20T06:42:10Z",
      "variants": {
        "sm": "/v1/assets/k9M2xP7qR4vW/019374a2-8c1b-7d40-9e12-4a8b90c1d2e3/2/sm.webp",
        "md": "/v1/assets/k9M2xP7qR4vW/019374a2-8c1b-7d40-9e12-4a8b90c1d2e3/2/md.webp",
        "lg": "/v1/assets/k9M2xP7qR4vW/019374a2-8c1b-7d40-9e12-4a8b90c1d2e3/2/lg.webp"
      }
    }
  ]
}
```

#### Opt-in Metadata Fields (per collection)
When enabled on the collection, each item includes only the opted-in sub-objects:
- `include_exif = 1`:
  ```json
  "exif": {
    "make": "Fujifilm",
    "model": "X-T5",
    "lens": "XF23mmF1.4 R LM WR",
    "focal_length_mm": 23.0,
    "focal_length_35mm": 35,
    "aperture": 2.8,
    "shutter_speed": "1/500",
    "iso": 160,
    "exposure_bias": -0.3
  }
  ```
- `include_gps = 1`:
  ```json
  "gps": {
    "lat": 35.0116,
    "lon": 135.6761,
    "alt": 42.5
  }
  ```
- `include_serial = 1`:
  ```json
  "serial": {
    "camera": "3A001234",
    "lens": "24B05678"
  }
  ```

Internal curation tags (`assets.tags_text` / `tags`) are not exposed in v1 public DTOs so internal culling labels never leak externally.

---

### `GET /v1/assets/{token}/{uuid}/{rev}/{variant}.webp`
Serves a pre-generated, metadata-stripped sRGB WebP derivative (`variant` ∈ `{"sm", "md", "lg"}`).

#### Authorization & Validation Sequence
1. Validate path parameters (`variant` is `sm | md | lg`; `rev` is a positive integer; `uuid` matches UUID format). Invalid values return `404 Not Found` (or `400` for malformed syntax).
2. **Query SQLite (`mode=ro`) before opening any file on disk**: verify that a collection with `share_token = {token}` and `visibility IN ('public', 'unlisted')` currently contains an asset with `uuid = {uuid}` and `rev = {rev}`.
   - Prevents cross-collection `{uuid}` enumeration using an unrelated `{token}`.
   - Immediately returns `404 Not Found` if a collection turns `private`, its `share_token` is rotated, the asset is removed, or `{rev}` is superseded.
3. Open `<libraryDir>/derivatives/<uuid[:2]>/<uuid>/<rev>/<variant>.webp` inside a strict root-jailed path join. If missing on disk, return `404 Not Found` (never generate derivatives on request).

#### Caching & Security Headers
- `Content-Type: image/webp`
- `Cache-Control: public, max-age=31536000, immutable`
- `ETag: "{uuid}-{rev}-{variant}"` (handle `If-None-Match` → `304 Not Modified`)
- `X-Content-Type-Options: nosniff`

---

## 3. CORS Configuration

- Controlled via CLI flag or server/library configuration allowlist (final config location between `~/.folio/config.json` and per-library settings to be finalized when S7+ starts; default: disabled / empty allowlist).
- When `Origin` matches the allowlist, respond with `Access-Control-Allow-Origin: <origin>`, `Vary: Origin`, `Access-Control-Allow-Methods: GET, HEAD, OPTIONS`, and `Access-Control-Allow-Headers: Content-Type, If-None-Match`.
- Never emit `Access-Control-Allow-Origin: *` implicitly when an allowlist is configured.
