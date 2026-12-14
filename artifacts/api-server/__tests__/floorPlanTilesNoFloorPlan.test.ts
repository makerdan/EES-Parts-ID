/**
 * Tests for GET /api/floor-plan/tiles when no floor plan has been uploaded.
 *
 * The real database is not used here — @workspace/db is fully mocked so that
 * getLatestMeta() always returns null, regardless of what rows exist in the
 * shared dev database. The bundled floor plan remains available as the public
 * bootstrap layout.
 */

// ── Mock OpenAI BEFORE app is imported ────────────────────────────────────────
jest.mock("@workspace/integrations-openai-ai-server", () => ({
  openai: {
    chat: { completions: { create: jest.fn() } },
    audio: { transcriptions: { create: jest.fn() } },
  },
  generateImageBuffer: jest.fn(),
  editImages: jest.fn(),
  batchProcess: jest.fn(),
  batchProcessWithSSE: jest.fn(),
  isRateLimitError: jest.fn(() => false),
}));

jest.mock("@workspace/integrations-openai-ai-server/batch", () => ({
  batchProcess: jest.fn(),
  batchProcessWithSSE: jest.fn(),
  isRateLimitError: jest.fn(() => false),
}));

// ── Mock @workspace/db so getLatestMeta() returns null ───────────────────────
// The tile route calls:
//   db.select().from(floorPlanMetaTable).orderBy(...).limit(1)
// We intercept the full drizzle query chain and resolve with an empty array.
jest.mock("@workspace/db", () => {
  const limitMock = jest.fn().mockResolvedValue([]);
  const orderByMock = jest.fn(() => ({ limit: limitMock }));
  const fromMock = jest.fn(() => ({ orderBy: orderByMock }));
  const selectMock = jest.fn(() => ({ from: fromMock }));

  return {
    db: { select: selectMock },
    floorPlanMetaTable: {},
    pool: { end: jest.fn().mockResolvedValue(undefined) },
    inventoryTable: {},
    warehouseZoneTable: {},
  };
});

// ── Mock objectStorage — not reached when there is no floor plan, but the
//    module is still imported by the route file so it must be mockable ─────────
jest.mock("../src/lib/objectStorage", () => ({
  readFloorPlanSvg: jest.fn(),
  uploadFloorPlanSvg: jest.fn(),
  uploadCatalogImage: jest.fn(),
}));

// ── Imports ───────────────────────────────────────────────────────────────────
// Only this Jest environment sees the private tmp root. Never remove or depend
// on the application's shared floor-plan-tiles cache.
jest.mock("node:os", () => {
  const actual = jest.requireActual<typeof import("node:os")>("node:os");
  const fs = jest.requireActual<typeof import("node:fs")>("node:fs");
  const path = jest.requireActual<typeof import("node:path")>("node:path");
  const root = fs.mkdtempSync(path.join(actual.tmpdir(), "fallback-tiles-test-"));
  return { ...actual, tmpdir: () => root };
});

import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import supertest from "supertest";
import app from "../src/app";
import { WAREHOUSE_MAP_SVG } from "../src/assets/warehouse-map-raw";
import { readFloorPlanSvg } from "../src/lib/objectStorage";

const privateRoot = os.tmpdir();
const hash = crypto.createHash("sha256").update(WAREHOUSE_MAP_SVG).digest("hex");
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

async function assertPng(body: Buffer) {
  expect(Buffer.isBuffer(body)).toBe(true);
  expect(body.subarray(0, 8)).toEqual(pngSignature);
  // Decode pixels too: a header or content-type alone is not a valid PNG.
  const { data, info } = await sharp(body).raw().toBuffer({ resolveWithObject: true });
  expect(info.width).toBe(512);
  expect(info.height).toBeGreaterThan(0);
  expect(data.length).toBe(info.width * info.height * info.channels);
}

afterAll(async () => {
  await fs.rm(privateRoot, { recursive: true, force: true });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite — no floor plan in DB → bundled fallback
// ─────────────────────────────────────────────────────────────────────────────

describe("GET /api/floor-plan/tiles — no floor plan uploaded", () => {
  it("returns the bundled fallback tile for z=0 when no upload exists", async () => {
    const res = await supertest(app)
      .get("/api/floor-plan/tiles/0/0/0")
      .expect(200);
    expect(res.headers["content-type"]).toMatch(/image\/png/);
    await assertPng(res.body);
  });

  it("returns the bundled fallback tile at z=4 when no upload exists", async () => {
    const cacheFile = path.join(privateRoot, "floor-plan-tiles", `${hash}_4_7_7.png`);
    await expect(fs.stat(cacheFile)).rejects.toMatchObject({ code: "ENOENT" });
    const coldStart = performance.now();
    const res = await supertest(app)
      .get("/api/floor-plan/tiles/4/7/7")
      .expect(200);
    const coldMs = performance.now() - coldStart;
    expect(res.headers["content-type"]).toMatch(/image\/png/);
    await assertPng(res.body);
    expect(await fs.readFile(cacheFile)).toEqual(res.body);
    expect(readFloorPlanSvg).not.toHaveBeenCalled();

    const warmStart = performance.now();
    const warm = await supertest(app).get("/api/floor-plan/tiles/4/7/7").expect(200);
    const warmMs = performance.now() - warmStart;
    expect(warm.body).toEqual(res.body);
    console.info(`[fallback-tiles] private cold z=4 ${coldMs.toFixed(1)}ms; warm ${warmMs.toFixed(1)}ms`);
  });

  it("returns the bundled fallback tile with .png suffix", async () => {
    const res = await supertest(app)
      .get("/api/floor-plan/tiles/0/0/0.png")
      .expect(200);
    expect(res.headers["content-type"]).toMatch(/image\/png/);
    await assertPng(res.body);
  });
});
