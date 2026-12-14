import supertest from "supertest";

const mockWhere = jest.fn();
const mockLimit = jest.fn();
const mockSelect = jest.fn(() => ({
  from: () => ({ where: mockWhere }),
}));
const mockInsert = jest.fn();
const mockUpdate = jest.fn();
const mockDelete = jest.fn();
const mockTransaction = jest.fn();
const mockExecute = jest.fn();
const mockValues = jest.fn();
const mockReturning = jest.fn();
const mockConflict = jest.fn();
const mockUpdateSet = jest.fn();
const mockUpdateWhere = jest.fn();
const mockSnapshotLock = jest.fn();
const mockCreateSnapshot = jest.fn();

jest.mock("@workspace/db", () => ({
  db: {
    select: mockSelect, insert: mockInsert, update: mockUpdate, delete: mockDelete,
    transaction: mockTransaction, execute: mockExecute,
  },
  inventoryTable: {},
  usersTable: {},
  misspellingMapTable: {},
  vendorMapTable: {},
  synonymMapTable: {},
  electricalSlangMapTable: {},
  measureEnrichJobTable: {},
  inventoryFtsVector: {},
  abbreviationMapTable: {},
  collectKeywords: jest.fn(() => []),
  findNodeBySlug: jest.fn(),
  getAllTaxonomyKeywords: jest.fn(() => []),
  TAXONOMY: [],
}));
jest.mock("@workspace/integrations-openai-ai-server/batch", () => ({
  batchProcessWithSSE: jest.fn(),
}));
jest.mock("../middlewares/requireAppAuth", () => ({
  requireAppAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock("../middlewares/requireAdminAuth", () => ({
  requireAdminAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
  requireApprovedAdminAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock("../lib/answerCache", () => ({
  invalidateReferenceAnswerCache: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../lib/inventorySnapshot", () => ({
  withInventorySnapshotLock: mockSnapshotLock,
  createInventorySnapshotLocked: mockCreateSnapshot,
}));
jest.mock("../lib/objectStorage", () => ({
  uploadCatalogImage: jest.fn(),
}));

import app from "../app";
import { makeInventoryItemFixture } from "./fixtures/inventoryResponseFixtures";

beforeEach(() => {
  jest.clearAllMocks();
  mockSelect.mockReturnValue({ from: () => ({ where: mockWhere }) });
  mockWhere.mockImplementation(() => ({ limit: mockLimit }));
  mockLimit.mockResolvedValue([]);
  mockExecute.mockResolvedValue(undefined);
  mockInsert.mockReturnValue({ values: mockValues });
  mockValues.mockReturnValue({ onConflictDoUpdate: mockConflict });
  mockConflict.mockReturnValue({ returning: mockReturning });
  mockReturning.mockResolvedValue([]);
  mockUpdate.mockReturnValue({ set: mockUpdateSet });
  mockUpdateSet.mockReturnValue({ where: mockUpdateWhere });
  mockUpdateWhere.mockResolvedValue(undefined);
  const tx = { insert: mockInsert, update: mockUpdate };
  mockTransaction.mockImplementation(async (work) => work(tx));
  mockSnapshotLock.mockImplementation(async (work) => work(tx));
  mockCreateSnapshot.mockResolvedValue(undefined);
});

function expectNoDatabaseWork() {
  expect(mockSelect).not.toHaveBeenCalled();
  expect(mockTransaction).not.toHaveBeenCalled();
  expect(mockSnapshotLock).not.toHaveBeenCalled();
  expect(mockCreateSnapshot).not.toHaveBeenCalled();
  expect(mockInsert).not.toHaveBeenCalled();
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(mockDelete).not.toHaveBeenCalled();
  expect(mockExecute).not.toHaveBeenCalled();
}

describe("GET /api/inventory/barcode/:code", () => {
  it.each(["%", "%ZZ", "%E0%A4%A"])(
    "rejects malformed encoding %s without database access or writes",
    async code => {
      const response = await supertest(app).get(`/api/inventory/barcode/${code}`);
      expect(response.status).toBe(400);
      expect(response.body.error).toMatch(/barcode|encoding/i);
      expect(mockSelect).not.toHaveBeenCalled();
      expect(mockInsert).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
      expect(mockDelete).not.toHaveBeenCalled();
    },
  );

  it("preserves valid encoded barcode lookup response", async () => {
    const row = makeInventoryItemFixture({ barcodes: ["ABC/123"] });
    mockLimit.mockResolvedValue([row]);
    const response = await supertest(app).get("/api/inventory/barcode/ABC%2F123");
    expect(response.status).toBe(200);
    expect(response.body.id).toBe(row.id);
    expect(response.body.barcodes).toEqual(["ABC/123"]);
    expect(mockSelect).toHaveBeenCalledTimes(1);
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("keeps database failures distinct from invalid input", async () => {
    mockLimit.mockRejectedValue(new Error("database unavailable"));
    const response = await supertest(app).get("/api/inventory/barcode/ABC");
    expect(response.status).toBe(500);
    expect(response.body.error).toBe("Barcode lookup failed");
  });
});

describe("POST /api/inventory/upsert-batch/preview", () => {
  it.each([
    [null, /items\[1\].*object/],
    [{ vendor: 3, catalog: "X" }, /items\[1\].vendor.*string/],
    [{ vendor: "ACME", catalog: null }, /items\[1\].catalog.*string/],
    [{ vendor: "ACME", catalog: "X", description: [] }, /items\[1\].description.*string/],
    [{ vendor: "ACME", catalog: "X", binLocations: "A1" }, /items\[1\].binLocations.*array/],
    [{ vendor: "ACME", catalog: "X", binLocations: ["A1", 5] }, /items\[1\].binLocations.*array/],
  ])("rejects malformed later row %j before any DB work", async (badRow, error) => {
    const response = await supertest(app)
      .post("/api/inventory/upsert-batch/preview")
      .send({ items: [{ vendor: "ACME", catalog: "OK" }, badRow] });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(error);
    expect(mockSelect).not.toHaveBeenCalled();
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("returns the existing preview shape for valid rows without writing", async () => {
    mockWhere.mockResolvedValue([
      { vendor: "ACME", catalog: "X", binLocations: ["old"] },
    ]);
    const response = await supertest(app)
      .post("/api/inventory/upsert-batch/preview")
      .send({ items: [
        { vendor: "acme", catalog: "X", binLocations: ["new"], barcodes: ["123"], orderPurchase: 0, orderQuantity: 3 },
        { vendor: "ACME", catalog: "Y", description: "Part", barcodes: [], orderQuantity: 0 },
      ] });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      willReplaceBins: 1,
      willAddBins: 0,
      willPreserveBins: 0,
      noChange: 1,
      rows: [
        { vendor: "acme", catalog: "X", status: "replace", existingBins: ["old"], incomingBins: ["new"] },
        { vendor: "ACME", catalog: "Y", status: "none", existingBins: [], incomingBins: [] },
      ],
    });
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("keeps database failures on the server-error path", async () => {
    mockWhere.mockRejectedValue(new Error("database unavailable"));
    const response = await supertest(app)
      .post("/api/inventory/upsert-batch/preview")
      .send({ items: [{ vendor: "ACME", catalog: "X" }] });
    expect(response.status).toBe(500);
    expect(response.body.error).toBe("Preview failed");
  });
});

describe.each(["test", "production"])("POST /api/inventory/upsert-batch (%s)", databaseEnv => {
  const originalDatabaseEnv = process.env.DATABASE_ENV;

  beforeEach(() => {
    // All DB and snapshot entrypoints are mocked; exercise both route branches
    // without connecting to, or modifying, a production database.
    process.env.DATABASE_ENV = databaseEnv;
  });

  afterEach(() => {
    if (originalDatabaseEnv === undefined) delete process.env.DATABASE_ENV;
    else process.env.DATABASE_ENV = originalDatabaseEnv;
  });

  it.each([
    ...["A1", null, {}, 42, false, ["A1", 5], [null]].map(value => [
      "barcodes", value, "must be an array of strings",
    ]),
    ...["orderPurchase", "orderQuantity"].flatMap(field =>
      [-1, 1.5, "2", null, false, {}, [], Number.MAX_SAFE_INTEGER + 1].map(value => [
        field, value, "must be a non-negative integer",
      ]),
    ),
  ])("preview and save reject later-row %s=%j identically", async (field, value, message) => {
    for (const route of ["/api/inventory/upsert-batch/preview", "/api/inventory/upsert-batch"]) {
      const response = await supertest(app).post(route).send({ items: [
        { vendor: "ACME", catalog: "OK" },
        { vendor: "ACME", catalog: "BAD", [field as string]: value },
      ] });
      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: `items[1].${field} ${message}` });
      expectNoDatabaseWork();
    }
  });

  it.each([
    [null, "items[1] must be an object"],
    [[], "items[1] must be an object"],
    ["row", "items[1] must be an object"],
    [5, "items[1] must be an object"],
    [false, "items[1] must be an object"],
    [{ catalog: "X" }, "items[1].vendor must be a string"],
    [{ vendor: null, catalog: "X" }, "items[1].vendor must be a string"],
    [{ vendor: 3, catalog: "X" }, "items[1].vendor must be a string"],
    [{ vendor: "ACME" }, "items[1].catalog must be a string"],
    [{ vendor: "ACME", catalog: null }, "items[1].catalog must be a string"],
    [{ vendor: "ACME", catalog: [] }, "items[1].catalog must be a string"],
    [{ vendor: "ACME", catalog: "X", description: [] }, "items[1].description must be a string"],
    [{ vendor: "ACME", catalog: "X", description: null }, "items[1].description must be a string"],
    ...["binLocations", "barcodes"].flatMap(field =>
      ["A1", null, {}, ["A1", 5], [null]].map(value => [
        { vendor: "ACME", catalog: "X", [field]: value },
        `items[1].${field} must be an array of strings`,
      ]),
    ),
    ...["orderPurchase", "orderQuantity"].flatMap(field =>
      [-1, 1.5, "2", null, Number.MAX_SAFE_INTEGER + 1].map(value => [
        { vendor: "ACME", catalog: "X", [field]: value },
        `items[1].${field} must be a non-negative integer`,
      ]),
    ),
  ])("rejects malformed later row %j before transactions or snapshots", async (badRow, error) => {
    const response = await supertest(app)
      .post("/api/inventory/upsert-batch")
      .send({ items: [{ vendor: "ACME", catalog: "OK" }, badRow] });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe(error);
    expectNoDatabaseWork();
  });

  it.each([{}, { items: null }, { items: [] }, { items: "rows" }, { items: { length: 2 } }])(
    "rejects invalid items envelope %j without database work",
    async body => {
      const response = await supertest(app).post("/api/inventory/upsert-batch").send(body);
      expect(response.status).toBe(400);
      expect(response.body.error).toBe("No items provided");
      expectNoDatabaseWork();
    },
  );

  it("validates beyond the first 500-row write chunk before any database work", async () => {
    const items = Array.from({ length: 500 }, (_, i) => ({ vendor: "ACME", catalog: `OK-${i}` }));
    const response = await supertest(app)
      .post("/api/inventory/upsert-batch")
      .send({ items: [...items, { vendor: "ACME", catalog: "BAD", barcodes: [42] }] });
    expect(response.status).toBe(400);
    expect(response.body.error).toBe("items[500].barcodes must be an array of strings");
    expectNoDatabaseWork();
  });

  it("keeps the existing batch-size limit", async () => {
    const response = await supertest(app)
      .post("/api/inventory/upsert-batch")
      .send({ items: Array.from({ length: 5001 }, () => ({ vendor: "ACME", catalog: "X" })) });
    expect(response.status).toBe(413);
    expect(response.body.error).toBe("Too many items in batch (max 5000)");
    expectNoDatabaseWork();
  });

  it("preserves valid multi-row transformations, counts and quantity defaults", async () => {
    mockReturning.mockResolvedValue([{ isNew: true }, { isNew: false }]);
    const response = await supertest(app)
      .post("/api/inventory/upsert-batch")
      .send({ items: [
        { vendor: "acme", catalog: "X", description: "", binLocations: [], barcodes: [] },
        { vendor: "other", catalog: "Y", description: "Part", binLocations: ["A1", "B2"],
          barcodes: ["123", "456"], orderPurchase: 0, orderQuantity: 3 },
      ] });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ inserted: 1, updated: 1, total: 2 });
    expect(mockValues).toHaveBeenCalledWith([
      { vendor: "ACME", catalog: "X", description: "", binLocations: [], barcodes: [],
        orderPurchase: -1, orderQuantity: -1, aiKeywords: [] },
      { vendor: "OTHER", catalog: "Y", description: "Part", binLocations: ["A1", "B2"],
        barcodes: ["123", "456"], orderPurchase: 0, orderQuantity: 3, aiKeywords: [] },
    ]);
    expect(mockUpdateSet).toHaveBeenNthCalledWith(1, expect.objectContaining({ orderPurchase: 0, orderQuantity: 0 }));
    expect(mockUpdateSet).toHaveBeenNthCalledWith(2, expect.objectContaining({ orderPurchase: 0 }));
    expect(mockExecute).toHaveBeenCalledTimes(1);
    if (databaseEnv === "production") {
      expect(mockTransaction).not.toHaveBeenCalled();
      expect(mockSnapshotLock).toHaveBeenCalledTimes(1);
      expect(mockCreateSnapshot).toHaveBeenCalledWith(expect.any(Object), "pre-import");
      expect(mockCreateSnapshot.mock.invocationCallOrder[0]).toBeLessThan(mockInsert.mock.invocationCallOrder[0]!);
    } else {
      expect(mockTransaction).toHaveBeenCalledTimes(1);
      expect(mockSnapshotLock).not.toHaveBeenCalled();
      expect(mockCreateSnapshot).not.toHaveBeenCalled();
    }
  });

  it("keeps optional omissions and last duplicate row wins behavior", async () => {
    mockReturning.mockResolvedValue([{ isNew: false }, { isNew: false }]);
    const response = await supertest(app)
      .post("/api/inventory/upsert-batch")
      .send({ items: [
        { vendor: "acme", catalog: "X", description: "Earlier", binLocations: ["old"] },
        { vendor: "ACME", catalog: "X", description: "Later", binLocations: ["new"] },
        { vendor: "", catalog: "" },
      ] });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ inserted: 0, updated: 2, total: 3 });
    expect(mockValues).toHaveBeenCalledWith([
      { vendor: "ACME", catalog: "X", description: "Later", binLocations: ["new"], barcodes: [],
        orderPurchase: -1, orderQuantity: -1, aiKeywords: [] },
      { vendor: "", catalog: "", description: "", binLocations: [], barcodes: [],
        orderPurchase: -1, orderQuantity: -1, aiKeywords: [] },
    ]);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("keeps database failures on the server-error path", async () => {
    mockReturning.mockRejectedValue(new Error("database unavailable"));
    const response = await supertest(app)
      .post("/api/inventory/upsert-batch")
      .send({ items: [{ vendor: "ACME", catalog: "X" }, { vendor: "ACME", catalog: "Y" }] });
    expect(response.status).toBe(500);
    expect(response.body.error).toBe("Upsert failed");
  });
});