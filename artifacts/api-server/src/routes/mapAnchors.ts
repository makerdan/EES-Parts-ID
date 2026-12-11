/**
 * Map anchor-point calibration endpoints.
 *
 * GET  /api/admin/map-anchors          — list all 0–3 saved anchors
 * PUT  /api/admin/map-anchors          — atomically replace all 3 reviewed anchors
 * PUT  /api/admin/map-anchors/:slot     — upsert slot 1, 2, or 3
 * DELETE /api/admin/map-anchors/:slot  — clear a slot
 *
 * All write endpoints are protected by requireAdminAuth.
 * The GET endpoint is also admin-only; the anchor data is only used in the
 * admin calibration screen and by WarehouseMapView when an admin is present.
 */
import {
  ReplaceAdminMapAnchorsBody,
  ReplaceAdminMapAnchorsResponse,
} from "@workspace/api-zod";
import { mapAnchorPointsTable } from "@workspace/db";
import { db } from "@workspace/db";
import { eq } from "drizzle-orm";
import { Router } from "express";

import { requireAdminAuth } from "../middlewares/requireAdminAuth";

const router = Router();

function parseSlot(raw: string): number | null {
  return raw === "1" || raw === "2" || raw === "3" ? Number(raw) : null;
}

interface UpsertBody {
  name: string;
  svgX: number;
  svgY: number;
  worldX: number;
  worldY: number;
}

type AnchorSlot = 1 | 2 | 3;

/** Saved landmark names are limited to the database column's 80 characters. */
const MAP_ANCHOR_NAME_MAX_LENGTH = 80;

/**
 * The one landmark-name rule shared by the single-slot and all-three routes:
 * longer names are shortened to the saved limit rather than rejected.
 */
function normalizeAnchorName(name: string): string {
  return name.slice(0, MAP_ANCHOR_NAME_MAX_LENGTH);
}
type AnchorSetItem = UpsertBody & { id: AnchorSlot };

function parseUpsertBody(body: unknown): UpsertBody | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  const name = typeof b["name"] === "string" ? normalizeAnchorName(b["name"]) : "";
  const svgX = typeof b["svgX"] === "number" && isFinite(b["svgX"]) ? b["svgX"] : null;
  const svgY = typeof b["svgY"] === "number" && isFinite(b["svgY"]) ? b["svgY"] : null;
  const worldX = typeof b["worldX"] === "number" && isFinite(b["worldX"]) ? b["worldX"] : null;
  const worldY = typeof b["worldY"] === "number" && isFinite(b["worldY"]) ? b["worldY"] : null;
  if (svgX === null || svgY === null || worldX === null || worldY === null) return null;
  return { name, svgX, svgY, worldX, worldY };
}

function withNormalizedAnchorNames(body: unknown): unknown {
  if (typeof body !== "object" || body === null) return body;
  const anchors = (body as Record<string, unknown>)["anchors"];
  if (!Array.isArray(anchors)) return body;
  return {
    ...(body as Record<string, unknown>),
    anchors: anchors.map((anchor: unknown) => {
      if (typeof anchor !== "object" || anchor === null) return anchor;
      const name = (anchor as Record<string, unknown>)["name"];
      return typeof name === "string" ? { ...anchor, name: normalizeAnchorName(name) } : anchor;
    }),
  };
}

function parseAnchorSetBody(body: unknown): Array<AnchorSetItem> | null {
  // Shorten names first so the set route accepts the same names as per-slot
  // Save; every other field is still validated strictly.
  const result = ReplaceAdminMapAnchorsBody.safeParse(withNormalizedAnchorNames(body));
  if (!result.success) return null;
  const anchors = result.data.anchors;
  if (new Set(anchors.map((anchor) => anchor.id)).size !== 3) return null;
  return [...anchors].sort((left, right) => left.id - right.id);
}

// GET /admin/map-anchors
router.get("/map-anchors", requireAdminAuth, async (_req, res) => {
  try {
    const anchors = await db
      .select()
      .from(mapAnchorPointsTable)
      .orderBy(mapAnchorPointsTable.id);
    res.json({ anchors });
  } catch {
    res.status(500).json({ error: "Failed to list map anchors" });
  }
});

// PUT /admin/map-anchors — atomically replace the three reviewed slots.
router.put("/map-anchors", requireAdminAuth, async (req, res) => {
  const parsed = parseAnchorSetBody(req.body);
  if (!parsed) {
    res.status(400).json({
      error: "Invalid request body: anchors must contain exactly one finite anchor for each slot (1, 2, and 3), each with a string name",
    });
    return;
  }

  const updatedAt = new Date();
  try {
    const anchors = await db.transaction(async (tx) => {
      const saved: Array<typeof mapAnchorPointsTable.$inferSelect> = [];
      for (const anchor of parsed) {
        const { id, name, svgX, svgY, worldX, worldY } = anchor;
        const [row] = await tx
          .insert(mapAnchorPointsTable)
          .values({ id, name, svgX, svgY, worldX, worldY, updatedAt })
          .onConflictDoUpdate({
            target: mapAnchorPointsTable.id,
            set: { name, svgX, svgY, worldX, worldY, updatedAt },
          })
          .returning();
        if (!row) throw new Error("Map anchor set write returned no row");
        saved.push(row);
      }
      return saved;
    });
    res.json(ReplaceAdminMapAnchorsResponse.parse({ anchors }));
  } catch {
    res.status(500).json({ error: "Failed to save map anchor set" });
  }
});

// PUT /admin/map-anchors/:slot
router.put("/map-anchors/:slot", requireAdminAuth, async (req, res) => {
  const slot = parseSlot(String(req.params["slot"]));
  if (slot === null) {
    res.status(400).json({ error: "Slot must be 1, 2, or 3" });
    return;
  }

  const parsed = parseUpsertBody(req.body);
  if (!parsed) {
    res.status(400).json({ error: "Invalid request body: name (string), svgX/svgY/worldX/worldY (finite numbers) required" });
    return;
  }

  const { name, svgX, svgY, worldX, worldY } = parsed;

  try {
    const [anchor] = await db
      .insert(mapAnchorPointsTable)
      .values({ id: slot, name, svgX, svgY, worldX, worldY, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: mapAnchorPointsTable.id,
        set: { name, svgX, svgY, worldX, worldY, updatedAt: new Date() },
      })
      .returning();
    res.json({ anchor });
  } catch {
    res.status(500).json({ error: "Failed to save map anchor" });
  }
});

// DELETE /admin/map-anchors/:slot
router.delete("/map-anchors/:slot", requireAdminAuth, async (req, res) => {
  const slot = parseSlot(String(req.params["slot"]));
  if (slot === null) {
    res.status(400).json({ error: "Slot must be 1, 2, or 3" });
    return;
  }

  try {
    const [deleted] = await db
      .delete(mapAnchorPointsTable)
      .where(eq(mapAnchorPointsTable.id, slot))
      .returning();
    res.json({ deleted: deleted != null });
  } catch {
    res.status(500).json({ error: "Failed to delete map anchor" });
  }
});

export default router;
