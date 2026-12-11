/**
 * Floor Plan routes:
 *   GET  /api/floor-plan/meta              — public, returns { hash }
 *   GET  /api/floor-plan/svg               — public, streams the stored SVG bytes or 404
 *   GET  /api/floor-plan/tiles/:z/:x/:y.png — public, returns a PNG tile (cached to disk)
 *   POST /api/floor-plan/tiles/warmup      — approved-user, async-generates z0–z2 tiles (202)
 *   POST /api/admin/floor-plan             — admin-only, accepts { svg: string }, uploads to GCS
 */

import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { db } from "@workspace/db";
import { floorPlanMetaTable } from "@workspace/db";
import { sanitizeFloorPlanSvg } from "@workspace/zone-validation";
import { desc } from "drizzle-orm";
import { Router } from "express";
import sharp from "sharp";

import { WAREHOUSE_MAP_SVG } from "../assets/warehouse-map-raw";
import { boundedErrorDiagnostic, getLogger, logger } from "../lib/logger";
import { deleteFloorPlanSvg, readFloorPlanSvg, uploadFloorPlanSvg } from "../lib/objectStorage";
import { requireAdminAuth } from "../middlewares/requireAdminAuth";

const router = Router();

const MAX_SVG_BYTES = 10 * 1024 * 1024; // 10 MB

// ── Bundled SVG fallback ──────────────────────────────────────────────────────
// Served when no floor plan has been uploaded yet, or when object storage is
// not configured (DEFAULT_OBJECT_STORAGE_BUCKET_ID missing). This ensures the
// Map tab always shows the floor plan in dev/Replit preview environments.
// The bundled file is superseded automatically once an admin uploads a real plan.
//
// The SVG is embedded as a compile-time string constant (WAREHOUSE_MAP_SVG)
// so no filesystem read or import.meta.url path resolution is needed.
// This is safe in Jest (no import.meta syntax), production builds (esbuild
// inlines the constant), and all other environments.

let _bundledSvgHash: string | null = null;

/** Lazily compute (and cache) the SHA-256 hash of the bundled SVG string. */
function getBundledSvgHash(): string {
  if (_bundledSvgHash) return _bundledSvgHash;
  _bundledSvgHash = crypto.createHash("sha256").update(WAREHOUSE_MAP_SVG).digest("hex");
  return _bundledSvgHash;
}

/** Return the bundled SVG as a Buffer. */
function getBundledSvg(): Buffer {
  return Buffer.from(WAREHOUSE_MAP_SVG, "utf8");
}

// ── Tile pyramid constants ────────────────────────────────────────────────────

/** Width of each PNG tile in pixels.  Height is derived from the SVG aspect ratio. */
const TILE_PX = 512;

/**
 * Fallback SVG viewBox aspect ratio (width / height).  Used only when the
 * stored SVG has no parseable viewBox attribute.  The primary path derives the
 * ratio dynamically from the SVG buffer at tile-generation time so the tile
 * pyramid stays correct even when the floor-plan SVG is replaced.
 */
const SVG_ASPECT_FALLBACK = 7329.6001 / 4997.2798;

/** Directory for on-disk tile cache.  Tiles are keyed by {svgHash}_{z}_{x}_{y}.png. */
const TILE_CACHE_DIR = path.join(os.tmpdir(), "floor-plan-tiles");

/** Number of zoom levels that are pre-warmed by the warmup endpoint (z0–z2). */
const WARMUP_MAX_Z = 2;

/** Number of discrete zoom levels (z0–z4). */
const MAX_Z = 4;
const TILE_COORDINATE_PATTERN = /^[0-9]+$/;

function tileGridSize(z: number): number {
  return Math.pow(2, z);
}

/**
 * Parse one raw tile path segment without accepting parseInt-style prefixes.
 * Y may carry exactly one, lowercase `.png` suffix; all other characters are
 * rejected before numeric conversion so malformed URLs cannot share a tile
 * cache key or ETag with a valid coordinate.
 */
function parseTileCoordinate(
  rawSegment: string | undefined,
  allowPngSuffix = false,
): number | null {
  if (typeof rawSegment !== "string") return null;

  const segment =
    allowPngSuffix && rawSegment.endsWith(".png")
      ? rawSegment.slice(0, -".png".length)
      : rawSegment;

  if (!TILE_COORDINATE_PATTERN.test(segment)) return null;

  const coordinate = Number(segment);
  return Number.isSafeInteger(coordinate) ? coordinate : null;
}

function tileCachePath(svgHash: string, z: number, x: number, y: number): string {
  return path.join(TILE_CACHE_DIR, `${svgHash}_${z}_${x}_${y}.png`);
}

/**
 * Parse the width and height from the first `viewBox` attribute found in an SVG
 * buffer.  Returns `null` when no valid four-number viewBox is present.
 *
 * The returned dimensions are the intrinsic SVG canvas size (the last two
 * numbers in the viewBox), independent of any non-zero origin offset.
 */
function parseSvgViewBox(svgBuffer: Buffer): { w: number; h: number } | null {
  // Match both double- and single-quoted viewBox attributes.  Some export tools
  // (e.g. certain CAD/vector editors) emit single-quoted attributes; a
  // double-quote-only regex would silently fall through to SVG_ASPECT_FALLBACK
  // and misalign the tile pyramid.  The captured quote char is back-referenced
  // so the opening and closing quotes must match.
  const match = svgBuffer.toString("utf8").match(/viewBox=(["'])([^"']+)\1/);
  if (!match) return null;
  const parts = match[2]!.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !isFinite(n))) return null;
  const [, , w, h] = parts;
  if (!w || !h) return null;
  return { w, h };
}

/**
 * Normalise an SVG string so its outermost viewBox has origin (0, 0).
 *
 * When an uploaded SVG has a non-zero viewBox origin (e.g. "500 1000 7329 4997"),
 * sharp rasterises the content starting at that offset in SVG coordinate space,
 * which would misalign the PNG tiles with the zone overlay (always at origin 0,0).
 * Rewriting the viewBox to "0 0 W H" puts both layers in the same frame.
 *
 * Returns the original buffer unchanged when the viewBox is already at (0,0) or
 * absent (avoid unnecessary UTF-8 round-trips for SVGs that are already correct).
 */
function normalizeViewBoxOrigin(svgBuffer: Buffer): Buffer {
  const svgStr = svgBuffer.toString("utf8");
  // Match both double- and single-quoted viewBox attributes (see parseSvgViewBox).
  const match = svgStr.match(/viewBox=(["'])([^"']+)\1/);
  if (!match) return svgBuffer;
  const parts = match[2]!.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !isFinite(n))) return svgBuffer;
  const [ox, oy, w, h] = parts;
  if (ox === 0 && oy === 0) return svgBuffer; // already correct — skip allocation
  return Buffer.from(
    svgStr.replace(/viewBox=(["'])[^"']*\1/, `viewBox="0 0 ${w} ${h}"`),
    "utf8",
  );
}

/**
 * Rasterize and return the PNG bytes for tile (z, x, y) of the given SVG.
 * Results are cached to disk keyed by svgHash so repeated requests hit disk
 * rather than re-rasterising.
 *
 * The SVG's viewBox origin is normalised to (0, 0) before rasterisation so the
 * tile pixel coordinates match the zone overlay's coordinate frame (both use the
 * same 0-based origin).  Tiles that are already cached are served directly from
 * disk without re-parsing.
 */
async function generateTile(
  svgBuffer: Buffer,
  svgHash: string,
  z: number,
  x: number,
  y: number,
): Promise<Buffer> {
  // Stale-cache guard: the disk cache is keyed by svgHash, but the caller passes
  // the svgBuffer and svgHash separately.  A race between an in-flight tile
  // warmup (holding an old SVG buffer) and a fresh upload could otherwise write
  // a tile generated from a superseded SVG under a hash that no longer matches
  // its content.  Verify the buffer actually hashes to the claimed svgHash so a
  // tile from a superseded floor plan can never be generated or served — the
  // mismatch is loudly rejected instead of silently producing misaligned tiles.
  const actualHash = crypto.createHash("sha256").update(svgBuffer).digest("hex");
  if (actualHash !== svgHash) {
    logger.error(
      { expectedHash: svgHash, actualHash, z, x, y },
      "[floor-plan/tiles] SVG content hash mismatch — refusing to serve/generate a tile for a superseded floor plan",
    );
    throw new Error(
      "SVG content hash does not match the requested floor-plan hash — refusing to serve a stale tile",
    );
  }

  const cachePath = tileCachePath(svgHash, z, x, y);

  try {
    return await fs.readFile(cachePath);
  } catch {
    // Cache misses are expected; do not log filesystem paths or raw errors.
  }

  // Normalise the SVG viewBox origin to (0, 0) so tile pixel coordinates align
  // with the zone overlay coordinate frame on the client.
  const normalizedSvg = normalizeViewBoxOrigin(svgBuffer);

  // Derive the aspect ratio from the SVG's actual viewBox so the tile pyramid
  // stays correct when the floor-plan SVG is replaced with one of different
  // dimensions.  Fall back to the compile-time constant only when the SVG has
  // no parseable viewBox (should never happen for a valid floor-plan SVG).
  const vb = parseSvgViewBox(normalizedSvg);
  if (!vb) {
    logger.warn(
      { svgHash },
      "[floor-plan/tiles] SVG has no parseable viewBox — falling back to hardcoded aspect ratio; tiles may be misaligned if SVG dimensions changed",
    );
  }
  const svgAspect = vb ? vb.w / vb.h : SVG_ASPECT_FALLBACK;

  const gridSize = tileGridSize(z);
  const totalW = TILE_PX * gridSize;
  const totalH = Math.round(totalW / svgAspect);
  const tileW = Math.round(totalW / gridSize);
  const tileH = Math.round(totalH / gridSize);

  await fs.mkdir(TILE_CACHE_DIR, { recursive: true });

  const pngBuffer = await sharp(normalizedSvg)
    .resize(totalW, totalH, { fit: "fill" })
    .extract({ left: x * tileW, top: y * tileH, width: tileW, height: tileH })
    .png({ compressionLevel: 6 })
    .toBuffer();

  await fs.writeFile(cachePath, pngBuffer);
  return pngBuffer;
}

/**
 * Delete all disk-cached tiles for every SVG hash except `keepHash`.
 * Called when a new floor plan is uploaded so stale tiles don't linger.
 */
async function invalidateTileCache(keepHash?: string): Promise<void> {
  try {
    const files = await fs.readdir(TILE_CACHE_DIR);
    await Promise.all(
      files
        .filter((f) => !keepHash || !f.startsWith(keepHash))
        .map((f) => fs.unlink(path.join(TILE_CACHE_DIR, f)).catch(() => {})),
    );
  } catch (err) {
    logger.warn(boundedErrorDiagnostic(err), "[floor-plan/tiles] invalidateTileCache error (cache dir may not exist yet)");
  }
}

async function getLatestMeta() {
  const rows = await db
    .select()
    .from(floorPlanMetaTable)
    .orderBy(
      desc(floorPlanMetaTable.uploadedAt),
      desc(floorPlanMetaTable.id),
    )
    .limit(1);
  return rows[0] ?? null;
}

// ── GET /floor-plan/meta ──────────────────────────────────────────────────────
router.get("/floor-plan/meta", async (_req, res) => {
  try {
    const meta = await getLatestMeta();
    // When a real floor plan has been uploaded AND object storage is configured,
    // return only the content hash needed for client cache validation.
    if (meta && process.env.DEFAULT_OBJECT_STORAGE_BUCKET_ID) {
      res.set("Cache-Control", "public, max-age=300, s-maxage=300, stale-while-revalidate=60");
      res.json({ hash: meta.hash });
      return;
    }
    // Fall back to the bundled SVG so the client always has a floor plan to
    // display even before an admin uploads one or when object storage is absent.
    const hash = getBundledSvgHash();
    res.set("Cache-Control", "public, max-age=60, s-maxage=60, stale-while-revalidate=30");
    res.json({ hash });
  } catch {
    res.status(500).json({ error: "Failed to fetch floor plan metadata" });
  }
});

// ── GET /floor-plan/svg ───────────────────────────────────────────────────────
router.get("/floor-plan/svg", async (_req, res) => {
  try {
    const meta = await getLatestMeta();
    if (meta && process.env.DEFAULT_OBJECT_STORAGE_BUCKET_ID) {
      try {
        const svgBuffer = await readFloorPlanSvg(meta.objectPath);
        const safeSvg = sanitizeFloorPlanSvg(svgBuffer.toString("utf8"));
        res.set("Content-Type", "image/svg+xml");
        res.set("Cache-Control", "public, max-age=3600");
        res.send(safeSvg);
        return;
      } catch (storageErr) {
        getLogger(res).warn(boundedErrorDiagnostic(storageErr), "floor-plan/svg storage read or sanitization failed — falling back to bundled SVG");
      }
    }
    res.set("Content-Type", "image/svg+xml");
    res.set("Cache-Control", "public, max-age=60");
    res.send(getBundledSvg());
  } catch (err) {
    getLogger(res).error(boundedErrorDiagnostic(err), "floor-plan/svg failed to serve bundled SVG");
    res.status(500).json({ error: "Failed to serve floor plan" });
  }
});

// Validate all path segments before generating or returning a cached tile.
const TILE_PATH_WITH_EMPTY_SEGMENT = /^\/floor-plan\/tiles\/([^/]*)\/([^/]*)\/([^/]*)\/?$/;

router.get(TILE_PATH_WITH_EMPTY_SEGMENT, (req, res, next) => {
  const match = req.path.match(TILE_PATH_WITH_EMPTY_SEGMENT);
  if (match?.slice(1).some((segment) => segment === "")) {
    res.status(400).json({ error: "Invalid tile coordinates" });
    return;
  }
  next();
});

router.get("/floor-plan/tiles/:z/:x/:y", async (req, res) => {
  try {
    const z = parseTileCoordinate(req.params.z);
    const x = parseTileCoordinate(req.params.x);
    const y = parseTileCoordinate(req.params.y, true);

    if (z === null || x === null || y === null || z > MAX_Z) {
      res.status(400).json({ error: "Invalid tile coordinates" });
      return;
    }

    const gridSize = tileGridSize(z);
    if (x < 0 || x >= gridSize || y < 0 || y >= gridSize) {
      res.status(400).json({ error: "Tile coordinates out of range" });
      return;
    }

    const meta = await getLatestMeta();
    let svgBuffer: Buffer;
    let svgHash: string;
    if (meta && process.env.DEFAULT_OBJECT_STORAGE_BUCKET_ID) {
      try {
        svgBuffer = await readFloorPlanSvg(meta.objectPath);
        svgHash = meta.hash;
      } catch (storageErr) {
        getLogger(res).warn(
          boundedErrorDiagnostic(storageErr),
          "floor-plan/tiles storage read failed — falling back to bundled SVG",
        );
        svgBuffer = getBundledSvg();
        svgHash = getBundledSvgHash();
      }
    } else {
      svgBuffer = getBundledSvg();
      svgHash = getBundledSvgHash();
    }

    const etag = `"${svgHash}-${z}-${x}-${y}"`;
    res.set("ETag", etag);
    res.set("Cache-Control", "public, max-age=86400");

    if (req.headers["if-none-match"] === etag) {
      res.status(304).end();
      return;
    }

    const pngBuffer = await generateTile(svgBuffer, svgHash, z, x, y);
    res.set("Content-Type", "image/png");
    res.send(pngBuffer);
  } catch (err) {
    getLogger(res).error(boundedErrorDiagnostic(err), "[floor-plan/tiles] error");
    res.status(500).json({ error: "Failed to generate tile" });
  }
});

router.post("/floor-plan/tiles/warmup", async (_req, res) => {
  const log = getLogger(res);
  res.status(202).json({ message: "Tile warmup started" });
  (async () => {
    try {
      const meta = await getLatestMeta();
      if (!meta) return;

      const svgBuffer = await readFloorPlanSvg(meta.objectPath);

      for (let z = 0; z <= WARMUP_MAX_Z; z++) {
        const gridSize = tileGridSize(z);
        for (let y = 0; y < gridSize; y++) {
          for (let x = 0; x < gridSize; x++) {
            try {
              await generateTile(svgBuffer, meta.hash, z, x, y);
            } catch (tileErr) {
              log.warn({ ...boundedErrorDiagnostic(tileErr), z, x, y }, "[floor-plan/warmup] tile generation failed");
            }
          }
        }
      }
    } catch (err) {
      log.warn(boundedErrorDiagnostic(err), "[floor-plan/warmup] warmup error");
    }
  })();
});

// ── POST /admin/floor-plan ────────────────────────────────────────────────────
router.post("/admin/floor-plan", requireAdminAuth, async (req, res) => {
  try {
    const contentLength = Number(req.headers["content-length"] ?? 0);
    if (contentLength > MAX_SVG_BYTES) {
      res.status(413).json({ error: "SVG too large (limit 10 MB)" });
      return;
    }

    const { svg } = req.body as { svg?: string };
    if (!svg || typeof svg !== "string" || !svg.trim()) {
      res.status(400).json({ error: "Missing svg field" });
      return;
    }
    if (!svg.includes("<svg")) {
      res.status(400).json({ error: "Body does not appear to be valid SVG (no <svg> element found)" });
      return;
    }

    let safeSvg: string;
    try {
      safeSvg = sanitizeFloorPlanSvg(svg);
    } catch {
      res.status(400).json({ error: "SVG contains disallowed content and could not be sanitized" });
      return;
    }

    const hash = crypto.createHash("sha256").update(safeSvg).digest("hex");
    const objectPath = await uploadFloorPlanSvg(safeSvg);

    try {
      await db.insert(floorPlanMetaTable).values({ objectPath, hash });
    } catch (err) {
      try {
        await deleteFloorPlanSvg(objectPath);
      } catch (cleanupErr) {
        // Never replace the persistence failure or expose storage details to callers.
        getLogger(res).warn(boundedErrorDiagnostic(cleanupErr), "[floor-plan] failed to remove unreferenced upload");
      }
      getLogger(res).error(boundedErrorDiagnostic(err), "[floor-plan] metadata write failed");
      res.status(500).json({ error: "Failed to save floor plan. Please retry." });
      return;
    }

    // Invalidate all disk-cached tiles from the previous SVG.
    // Keep tiles for the new hash (none yet) — they'll be generated on demand
    // or via the next warmup call.
    await invalidateTileCache(hash);

    res.json({ hash, objectPath });
  } catch (err) {
    getLogger(res).error(boundedErrorDiagnostic(err), "[floor-plan] upload error");
    res.status(500).json({ error: "Failed to upload floor plan" });
  }
});

export default router;
