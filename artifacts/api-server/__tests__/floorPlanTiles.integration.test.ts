/**
 * Integration tests for GET /api/floor-plan/tiles/:z/:x/:y
 *
 * Covers:
 *   - 200 + image/png for valid tiles at z0–z4 (including edge coordinates)
 *   - 400 for out-of-range x/y at each zoom level
 *   - 400 for z > MAX_Z (z=5) and negative / non-finite params
 *   - 404 when no floor plan has been uploaded
 *   - Cache-Control and ETag headers on successful responses
 *   - URL form with .png suffix (e.g. /tiles/0/0/0.png)
 *
 * sharp is mocked so tile rasterisation does not run during tests — this keeps
 * the suite fast and avoids large-buffer allocations for z4 (16×16 grid).
 * objectStorage is mocked so no GCS calls are made.
 * The real database is used
;
 a test floor-plan-meta row is inserted in
 * beforeAll and deleted in afterAll.
 */

// ── Mock OpenAI BEFORE app is imported ────────────────────────────────────────
jest.mock("@workspace/integrations-openai-ai-server", () => (
{

  openai: 
{

    chat: 
{
 completions: 
{
 create: jest.fn() 
}
 
}
,
    audio: 
{
 transcriptions: 
{
 create: jest.fn() 
}
 
}
,
  
}
,
  generateImageBuffer: jest.fn(),
  editImages: jest.fn(),
  batchProcess: jest.fn(),
  batchProcessWithSSE: jest.fn(),
  isRateLimitError: jest.fn(() => false),
}
))
;


jest.mock("@workspace/integrations-openai-ai-server/batch", () => (
{

  batchProcess: jest.fn(),
  batchProcessWithSSE: jest.fn(),
  isRateLimitError: jest.fn(() => false),
}
))
;


// ── Mock objectStorage — no real GCS calls in tests ───────────────────────────
// The stored SVG string is defined here (name begins with `mock` so Jest's
// hoisted factory may reference it) and re-used below to derive TEST_HASH.  The
// tile route's generateTile() now verifies sha256(svgBuffer) === svgHash before
// serving, so the seeded floor-plan hash MUST equal the hash of these bytes.
const mockFixtureInstance = "floor-plan-tiles"
;

const mockFloorPlanSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
  `<rect width="100" height="100" fill="blue"/><!-- ${mockFixtureInstance} --></svg>`
;

const mockReadFloorPlanSvg = jest.fn(() =>
  Promise.resolve(Buffer.from(mockFloorPlanSvg, "utf8")),
)
;


jest.mock("../src/lib/objectStorage", () => (
{

  readFloorPlanSvg: mockReadFloorPlanSvg,
  uploadFloorPlanSvg: jest.fn(),
  uploadCatalogImage: jest.fn(),
}
))
;


// ── Mock sharp — avoid slow/large rasterisation during tests ──────────────────
// PNG magic bytes so the response body is a recognisable PNG buffer.
const FAKE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
;

const mockSharpFn = jest.fn()
;


jest.mock("sharp", () => 
{

  const chain = 
{

    resize: jest.fn().mockReturnThis(),
    extract: jest.fn().mockReturnThis(),
    png: jest.fn().mockReturnThis(),
    toBuffer: jest.fn().mockResolvedValue(FAKE_PNG),
  
}
;

  mockSharpFn.mockImplementation(() => chain)
;

  return mockSharpFn
;

}
)
;


// ── Imports ───────────────────────────────────────────────────────────────────
import crypto from "node:crypto"
;
import fs from "node:fs/promises"
;
import os from "node:os"
;
import path from "node:path"
;


import 
{
 db, floorPlanMetaTable 
}
 from "@workspace/db"
;

import 
{
 eq 
}
 from "drizzle-orm"
;

import supertest from "supertest"
;


import app from "../src/app"
;
import { acquireFloorPlanFixtureLock } from "./helpers/floorPlanFixtureLock"
;
import { setTestEnv } from "./helpers/testEnv"
;


// ── Test fixture constants ────────────────────────────────────────────────────
// TEST_HASH must equal the sha256 of the SVG bytes returned by the mocked
// readFloorPlanSvg — generateTile() now rejects tiles whose buffer hash does not
// match the requested floor-plan hash.
const TEST_HASH = crypto.createHash("sha256").update(mockFloorPlanSvg).digest("hex")
;

const TEST_OBJECT_PATH = `/objects/jest-test/${mockFixtureInstance}/floor-plan/warehouse-map.svg`
;
const TILE_CACHE_DIR = path.join(os.tmpdir(), "floor-plan-tiles")
;
let releaseFloorPlanFixtureLock: (() => Promise<void>) | undefined
;
let restoreTestEnv: (() => void) | undefined
;


// ── Helpers ───────────────────────────────────────────────────────────────────
async function seedFloorPlan() 
{

  await cleanupFloorPlan()
;
  await db
    .insert(floorPlanMetaTable)
    .values(
{
 objectPath: TEST_OBJECT_PATH,
 hash: TEST_HASH,
 uploadedAt: new Date("2099-01-01T00:00:00.000Z"),
}
)
;

}


async function cleanupFloorPlan() 
{

  await db
    .delete(floorPlanMetaTable)
    .where(eq(floorPlanMetaTable.hash, TEST_HASH))
;

}

async function cleanupTileCache() {
  const files = await fs.readdir(TILE_CACHE_DIR).catch(() => []);
  await Promise.all(
    files
      .filter((file) => file.startsWith(`${TEST_HASH}_`))
      .map((file) => fs.unlink(path.join(TILE_CACHE_DIR, file)).catch(() => {})),
  );
}


// ─────────────────────────────────────────────────────────────────────────────
// Suite — valid floor plan in DB → 200 / 400
// ─────────────────────────────────────────────────────────────────────────────

describe("GET /api/floor-plan/tiles — floor plan present", () => 
{

  beforeAll(async () => 
{

    releaseFloorPlanFixtureLock = await acquireFloorPlanFixtureLock()
;
    try {
      restoreTestEnv = setTestEnv({
        DEFAULT_OBJECT_STORAGE_BUCKET_ID: "jest-floor-plan-tiles-bucket",
      })
;
      await cleanupTileCache()
;
      await seedFloorPlan()
;
    } catch (error) {
      await releaseFloorPlanFixtureLock()
;
      releaseFloorPlanFixtureLock = undefined
;
      restoreTestEnv?.()
;
      restoreTestEnv = undefined
;
      throw error
;
    }

  
}
, 15_000)
;


  afterAll(async () => 
{

    try {
      await cleanupFloorPlan()
;
      await cleanupTileCache()
;
    } finally {
      try {
        await releaseFloorPlanFixtureLock?.()
      } finally {
        restoreTestEnv?.()
;
        restoreTestEnv = undefined
;
      }
;
      releaseFloorPlanFixtureLock = undefined
;
    }

  
}
, 15_000)
;


  // ── 200 success cases ───────────────────────────────────────────────────────

  describe("200 for valid tiles across all zoom levels", () => 
{

    const validCases: Array<
{
 z: number
;
 x: number
;
 y: number
;
 label: string 
}
> = [
      
{
 z: 0, x: 0, y: 0, label: "z=0 single tile" 
}
,
      
{
 z: 1, x: 0, y: 0, label: "z=1 first tile" 
}
,
      
{
 z: 1, x: 1, y: 1, label: "z=1 last tile (2×2 grid)" 
}
,
      
{
 z: 2, x: 0, y: 0, label: "z=2 first tile" 
}
,
      
{
 z: 2, x: 3, y: 3, label: "z=2 last tile (4×4 grid)" 
}
,
      
{
 z: 3, x: 0, y: 0, label: "z=3 first tile" 
}
,
      
{
 z: 3, x: 7, y: 7, label: "z=3 last tile (8×8 grid)" 
}
,
      
{
 z: 4, x: 0, y: 0, label: "z=4 first tile" 
}
,
      
{
 z: 4, x: 15, y: 15, label: "z=4 last tile (16×16 grid)" 
}
,
      
{
 z: 4, x: 0, y: 15, label: "z=4 bottom-left tile" 
}
,
      
{
 z: 4, x: 15, y: 0, label: "z=4 top-right tile" 
}
,
    ]
;


    for (const 
{
 z, x, y, label 
}
 of validCases) 
{

      it(`returns 200 + image/png for ${label}`, async () => 
{

        const res = await supertest(app)
          .get(`/api/floor-plan/tiles/${z}/${x}/${y}`)
          .expect(200)
;

        expect(res.headers["content-type"]).toMatch(/image\/png/)
;

        expect(res.body).toBeInstanceOf(Buffer)
;

      
}
)
;

    
}

  
}
)
;


  it("accepts .png suffix in the URL (e.g. /tiles/0/0/0.png)", async () => 
{

    const res = await supertest(app)
      .get("/api/floor-plan/tiles/0/0/0.png")
      .expect(200)
;

    expect(res.headers["content-type"]).toMatch(/image\/png/)
;

  
}
)
;


  // ── Header assertions ───────────────────────────────────────────────────────

  it("sets Cache-Control: public, max-age=86400 on a successful tile response", async () => 
{

    const res = await supertest(app)
      .get("/api/floor-plan/tiles/0/0/0")
      .expect(200)
;

    expect(res.headers["cache-control"]).toBe("public, max-age=86400")
;

  
}
)
;


  it("sets an ETag header on a successful tile response", async () => 
{

    const res = await supertest(app)
      .get("/api/floor-plan/tiles/0/0/0")
      .expect(200)
;

    expect(res.headers["etag"]).toBeDefined()
;

    expect(typeof res.headers["etag"]).toBe("string")
;

    expect((res.headers["etag"] as string).length).toBeGreaterThan(0)
;

  
}
)
;


  it("ETag encodes the hash and tile coordinates", async () => 
{

    const res = await supertest(app)
      .get("/api/floor-plan/tiles/2/3/1")
      .expect(200)
;

    const etag = res.headers["etag"] as string
;

    expect(etag).toBe(`"${TEST_HASH}-2-3-1"`)
;

  
}
)
;


  it("returns 304 when If-None-Match matches the ETag", async () => 
{

    const first = await supertest(app)
      .get("/api/floor-plan/tiles/0/0/0")
      .expect(200)
;

    const etag = first.headers["etag"] as string
;


    await supertest(app)
      .get("/api/floor-plan/tiles/0/0/0")
      .set("If-None-Match", etag)
      .expect(304)
;

  
}
)
;


  // ── 400 out-of-range cases ──────────────────────────────────────────────────

  describe("400 for out-of-range coordinates", () => 
{

    const outOfRangeCases: Array<
{
 path: string
;
 label: string 
}
> = [
      // z=0: grid is 1×1 so only (0,0) is valid
      
{
 path: "/api/floor-plan/tiles/0/1/0", label: "z=0 x=1 (out of 1×1 grid)" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/0/1", label: "z=0 y=1 (out of 1×1 grid)" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/-1/0", label: "z=0 negative x" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/0/-1", label: "z=0 negative y" 
}
,
      // z=1: grid is 2×2, so x/y can only be 0 or 1
      
{
 path: "/api/floor-plan/tiles/1/2/0", label: "z=1 x=2 (out of 2×2 grid)" 
}
,
      
{
 path: "/api/floor-plan/tiles/1/0/2", label: "z=1 y=2 (out of 2×2 grid)" 
}
,
      // z=2: grid is 4×4, so x/y must be 0–3
      
{
 path: "/api/floor-plan/tiles/2/4/0", label: "z=2 x=4 (out of 4×4 grid)" 
}
,
      
{
 path: "/api/floor-plan/tiles/2/0/4", label: "z=2 y=4 (out of 4×4 grid)" 
}
,
      
{
 path: "/api/floor-plan/tiles/2/-1/0", label: "z=2 negative x" 
}
,
      
{
 path: "/api/floor-plan/tiles/2/0/-1", label: "z=2 negative y" 
}
,
      // z=3: grid is 8×8, so x/y must be 0–7
      
{
 path: "/api/floor-plan/tiles/3/8/0", label: "z=3 x=8 (out of 8×8 grid)" 
}
,
      
{
 path: "/api/floor-plan/tiles/3/0/8", label: "z=3 y=8 (out of 8×8 grid)" 
}
,
      
{
 path: "/api/floor-plan/tiles/3/-1/0", label: "z=3 negative x" 
}
,
      
{
 path: "/api/floor-plan/tiles/3/0/-1", label: "z=3 negative y" 
}
,
      // z=4: grid is 16×16, so x/y must be 0–15
      
{
 path: "/api/floor-plan/tiles/4/16/0", label: "z=4 x=16 (out of 16×16 grid)" 
}
,
      
{
 path: "/api/floor-plan/tiles/4/0/16", label: "z=4 y=16 (out of 16×16 grid)" 
}
,
      
{
 path: "/api/floor-plan/tiles/4/-1/0", label: "z=4 negative x" 
}
,
      
{
 path: "/api/floor-plan/tiles/4/0/-1", label: "z=4 negative y" 
}
,
    ]
;


    for (const 
{
 path, label 
}
 of outOfRangeCases) 
{

      it(`returns 400 for ${label}`, async () => 
{

        const res = await supertest(app).get(path).expect(400)
;

        expect(res.body).toHaveProperty("error")
;

      
}
)
;

    
}

  
}
)
;


  describe("400 for invalid zoom levels", () => 
{

    it("returns 400 for z=5 (exceeds MAX_Z=4)", async () => 
{

      const res = await supertest(app)
        .get("/api/floor-plan/tiles/5/0/0")
        .expect(400)
;

      expect(res.body).toHaveProperty("error")
;

    
}
)
;


    it("returns 400 for z=-1 (negative zoom)", async () => 
{

      const res = await supertest(app)
        .get("/api/floor-plan/tiles/-1/0/0")
        .expect(400)
;

      expect(res.body).toHaveProperty("error")
;

    
}
)
;


    it("returns 400 for non-numeric z", async () => 
{

      const res = await supertest(app)
        .get("/api/floor-plan/tiles/abc/0/0")
        .expect(400)
;

      expect(res.body).toHaveProperty("error")
;

    
}
)
;


    it("returns 400 for non-numeric x", async () => 
{

      const res = await supertest(app)
        .get("/api/floor-plan/tiles/0/abc/0")
        .expect(400)
;

      expect(res.body).toHaveProperty("error")
;

    
}
)
;


    it("returns 400 for non-numeric y", async () => 
{

      const res = await supertest(app)
        .get("/api/floor-plan/tiles/0/0/abc")
        .expect(400)
;

      expect(res.body).toHaveProperty("error")
;

    
}
)
;

  
}
)
;


  describe("400 for malformed coordinate segments", () => 
{

    const malformedCases: Array<
{
 path: string
;
 label: string 
}
> = [
      
{
 path: "/api/floor-plan/tiles/1abc/0/0", label: "partially numeric z" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/1abc/0", label: "partially numeric x" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/0/1abc", label: "partially numeric y" 
}
,
      
{
 path: "/api/floor-plan/tiles/0.5/0/0", label: "decimal z" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/0.5/0", label: "decimal x" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/0/0.5", label: "decimal y" 
}
,
      
{
 path: "/api/floor-plan/tiles/+0/0/0", label: "signed z" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/-0/0", label: "signed x" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/0/-0", label: "signed y" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/0/0.PNG", label: "uppercase extension" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/0/0.png.png", label: "repeated extension" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/0/0foo.png", label: "malformed extension" 
}
,
      
{
 path: "/api/floor-plan/tiles/0/0/%200", label: "encoded whitespace" 
}
,
      
{
 path: "/api/floor-plan/tiles/0//0", label: "empty x" 
}
,
      
{

        path: "/api/floor-plan/tiles/999999999999999999999999/0/0",
        label: "overflow-like z",
      
}
,
    ]
;


    for (const 
{
 path, label 
}
 of malformedCases) 
{

      it(`returns 400 for ${label}`, async () => 
{

        const res = await supertest(app).get(path).expect(400)
;

        expect(res.body).toEqual(
{
 error: "Invalid tile coordinates" 
}
)
;

      
}
)
;

    
}


    it("returns 400 for an empty y coordinate", async () => 
{

      const res = await supertest(app)
        .get("/api/floor-plan/tiles/0/0/")
        .expect(400)
;

      expect(res.body).toEqual(
{
 error: "Invalid tile coordinates" 
}
)
;

    
}
)
;

  
}
)
;


  it("does not let malformed coordinates reuse the valid tile cache or ETag", async () => 
{

    const valid = await supertest(app)
      .get("/api/floor-plan/tiles/0/0/0")
      .expect(200)
;

    const validEtag = valid.headers["etag"] as string
;

    const readsAfterValidRequest = mockReadFloorPlanSvg.mock.calls.length
;

    mockSharpFn.mockClear()
;


    const malformed = await supertest(app)
      .get("/api/floor-plan/tiles/0/0/0foo")
      .expect(400)
;


    expect(malformed.headers["etag"]).not.toBe(validEtag)
;

    expect(mockReadFloorPlanSvg.mock.calls.length).toBe(readsAfterValidRequest)
;

    expect(mockSharpFn).not.toHaveBeenCalled()
;


    await supertest(app)
      .get("/api/floor-plan/tiles/0/0/0")
      .set("If-None-Match", validEtag)
      .expect(304)
;

  
}
)
;

}
)
;
