import type { InventoryItem } from "@workspace/api-client-react";

const mockInvalidateAllCachesAfterSave = jest.fn().mockResolvedValue({
  ok: true,
  failures: [],
});

jest.mock("@workspace/api-client-react", () => ({
  ...jest.requireActual("@workspace/api-client-react"),
  getListInventoryQueryKey: jest.fn(() => ["inventory"]),
}));

jest.mock("@/utils/editItemCache", () => ({
  invalidateAllCachesAfterSave: (...args: unknown[]) => mockInvalidateAllCachesAfterSave(...args),
}));

import {
  coordinateSharedPartSave,
  normalizeSharedPartDraft,
  type SharedPartSaveCacheContext,
  type SharedPartSaveCapabilities,
  type SharedPartSaveDraft,
  type SharedPartSaveWriters,
} from "@/utils/sharedPartSaveCoordinator";
import type { InventorySaveField } from "@/utils/inventoryWrite";

function makeItem(overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: 42,
    catalog: "PART-X",
    description: "Old description",
    binLocations: ["A1"],
    barcodes: ["111"],
    aiKeywords: ["old"],
    orderPurchase: 1,
    orderQuantity: 2,
    totalOpOq: 3,
    dimensions: { length: 1, width: null, height: null, diameter: null },
    imageUrl: null,
    imageUrl2: null,
    ...overrides,
  } as InventoryItem;
}

function makeCache() {
  const restored: Array<[unknown, unknown]> = [];
  const inventory = [["inventory", { page: 1 }], { items: [{ id: 42 }] }] as [unknown, unknown];
  const search = [["searchInventory", { keywords: "part" }], { results: [{ item: { id: 42 } }] }] as [unknown, unknown];
  const queryClient = {
    getQueriesData: jest.fn((filter: { predicate: (q: { queryKey: unknown }) => boolean }) =>
      filter.predicate({ queryKey: inventory[0] }) ? [inventory] : [search],
    ),
    setQueryData: jest.fn((key: unknown, value: unknown) => {
      restored.push([key, value]);
    }),
    setQueriesData: jest.fn(),
    invalidateQueries: jest.fn().mockResolvedValue(undefined),
  };
  return {
    queryClient: queryClient as unknown as SharedPartSaveCacheContext["queryClient"],
    restored,
    asyncStorage: {
      getItem: jest.fn().mockResolvedValue(null),
      setItem: jest.fn().mockResolvedValue(undefined),
    },
  };
}

function draft(overrides: Partial<Parameters<typeof coordinateSharedPartSave>[0]["draft"]> = {}) {
  return {
    description: "  New description ",
    bins: ["A1"],
    pendingBin: "B2",
    barcodes: ["111"],
    pendingBarcode: "222",
    keywords: ["Old"],
    pendingKeyword: "Breaker",
    op: "4",
    oq: "5",
    dimensions: { length: "2.04", width: "", height: null, diameter: null },
    ...overrides,
  };
}

describe("coordinateSharedPartSave", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockInvalidateAllCachesAfterSave.mockResolvedValue({ ok: true, failures: [] });
  });

  it("normalizes pending values once and suppresses invalid order writes", () => {
    const result = normalizeSharedPartDraft({
      ...draft(),
      op: "-1",
      oq: "1.5",
    });

    expect(result.normalized).toMatchObject({
      description: "New description",
      bins: ["A1", "B2"],
      barcodes: ["111", "222"],
      keywords: ["old", "breaker"],
      dimensions: { length: 2, width: null, height: null, diameter: null },
    });
    expect(result.invalidFields).toEqual({
      opoq: "OP and OQ must be non-negative whole numbers.",
    });
  });

  it.each(["-12.5", "1..2", "100001"])(
    "rejects malformed shared dimension input %s instead of normalizing it",
    (value) => {
      expect(() =>
        normalizeSharedPartDraft(draft({
          dimensions: { length: value, width: "", height: "", diameter: "" },
        })),
      ).toThrow("Enter a non-negative number up to 100,000");
    },
  );

  type WriterMappingCase = {
    name: string;
    field: InventorySaveField;
    current: InventoryItem;
    changes: Partial<SharedPartSaveDraft>;
    capabilities?: SharedPartSaveCapabilities;
    writerValue: unknown;
    response: InventoryItem;
    committed: Partial<InventoryItem>;
  };

  const dimensions = { length: 1, width: 2, height: 3, diameter: 4 };
  const mappingCases: Array<WriterMappingCase> = [
    {
      name: "description",
      field: "description",
      current: makeItem(),
      changes: { description: "  New description  " },
      writerValue: "New description",
      response: makeItem({ description: "SERVER description" }),
      committed: { description: "SERVER description" },
    },
    {
      name: "bins",
      field: "bins",
      current: makeItem(),
      changes: { bins: ["B2-07"], pendingBin: "" },
      writerValue: ["B2-07"],
      response: makeItem({ binLocations: ["SERVER-BIN"] }),
      committed: { binLocations: ["SERVER-BIN"] },
    },
    {
      name: "barcodes",
      field: "barcodes",
      current: makeItem(),
      changes: { barcodes: ["222"], pendingBarcode: "" },
      capabilities: { barcodes: true },
      writerValue: ["222"],
      response: makeItem({ barcodes: ["SERVER-CODE"] }),
      committed: { barcodes: ["SERVER-CODE"] },
    },
    {
      name: "keywords",
      field: "keywords",
      current: makeItem(),
      changes: { keywords: ["New Keyword"], pendingKeyword: "" },
      writerValue: ["new keyword"],
      response: makeItem({ aiKeywords: ["SERVER-KEYWORD"] }),
      committed: { aiKeywords: ["SERVER-KEYWORD"] },
    },
    {
      name: "OP/OQ",
      field: "opoq",
      current: makeItem(),
      changes: { op: "4", oq: "5" },
      writerValue: { orderPurchase: 4, orderQuantity: 5 },
      response: makeItem({ orderPurchase: 40, orderQuantity: 50, totalOpOq: 90 }),
      committed: { orderPurchase: 40, orderQuantity: 50, totalOpOq: 90 },
    },
    ...([
      ["length", 8],
      ["width", 9],
      ["height", 10],
      ["diameter", 11],
    ] as const).map(([dimension, value]) => {
      const submittedDimensions = { ...dimensions, [dimension]: value };
      return {
        name: `dimension ${dimension}`,
        field: "dimensions" as const,
        current: makeItem({ dimensions }),
        changes: {
          dimensions: {
            length: String(submittedDimensions.length),
            width: String(submittedDimensions.width),
            height: String(submittedDimensions.height),
            diameter: String(submittedDimensions.diameter),
          },
        },
        writerValue: submittedDimensions,
        response: makeItem({ dimensions: { ...submittedDimensions, [dimension]: value + 100 } }),
        committed: {
          dimensions: { ...submittedDimensions, [dimension]: value + 100 },
        },
      };
    }),
    ...([
      ["photo", "imageUrl", "thumbnailUrl"],
      ["photo2", "imageUrl2", "thumbnailUrl2"],
      ["photo3", "imageUrl3", "thumbnailUrl3"],
      ["photo4", "imageUrl4", "thumbnailUrl4"],
      ["photo5", "imageUrl5", "thumbnailUrl5"],
    ] as const).map(([field, imageKey, thumbnailKey], index) => {
      const photo = { kind: "upload" as const, source: `file:///photo-${index + 1}.jpg` };
      return {
        name: `photo slot ${index + 1}`,
        field,
        current: makeItem(),
        changes: { [field]: photo },
        capabilities: { [field]: true },
        writerValue: photo,
        response: makeItem({
          [imageKey]: `https://server.test/photo-${index + 1}.jpg`,
          [thumbnailKey]: `https://server.test/photo-${index + 1}-thumb.jpg`,
        }),
        committed: {
          [imageKey]: `https://server.test/photo-${index + 1}.jpg`,
          [thumbnailKey]: `https://server.test/photo-${index + 1}-thumb.jpg`,
        },
      };
    }),
  ];

  it.each(mappingCases)(
    "maps the $name writer and commits its server value",
    async ({ field, current, changes, capabilities, writerValue, response, committed }) => {
      const unchangedDraft: SharedPartSaveDraft = {
        description: current.description ?? "",
        bins: current.binLocations ?? [],
        pendingBin: "",
        barcodes: current.barcodes ?? [],
        pendingBarcode: "",
        keywords: current.aiKeywords ?? [],
        pendingKeyword: "",
        op: String(current.orderPurchase),
        oq: String(current.orderQuantity),
        dimensions: {
          length: current.dimensions?.length ?? null,
          width: current.dimensions?.width ?? null,
          height: current.dimensions?.height ?? null,
          diameter: current.dimensions?.diameter ?? null,
        },
      };
      const writer = jest.fn().mockResolvedValue(response);
      const writers = { [field]: writer } as SharedPartSaveWriters;
      const result = await coordinateSharedPartSave({
        current,
        draft: { ...unchangedDraft, ...changes },
        ...(capabilities ? { capabilities } : {}),
        writers,
        cache: makeCache(),
      });

      expect(result.operations).toEqual([field]);
      expect(writer).toHaveBeenCalledTimes(1);
      expect(writer).toHaveBeenCalledWith(writerValue);
      expect(result.succeededFields).toEqual(new Set([field]));
      expect(result.failedFields.size).toBe(0);
      expect(result.committedItem).toMatchObject(committed);
    },
  );

  it("pairs out-of-order settlements by field and commits server-returned values", async () => {
    const cache = makeCache();
    let resolveDescription!: (item: InventoryItem) => void;
    let resolveBins!: (item: InventoryItem) => void;
    const writes = {
      description: jest.fn(() => new Promise<InventoryItem>(resolve => { resolveDescription = resolve; })),
      bins: jest.fn(() => new Promise<InventoryItem>(resolve => { resolveBins = resolve; })),
    };
    const saving = coordinateSharedPartSave({
      current: makeItem(),
      draft: draft({
        barcodes: ["111"],
        pendingBarcode: "",
        keywords: ["old"],
        pendingKeyword: "",
        op: "1",
        oq: "2",
        dimensions: { length: "1", width: "", height: "", diameter: "" },
      }),
      writers: writes,
      cache,
    });

    await Promise.resolve();
    resolveBins(makeItem({ binLocations: ["SERVER-BIN"] }));
    resolveDescription(makeItem({ description: "SERVER DESCRIPTION" }));
    const result = await saving;

    expect(result.operations).toEqual(["description", "bins"]);
    expect(result.succeededFields).toEqual(new Set(["description", "bins"]));
    expect(result.committedItem.description).toBe("SERVER DESCRIPTION");
    expect(result.committedItem.binLocations).toEqual(["SERVER-BIN"]);
    expect(result.committedItem.aiKeywords).toEqual(["old"]);
    expect(result.outcomes.description?.status).toBe("fulfilled");
    expect(result.outcomes.bins?.status).toBe("fulfilled");
  });

  it("restores snapshots, keeps successful fields, and retries only failed fields", async () => {
    const cache = makeCache();
    const description = jest.fn().mockResolvedValue(makeItem({ description: "SERVER" }));
    const bins = jest.fn()
      .mockRejectedValueOnce(new Error("bin unavailable"))
      .mockResolvedValueOnce(makeItem({ binLocations: ["SERVER-BIN"] }));
    const first = await coordinateSharedPartSave({
      current: makeItem(),
      draft: draft({
        barcodes: ["111"],
        pendingBarcode: "",
        keywords: ["old"],
        pendingKeyword: "",
        op: "1",
        oq: "2",
        dimensions: { length: "1", width: "", height: "", diameter: "" },
      }),
      writers: { description, bins },
      cache,
    });

    expect(first.succeededFields).toEqual(new Set(["description"]));
    expect(first.failedFields).toEqual(new Set(["bins"]));
    expect(first.committedItem.description).toBe("SERVER");
    expect(first.committedItem.binLocations).toEqual(["A1"]);
    expect(first.retryableDrafts.bins).toEqual(["A1", "B2"]);
    expect(cache.queryClient.setQueryData).toHaveBeenCalledTimes(2);

    const second = await coordinateSharedPartSave({
      current: first.committedItem,
      draft: draft({
        description: "SERVER",
        bins: ["A1", "B2"],
        pendingBin: "",
        barcodes: ["111"],
        pendingBarcode: "",
        keywords: ["old"],
        pendingKeyword: "",
        op: "1",
        oq: "2",
        dimensions: { length: "1", width: "", height: "", diameter: "" },
      }),
      writers: { description, bins },
      cache: makeCache(),
    });

    expect(description).toHaveBeenCalledTimes(1);
    expect(bins).toHaveBeenCalledTimes(2);
    expect(second.failedFields.size).toBe(0);
    expect(second.committedItem.binLocations).toEqual(["SERVER-BIN"]);
  });

  it("does not invoke writers for an invalid order draft", async () => {
    const cache = makeCache();
    const writers = { description: jest.fn(), opoq: jest.fn() };
    const result = await coordinateSharedPartSave({
      current: makeItem(),
      draft: draft({ op: "1.2" }),
      writers,
      cache,
    });

    expect(result.anyFailed).toBe(true);
    expect(result.failedFields).toEqual(new Set(["opoq"]));
    expect(writers.description).not.toHaveBeenCalled();
    expect(writers.opoq).not.toHaveBeenCalled();
    expect(mockInvalidateAllCachesAfterSave).not.toHaveBeenCalled();
  });

  it.each([
    { op: "-1", oq: "5" },
    { op: "1", oq: "-1" },
    { op: "1.5", oq: "5" },
    { op: "5", oq: "1.5" },
    { op: "9007199254740992", oq: "5" },
    { op: "0", oq: "9007199254740992" },
  ])("rejects invalid OP/OQ before starting any changed field writer", async (order) => {
    const cache = makeCache();
    const neverStarted = () => new Promise<never>(() => undefined);
    const writers = {
      description: jest.fn(neverStarted),
      bins: jest.fn(neverStarted),
      barcodes: jest.fn(neverStarted),
      keywords: jest.fn(neverStarted),
      opoq: jest.fn(neverStarted),
      dimensions: jest.fn(neverStarted),
      photo: jest.fn(neverStarted),
      photo2: jest.fn(neverStarted),
      photo3: jest.fn(neverStarted),
      photo4: jest.fn(neverStarted),
      photo5: jest.fn(neverStarted),
    };
    const current = makeItem({ totalOpOq: 3 });
    const result = await coordinateSharedPartSave({
      current,
      draft: draft({
        ...order,
        photo: { kind: "upload", source: "file:///photo-1.jpg" },
        photo2: { kind: "upload", source: "file:///photo-2.jpg" },
        photo3: { kind: "upload", source: "file:///photo-3.jpg" },
        photo4: { kind: "upload", source: "file:///photo-4.jpg" },
        photo5: { kind: "upload", source: "file:///photo-5.jpg" },
      }),
      capabilities: { barcodes: true, photo: true, photo2: true, photo3: true, photo4: true, photo5: true },
      writers,
      cache,
    });

    expect(Object.values(writers).every((writer) => writer.mock.calls.length === 0)).toBe(true);
    expect(result.operations).toEqual([]);
    expect(result.failedFields).toEqual(new Set(["opoq"]));
    expect(result.fieldErrors.opoq).toBe("OP and OQ must be non-negative whole numbers.");
    expect(result.retryableDrafts.opoq).toEqual({
      orderPurchase: order.op,
      orderQuantity: order.oq,
    });
    expect(result.committedItem).toBe(current);
    expect(cache.queryClient.getQueriesData).not.toHaveBeenCalled();
    expect(cache.queryClient.setQueryData).not.toHaveBeenCalled();
    expect(cache.queryClient.setQueriesData).not.toHaveBeenCalled();
    expect(cache.asyncStorage.getItem).not.toHaveBeenCalled();
    expect(cache.asyncStorage.setItem).not.toHaveBeenCalled();
    expect(mockInvalidateAllCachesAfterSave).not.toHaveBeenCalled();
  });
});