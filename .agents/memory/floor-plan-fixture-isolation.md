---
name: Floor-plan fixture isolation
description: Floor-plan integration suites must serialize shared fixtures and declare expected storage configuration.
---

Floor-plan integration fixtures that exercise the global latest-metadata route must hold one shared PostgreSQL advisory lock for the entire suite, including setup, requests, and cleanup.

Floor-plan tests that expect storage-backed SVGs must set a deterministic `DEFAULT_OBJECT_STORAGE_BUCKET_ID` and restore it afterward. Without the bucket setting, the API serves its bundled-SVG fallback rather than the fixture's stored object.

**Why:** Jest project-level worker limits did not prevent these suites from overlapping in the standard run, allowing one suite's metadata hash to pair with another suite's process-local SVG mock. GitHub Actions also does not inherit Replit's object-storage setting, so a fixture can appear seeded while requests intentionally use the bundled fallback.

**How to apply:** Reuse the shared fixture lock for new floor-plan metadata, SVG, or tile-cache integration suites; set the bucket explicitly for stored-object cases; keep fixture hashes, environment restoration, and cache cleanup scoped to each suite.