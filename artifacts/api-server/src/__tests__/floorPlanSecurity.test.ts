import { sanitizeFloorPlanSvg } from "@workspace/zone-validation";
import express from "express";
import supertest from "supertest";

const mockLatestMeta = { objectPath: "", hash: "", uploadedAt: new Date(), id: 1 };
let mockStoredSvg = "";

const mockSelectLimit = jest.fn(async () => (mockLatestMeta.objectPath ? [mockLatestMeta] : []));
const mockSelectOrderBy = jest.fn(() => ({
  orderBy: mockSelectOrderBy,
  limit: mockSelectLimit,
}));
const mockSelectFrom = jest.fn(() => ({ orderBy: mockSelectOrderBy }));
const mockSelect = jest.fn(() => ({ from: mockSelectFrom }));
const mockInsertValues = jest.fn(async (value: { objectPath: string; hash: string }) => {
  mockLatestMeta.objectPath = value.objectPath;
  mockLatestMeta.hash = value.hash;
});
const mockInsert = jest.fn(() => ({ values: mockInsertValues }));
const mockUploadFloorPlanSvg = jest.fn(async (svg: string) => {
  mockStoredSvg = svg;
  return "/objects/test/floor-plan.svg";
});

jest.mock("@workspace/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
  },
  floorPlanMetaTable: {
    id: "id",
    uploadedAt: "uploadedAt",
  },
}));

jest.mock("drizzle-orm", () => ({
  desc: (value: unknown) => value,
}));

jest.mock("../lib/objectStorage", () => ({
  deleteFloorPlanSvg: jest.fn(),
  readFloorPlanSvg: jest.fn(async () => Buffer.from(mockStoredSvg, "utf8")),
  uploadFloorPlanSvg: mockUploadFloorPlanSvg,
}));

jest.mock("../lib/logger", () => ({
  boundedErrorDiagnostic: jest.fn(() => ({})),
  getLogger: () => ({ error: jest.fn(), warn: jest.fn() }),
  logger: { error: jest.fn(), warn: jest.fn() },
}));

jest.mock("../middlewares/requireAdminAuth", () => ({
  requireAdminAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import floorPlanRouter from "../routes/floorPlan";

const app = express();
app.use(express.json({ limit: "15mb" }));
app.use("/api", floorPlanRouter);

describe("floor-plan SVG security boundary", () => {
  const previousBucket = process.env.DEFAULT_OBJECT_STORAGE_BUCKET_ID;

  beforeEach(() => {
    mockStoredSvg = "";
    mockLatestMeta.objectPath = "";
    mockLatestMeta.hash = "";
    mockSelect.mockClear();
    mockSelectFrom.mockClear();
    mockSelectOrderBy.mockClear();
    mockSelectLimit.mockClear();
    mockInsert.mockClear();
    mockInsertValues.mockClear();
    mockUploadFloorPlanSvg.mockClear();
    process.env.DEFAULT_OBJECT_STORAGE_BUCKET_ID = "test-bucket";
  });

  afterAll(() => {
    if (previousBucket === undefined) delete process.env.DEFAULT_OBJECT_STORAGE_BUCKET_ID;
    else process.env.DEFAULT_OBJECT_STORAGE_BUCKET_ID = previousBucket;
  });

  it("stores and publicly serves only sanitized markup from an encoded upload", async () => {
    const submittedSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 50" onload="run()">' +
      "<script>run()</script>" +
      "<foreignObject><div>active HTML</div></foreignObject>" +
      '<rect id="valid-floor" width="100" height="50" onclick="run()" style="fill:url(https://example.invalid/pixel)"/>' +
      '<rect id="unsafe-presentation-url" fill="url&#x28;https://example.invalid/pixel&#x29;"/>' +
      "<a href='java&#x73;cript:run()'><path id='linked-floor' d='M0 0H10'/></a>" +
      '<use id="unsafe-control-uri" xlink:href="java&#x09;script:run()"/>' +
      '<use id="safe-local-reference" href="#valid-floor"/>' +
      '<image href="data&#x3a;text/html,active"/>' +
      '<path id="safe-reference" fill="url(#local-gradient)"/>' +
      "</svg>";

    const upload = await supertest(app)
      .post("/api/admin/floor-plan")
      .send({ svg: submittedSvg })
      .expect(200);

    expect(mockUploadFloorPlanSvg).toHaveBeenCalledTimes(1);
    expect(mockStoredSvg).toContain('id="valid-floor"');
    expect(mockStoredSvg).toContain('id="linked-floor"');
    expect(mockStoredSvg).toContain('id="safe-reference"');
    expect(mockStoredSvg).toContain('fill="url(#local-gradient)"');
    expect(mockStoredSvg).toMatch(/<use id="unsafe-control-uri"[^>]*\/>/);
    expect(mockStoredSvg).not.toMatch(/<use id="unsafe-control-uri"[^>]*href=/i);
    expect(mockStoredSvg).toMatch(
      /<use id="safe-local-reference"[^>]*href="#valid-floor"[^>]*\/>/,
    );
    expect(mockStoredSvg).toMatch(/<rect id="unsafe-presentation-url"[^>]*\/>/);
    expect(mockStoredSvg).not.toMatch(/<rect id="unsafe-presentation-url"[^>]*fill=/i);

    expect(sanitizeFloorPlanSvg(mockStoredSvg)).toBe(mockStoredSvg);
    expect(mockStoredSvg).not.toMatch(/<script\b|<foreignObject\b|javascript:|data:text\/html|https:\/\/example\.invalid/i);
    expect(mockStoredSvg).not.toMatch(/\bon[a-z]+\s*=/i);
    expect(upload.body.hash).toBe(mockLatestMeta.hash);
    expect(mockInsertValues).toHaveBeenCalledWith({
      objectPath: "/objects/test/floor-plan.svg",
      hash: upload.body.hash,
    });

    const publicSvgResponse = await supertest(app).get("/api/floor-plan/svg").expect(200);
    const publicSvg = publicSvgResponse.body.toString("utf8");
    expect(publicSvg).toBe(mockStoredSvg);
    expect(publicSvg).not.toMatch(/<script\b|<foreignObject\b|javascript:|data:text\/html/i);
  });

  it("rejects DTD/entity declarations before storage", async () => {
    const response = await supertest(app)
      .post("/api/admin/floor-plan")
      .send({
        svg: '<!DOCTYPE svg [<!ENTITY payload "active">]><svg viewBox="0 0 10 10"><text>&payload;</text></svg>',
      })
      .expect(400);

    expect(response.body.error).toMatch(/could not be sanitized/i);
    expect(mockUploadFloorPlanSvg).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("sanitizes legacy stored bytes before the public SVG response", async () => {
    mockLatestMeta.objectPath = "/objects/legacy-floor-plan.svg";
    mockLatestMeta.hash = "legacy-hash";
    mockStoredSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      "<script>run()</script>" +
      "<a href='java&#x73;cript:run()'><path id='safe-artwork' d='M0 0'/></a>" +
      "</svg>";

    const response = await supertest(app).get("/api/floor-plan/svg").expect(200);

    const safeSvg = response.body.toString("utf8");
    expect(safeSvg).toContain('id="safe-artwork"');
    expect(safeSvg).not.toMatch(/<script\b|javascript:|href\s*=/i);
    expect(mockUploadFloorPlanSvg).not.toHaveBeenCalled();
  });

  it("preserves byte-identical inert SVG artwork", async () => {
    const safeSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50">' +
      '<path id="ordinary-floor" d="M0 0H100V50Z" fill="#eee"/>' +
      "</svg>";

    await supertest(app).post("/api/admin/floor-plan").send({ svg: safeSvg }).expect(200);

    expect(mockUploadFloorPlanSvg).toHaveBeenCalledWith(safeSvg);
  });
});
