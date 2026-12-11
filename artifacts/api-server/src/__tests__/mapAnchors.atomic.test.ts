import express from "express";
import supertest from "supertest";

type AnchorRow = {
  id: number;
  name: string;
  svgX: number;
  svgY: number;
  worldX: number;
  worldY: number;
  updatedAt: Date;
};

let persistedAnchors: AnchorRow[] = [];
let failOnSlot: number | null = null;

function cloneRows(rows: AnchorRow[]): AnchorRow[] {
  return rows.map((row) => ({ ...row }));
}

function makeRow(values: Omit<AnchorRow, "updatedAt"> & { updatedAt?: Date }): AnchorRow {
  return { ...values, updatedAt: values.updatedAt ?? new Date("2026-01-01T00:00:00.000Z") };
}

const mockSelect = jest.fn(() => ({
  from: jest.fn(() => {
    const query = Promise.resolve(cloneRows(persistedAnchors));
    Object.assign(query, { orderBy: jest.fn(() => query) });
    return query;
  }),
}));

const mockInsert = jest.fn(() => ({
  values: jest.fn((values: Omit<AnchorRow, "updatedAt"> & { updatedAt?: Date }) => ({
    onConflictDoUpdate: jest.fn(() => ({
      returning: jest.fn(async () => {
        const row = makeRow(values);
        persistedAnchors = [
          ...persistedAnchors.filter((anchor) => anchor.id !== row.id),
          row,
        ].sort((left, right) => left.id - right.id);
        return [row];
      }),
    })),
  })),
}));

const mockTransaction = jest.fn(async (callback: (tx: any) => Promise<unknown>) => {
  // Model PostgreSQL transaction visibility: writes are staged privately and
  // become visible to readers only after the complete callback resolves.
  let staged = cloneRows(persistedAnchors);
  const tx = {
    insert: jest.fn(() => ({
      values: jest.fn((values: Omit<AnchorRow, "updatedAt"> & { updatedAt?: Date }) => ({
        onConflictDoUpdate: jest.fn(() => ({
          returning: jest.fn(async () => {
            if (failOnSlot === values.id) {
              failOnSlot = null;
              throw new Error("injected failure during anchor-set write");
            }
            const row = makeRow(values);
            staged = [
              ...staged.filter((anchor) => anchor.id !== row.id),
              row,
            ].sort((left, right) => left.id - right.id);
            return [row];
          }),
        })),
      })),
    })),
  };

  const result = await callback(tx);
  persistedAnchors = staged;
  return result;
});

jest.mock("@workspace/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    transaction: mockTransaction,
  },
  adminPreferencesTable: { id: "id", zoneAlignX: "zone_align_x", zoneAlignY: "zone_align_y", zoneAlignScale: "zone_align_scale" },
  inventoryTable: {},
  mapAnchorPointsTable: {
    id: "id",
    name: "name",
    svgX: "svg_x",
    svgY: "svg_y",
    worldX: "world_x",
    worldY: "world_y",
    updatedAt: "updated_at",
  },
  warehouseZoneTable: {},
}));

jest.mock("../middlewares/requireAdminAuth", () => ({
  requireAdminAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import mapAnchorsRouter from "../routes/mapAnchors";
import warehouseZonesRouter from "../routes/warehouseZones";

const app = express();
app.use(express.json());
app.use("/api/admin", mapAnchorsRouter);
app.use("/api/warehouse-zones", warehouseZonesRouter);

const previousSet: AnchorRow[] = [
  makeRow({ id: 1, name: "Old north", svgX: 10, svgY: 20, worldX: 1, worldY: 2 }),
  makeRow({ id: 2, name: "Old south", svgX: 30, svgY: 40, worldX: 3, worldY: 4 }),
  makeRow({ id: 3, name: "Old west", svgX: 50, svgY: 60, worldX: 5, worldY: 6 }),
];

const reviewedSet = [
  { id: 1, name: "New north", svgX: 110, svgY: 120, worldX: 11, worldY: 12 },
  { id: 2, name: "New south", svgX: 130, svgY: 140, worldX: 13, worldY: 14 },
  { id: 3, name: "New west", svgX: 150, svgY: 160, worldX: 15, worldY: 16 },
];

function publicCoordinates(rows: AnchorRow[]) {
  return rows.map(({ name, svgX, svgY, worldX, worldY }) => ({
    name,
    svgX,
    svgY,
    worldX,
    worldY,
  }));
}

beforeEach(() => {
  persistedAnchors = cloneRows(previousSet);
  failOnSlot = null;
  jest.clearAllMocks();
});

describe("PUT /api/admin/map-anchors — atomic reviewed set", () => {
  it("validates the complete set before opening a transaction", async () => {
    const response = await supertest(app)
      .put("/api/admin/map-anchors")
      .send({ anchors: [reviewedSet[0], reviewedSet[1], reviewedSet[1]] })
      .expect(400);

    expect(response.body.error).toMatch(/exactly one finite anchor for each slot/i);
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(persistedAnchors).toEqual(previousSet);
  });

  it("keeps public readers on the complete old set when a later staged write fails", async () => {
    failOnSlot = 2;

    await supertest(app)
      .put("/api/admin/map-anchors")
      .send({ anchors: reviewedSet })
      .expect(500, { error: "Failed to save map anchor set" });

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(persistedAnchors).toEqual(previousSet);

    const publicResponse = await supertest(app)
      .get("/api/warehouse-zones/anchors")
      .expect(200);
    expect(publicResponse.body.anchors).toEqual(publicCoordinates(previousSet));
  });

  it("publishes all three reviewed anchors together after the transaction succeeds", async () => {
    const response = await supertest(app)
      .put("/api/admin/map-anchors")
      .send({ anchors: reviewedSet })
      .expect(200);

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(response.body.anchors).toHaveLength(3);
    expect(response.body.anchors.map((anchor: AnchorRow) => anchor.id)).toEqual([1, 2, 3]);

    const publicResponse = await supertest(app)
      .get("/api/warehouse-zones/anchors")
      .expect(200);
    expect(publicResponse.body.anchors).toEqual(publicCoordinates(
      reviewedSet.map((anchor) => makeRow(anchor)),
    ));
  });

  it("retains the explicit single-slot Save route outside the set transaction", async () => {
    await supertest(app)
      .put("/api/admin/map-anchors/1")
      .send({ name: "Saved one slot", svgX: 7, svgY: 8, worldX: 9, worldY: 10 })
      .expect(200);

    expect(mockTransaction).not.toHaveBeenCalled();
    expect(persistedAnchors.find((anchor) => anchor.id === 1)).toMatchObject({
      name: "Saved one slot",
      svgX: 7,
      worldX: 9,
    });
    expect(persistedAnchors.find((anchor) => anchor.id === 2)).toEqual(previousSet[1]);
  });
});

describe("map-anchor landmark names longer than 80 characters", () => {
  const longName = `Loading dock ${"x".repeat(100)}`;
  const shortened = longName.slice(0, 80);

  it("set route and single-slot route save the same shortened name", async () => {
    await supertest(app)
      .put("/api/admin/map-anchors/1")
      .send({ name: longName, svgX: 7, svgY: 8, worldX: 9, worldY: 10 })
      .expect(200);
    const singleSlotName = persistedAnchors.find((anchor) => anchor.id === 1)?.name;

    const response = await supertest(app)
      .put("/api/admin/map-anchors")
      .send({ anchors: reviewedSet.map((anchor) => ({ ...anchor, name: longName })) })
      .expect(200);

    expect(singleSlotName).toBe(shortened);
    expect(singleSlotName).toHaveLength(80);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(response.body.anchors.map((anchor: AnchorRow) => anchor.name)).toEqual([
      shortened, shortened, shortened,
    ]);
    expect(persistedAnchors.map((anchor) => anchor.name)).toEqual([
      singleSlotName, singleSlotName, singleSlotName,
    ]);
  });

  it("still rejects other invalid fields with a clear 400 and leaves the set unchanged", async () => {
    const response = await supertest(app)
      .put("/api/admin/map-anchors")
      .send({
        anchors: [
          { ...reviewedSet[0], name: longName },
          { ...reviewedSet[1], svgX: "not a number" },
          reviewedSet[2],
        ],
      })
      .expect(400);

    expect(response.body.error).toMatch(/exactly one finite anchor for each slot/i);
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(persistedAnchors).toEqual(previousSet);
  });

  it("rejects a set anchor whose name is not a string", async () => {
    await supertest(app)
      .put("/api/admin/map-anchors")
      .send({ anchors: [{ ...reviewedSet[0], name: 42 }, reviewedSet[1], reviewedSet[2]] })
      .expect(400);
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
