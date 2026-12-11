import { webcrypto } from "node:crypto";

const secureValues = new Map<string, string>();
const mockAsyncValues = new Map<string, string>();
const mockWebKeys = new Map<string, CryptoKey>();
const nativeUserKey = `parts_id_import_draft_v1.${"admin-user"
  .split("")
  .map(character => character.charCodeAt(0).toString(16).padStart(4, "0"))
  .join("")}`;

// Same contract as expo-secure-store's ensureValidKey, also used by fault injectors.
function validateSecureKey(key: string): void {
  if (typeof key !== "string" || !/^[\w.-]+$/.test(key)) {
    throw new Error("Invalid key provided to SecureStore");
  }
}

function writeSecureValue(key: string, value: string): void {
  validateSecureKey(key);
  secureValues.set(key, value);
}

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) =>
      (globalThis as typeof globalThis & { __importDraftAsyncValues: Map<string, string> })
        .__importDraftAsyncValues.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      (globalThis as typeof globalThis & { __importDraftAsyncValues: Map<string, string> })
        .__importDraftAsyncValues.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      (globalThis as typeof globalThis & { __importDraftAsyncValues: Map<string, string> })
        .__importDraftAsyncValues.delete(key);
    }),
  },
}));

type StorageModule = typeof import("@/utils/importDraftStorage");

function installIndexedDb(): void {
  let opened = false;
  const db = {
    objectStoreNames: { contains: () => opened },
    createObjectStore: () => { opened = true; },
    close: jest.fn(),
    transaction: (_store: string, mode: string) => {
      const transaction: {
        error: null;
        oncomplete: null | (() => void);
        onerror: null | (() => void);
        objectStore: () => {
          get: (key: string) => {
            result: CryptoKey | undefined;
            error: null;
            onsuccess: null | (() => void);
            onerror: null | (() => void);
          };
          put: (value: CryptoKey, key: string) => void;
          delete: (key: string) => void;
        };
      } = {
        error: null,
        oncomplete: null,
        onerror: null,
        objectStore: () => ({
          get: (key: string) => {
            const request = {
              result: mockWebKeys.get(key),
              error: null,
              onsuccess: null as null | (() => void),
              onerror: null as null | (() => void),
            };
            queueMicrotask(() => request.onsuccess?.());
            return request;
          },
          put: (value: CryptoKey, key: string) => {
            mockWebKeys.set(key, value);
            queueMicrotask(() => transaction.oncomplete?.());
          },
          delete: (key: string) => {
            mockWebKeys.delete(key);
            queueMicrotask(() => transaction.oncomplete?.());
          },
        }),
      };
      expect(["readonly", "readwrite"]).toContain(mode);
      return transaction;
    },
  };
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: {
      open: () => {
        const request = {
          result: db,
          error: null,
          onupgradeneeded: null as null | (() => void),
          onsuccess: null as null | (() => void),
          onerror: null as null | (() => void),
        };
        queueMicrotask(() => {
          if (!opened) request.onupgradeneeded?.();
          request.onsuccess?.();
        });
        return request;
      },
    },
  });
}

function loadStorage(os: "ios" | "android" | "web"): StorageModule {
  jest.resetModules();
  const reactNative = require("react-native") as { Platform: { OS: string } };
  reactNative.Platform.OS = os;
  const SecureStore = require("expo-secure-store") as typeof import("expo-secure-store");
  (SecureStore.getItemAsync as jest.Mock).mockImplementation(async (key: string) => {
    validateSecureKey(key);
    return secureValues.get(key) ?? null;
  });
  (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (key: string, value: string) =>
    writeSecureValue(key, value));
  (SecureStore.deleteItemAsync as jest.Mock).mockImplementation(async (key: string) => {
    validateSecureKey(key);
    secureValues.delete(key);
  });
  return require("@/utils/importDraftStorage") as StorageModule;
}

const draft = {
  parsedRows: [{
    vendor: "ACME",
    catalog: "XLSX-001",
    description: "20A breaker",
    binLocations: ["NEW-B2"],
    barcodes: [],
  }],
  rawCsv: "Vendor,Catalog,Description,BinLocation\nACME,XLSX-001,20A breaker,NEW-B2",
  fileName: "inventory.xlsx",
  fileType: "xlsx" as const,
  importMode: "full" as const,
  selectedUpdateFields: ["opoq"] as Array<"opoq" | "binLocations" | "description" | "barcodes">,
  skipBinRows: [0],
  selectedUnknownRows: [],
};

beforeEach(async () => {
  secureValues.clear();
  mockAsyncValues.clear();
  mockWebKeys.clear();
  Object.assign(globalThis, { __importDraftAsyncValues: mockAsyncValues });
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto });
  const sampleKey = await webcrypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  Object.defineProperty(globalThis, "CryptoKey", {
    configurable: true,
    value: sampleKey.constructor,
  });
  installIndexedDb();
  jest.spyOn(Date, "now").mockReturnValue(1_000);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe("import draft storage", () => {
  it.each(["", "parts_id_import_draft_v1:admin-user:active", "a/b", "a%b", "a b"])(
    "rejects unsupported SecureStore keys for every operation: %j",
    async key => {
      loadStorage("ios");
      const SecureStore = require("expo-secure-store") as typeof import("expo-secure-store");
      await expect(SecureStore.getItemAsync(key)).rejects.toThrow("Invalid key");
      await expect(SecureStore.setItemAsync(key, "value")).rejects.toThrow("Invalid key");
      await expect(SecureStore.deleteItemAsync(key)).rejects.toThrow("Invalid key");
      expect(secureValues.size).toBe(0);
    },
  );

  it("restores only for the owning user and clears every encrypted chunk", async () => {
    const { clearImportDraft, loadImportDraft, saveImportDraft } = loadStorage("ios");
    await saveImportDraft("admin-user", draft);

    await expect(loadImportDraft("other-user")).resolves.toBeNull();
    await expect(loadImportDraft("admin-user")).resolves.toEqual(draft);

    await clearImportDraft("admin-user");
    await expect(loadImportDraft("admin-user")).resolves.toBeNull();
    expect(secureValues.size).toBe(0);
  });

  it("expires and deletes a stale draft", async () => {
    const { loadImportDraft, saveImportDraft } = loadStorage("ios");
    await saveImportDraft("admin-user", draft);
    (Date.now as jest.Mock).mockReturnValue(24 * 60 * 60 * 1000 + 1_001);

    await expect(loadImportDraft("admin-user")).resolves.toBeNull();
    expect(secureValues.size).toBe(0);
  });

  it("orders logout deletion after a pending save", async () => {
    const { clearImportDraft, loadImportDraft, saveImportDraft } = loadStorage("ios");
    const SecureStore = require("expo-secure-store") as typeof import("expo-secure-store");
    let releaseFirstChunk!: () => void;
    const firstChunkBlocked = new Promise<void>(resolve => { releaseFirstChunk = resolve; });
    let blocked = false;
    (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (key: string, value: string) => {
      validateSecureKey(key);
      if (!blocked && key.endsWith(".chunk.0")) {
        blocked = true;
        await firstChunkBlocked;
      }
      writeSecureValue(key, value);
    });

    const pendingSave = saveImportDraft("admin-user", draft);
    const pendingClear = clearImportDraft("admin-user");
    await Promise.resolve();
    releaseFirstChunk();
    await Promise.all([pendingSave, pendingClear]);

    await expect(loadImportDraft("admin-user")).resolves.toBeNull();
    expect(secureValues.size).toBe(0);
  });

  it.each(["ios", "android"] as const)("keeps the previous %s draft when a replacement chunk write fails", async os => {
    const storage = loadStorage(os);
    await storage.saveImportDraft("admin-user", draft);

    const SecureStore = require("expo-secure-store") as typeof import("expo-secure-store");
    const replacement = {
      ...draft,
      rawCsv: `${draft.rawCsv}\n${"replacement-row,".repeat(300)}`,
    };
    (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (key: string, value: string) => {
      validateSecureKey(key);
      if (key.includes(".generation.") && key.endsWith(".chunk.1")) {
        throw new Error("injected chunk write failure");
      }
      writeSecureValue(key, value);
    });

    await expect(storage.saveImportDraft("admin-user", replacement))
      .rejects.toThrow("injected chunk write failure");
    await expect(loadStorage(os).loadImportDraft("admin-user")).resolves.toEqual(draft);

    const activeGeneration = secureValues.get(`${nativeUserKey}.active`);
    expect(activeGeneration).toBeDefined();
    expect([...secureValues.keys()].filter(key => key.includes(".generation.")))
      .toEqual(expect.arrayContaining([
        expect.stringContaining(`.generation.${activeGeneration}.`),
      ]));
    expect([...secureValues.keys()].filter(key => key.includes(".generation."))
      .every(key => key.includes(`.generation.${activeGeneration}.`))).toBe(true);
    expect(secureValues.has(`${nativeUserKey}.staging`)).toBe(false);
  });

  it.each(["ios", "android"] as const)("keeps the previous %s draft when publishing the replacement marker fails", async os => {
    const storage = loadStorage(os);
    await storage.saveImportDraft("admin-user", draft);

    const SecureStore = require("expo-secure-store") as typeof import("expo-secure-store");
    const replacement = { ...draft, rawCsv: `${draft.rawCsv}\nreplacement` };
    (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (key: string, value: string) => {
      validateSecureKey(key);
      if (key.endsWith(".active")) throw new Error("injected commit marker failure");
      writeSecureValue(key, value);
    });

    await expect(storage.saveImportDraft("admin-user", replacement))
      .rejects.toThrow("injected commit marker failure");
    await expect(loadStorage(os).loadImportDraft("admin-user")).resolves.toEqual(draft);

    const activeGeneration = secureValues.get(`${nativeUserKey}.active`);
    expect([...secureValues.keys()].filter(key => key.includes(".generation."))
      .every(key => key.includes(`.generation.${activeGeneration}.`))).toBe(true);
    expect(secureValues.has(`${nativeUserKey}.staging`)).toBe(false);
  });

  it.each(["ios", "android"] as const)("restores a successfully committed %s replacement after a module reload", async os => {
    const firstLoad = loadStorage(os);
    await firstLoad.saveImportDraft("admin-user", draft);
    const replacement = { ...draft, rawCsv: `${draft.rawCsv}\nreplacement` };
    await firstLoad.saveImportDraft("admin-user", replacement);

    await expect(loadStorage(os).loadImportDraft("admin-user")).resolves.toEqual(replacement);
    const activeGeneration = secureValues.get(`${nativeUserKey}.active`);
    expect([...secureValues.keys()].filter(key => key.includes(".generation."))
      .every(key => key.includes(`.generation.${activeGeneration}.`))).toBe(true);
    expect(secureValues.has(`${nativeUserKey}.staging`)).toBe(false);
  });

  it("restores unversioned count/chunk data in the compatible native namespace", async () => {
    const legacyStored = JSON.stringify({
      ...draft,
      version: 1,
      userId: "admin-user",
      expiresAt: Date.now() + 60_000,
    });
    const chunks = Array.from(
      { length: Math.ceil(legacyStored.length / 1_500) },
      (_, index) => legacyStored.slice(index * 1_500, (index + 1) * 1_500),
    );
    writeSecureValue(`${nativeUserKey}.count`, String(chunks.length));
    chunks.forEach((chunk, index) => writeSecureValue(`${nativeUserKey}.${index}`, chunk));

    await expect(loadStorage("ios").loadImportDraft("admin-user")).resolves.toEqual(draft);
  });

  it("isolates punctuation and Unicode account IDs without invalid keys or aliases", async () => {
    const ids = ["user:a", "user_a", "user/a", "user.a", "user-雪-😀"];
    const storage = loadStorage("ios");
    for (const [index, id] of ids.entries()) {
      await storage.saveImportDraft(id, { ...draft, fileName: `account-${index}.xlsx` });
    }
    expect([...secureValues.keys()].filter(key => key.endsWith(".active"))).toHaveLength(ids.length);
    const reloaded = loadStorage("ios");
    for (const [index, id] of ids.entries()) {
      await expect(reloaded.loadImportDraft(id))
        .resolves.toEqual({ ...draft, fileName: `account-${index}.xlsx` });
    }
    await reloaded.clearImportDraft(ids[0]!);
    await expect(reloaded.loadImportDraft(ids[0]!)).resolves.toBeNull();
    await expect(reloaded.loadImportDraft(ids[1]!))
      .resolves.toEqual({ ...draft, fileName: "account-1.xlsx" });
    for (const id of ids.slice(1)) await reloaded.clearImportDraft(id);
    expect(secureValues.size).toBe(0);
  });

  it("ignores and cleans interrupted staging after a clean restart", async () => {
    const storage = loadStorage("ios");
    await storage.saveImportDraft("admin-user", draft);
    const previousGeneration = secureValues.get(`${nativeUserKey}.active`);
    const generation = "00000000-0000-4000-8000-000000000001";
    writeSecureValue(`${nativeUserKey}.staging`, JSON.stringify({
      version: 1, generation, previousGeneration, previousWasLegacy: false, chunkCount: 2,
    }));
    writeSecureValue(`${nativeUserKey}.generation.${generation}.count`, "2");
    writeSecureValue(`${nativeUserKey}.generation.${generation}.chunk.0`, "incomplete");

    await expect(loadStorage("ios").loadImportDraft("admin-user")).resolves.toEqual(draft);
    expect([...secureValues.keys()].some(key => key.includes(generation))).toBe(false);
    expect(secureValues.has(`${nativeUserKey}.staging`)).toBe(false);
  });

  it("clears committed and abandoned data when logout follows a failed replacement", async () => {
    const storage = loadStorage("ios");
    await storage.saveImportDraft("admin-user", draft);
    const SecureStore = require("expo-secure-store") as typeof import("expo-secure-store");
    (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (key: string, value: string) => {
      validateSecureKey(key);
      if (key.endsWith(".active")) throw new Error("injected commit failure");
      writeSecureValue(key, value);
    });
    await expect(storage.saveImportDraft("admin-user", { ...draft, fileName: "new.xlsx" }))
      .rejects.toThrow("injected commit failure");
    await storage.clearImportDraft("admin-user");
    expect(secureValues.size).toBe(0);
    await expect(loadStorage("ios").loadImportDraft("admin-user")).resolves.toBeNull();
  });

  it("restores committed content if old-generation cleanup fails after publication", async () => {
    const storage = loadStorage("ios");
    await storage.saveImportDraft("admin-user", draft);
    const oldGeneration = secureValues.get(`${nativeUserKey}.active`);
    expect(oldGeneration).toBeDefined();
    const SecureStore = require("expo-secure-store") as typeof import("expo-secure-store");
    (SecureStore.deleteItemAsync as jest.Mock).mockImplementation(async (key: string) => {
      validateSecureKey(key);
      if (key.includes(`.generation.${oldGeneration}.`)) {
        throw new Error("injected old-generation cleanup failure");
      }
      secureValues.delete(key);
    });
    const replacement = { ...draft, fileName: "committed.xlsx" };
    await expect(storage.saveImportDraft("admin-user", replacement))
      .rejects.toThrow("injected old-generation cleanup failure");

    await expect(loadStorage("ios").loadImportDraft("admin-user")).resolves.toEqual(replacement);
    expect([...secureValues.keys()].some(key => key.includes(`.generation.${oldGeneration}.`))).toBe(false);
    expect(secureValues.has(`${nativeUserKey}.staging`)).toBe(false);
  });
});

describe("import draft storage on web", () => {
  it("encrypts a draft and restores it after a module reload only for its owner", async () => {
    const firstLoad = loadStorage("web");
    await firstLoad.saveImportDraft("admin-user", draft);

    const encrypted = [...mockAsyncValues.values()][0];
    expect(encrypted).toBeDefined();
    expect([...mockAsyncValues.keys()]).toEqual(["parts_id_import_draft_v1:admin-user"]);
    expect(secureValues.size).toBe(0);
    expect(encrypted).not.toContain(draft.rawCsv);
    expect(encrypted).not.toContain("XLSX-001");

    const afterReload = loadStorage("web");
    await expect(afterReload.loadImportDraft("other-user")).resolves.toBeNull();
    await expect(afterReload.loadImportDraft("admin-user")).resolves.toEqual(draft);
  });

  it("expires and deletes a stale encrypted draft and its key", async () => {
    const storage = loadStorage("web");
    await storage.saveImportDraft("admin-user", draft);
    (Date.now as jest.Mock).mockReturnValue(24 * 60 * 60 * 1000 + 1_001);

    await expect(loadStorage("web").loadImportDraft("admin-user")).resolves.toBeNull();
    expect(mockAsyncValues.size).toBe(0);
    expect(mockWebKeys.size).toBe(0);
  });

  it("deletes encrypted draft bytes and the persisted key", async () => {
    const storage = loadStorage("web");
    await storage.saveImportDraft("admin-user", draft);

    await loadStorage("web").clearImportDraft("admin-user");

    await expect(loadStorage("web").loadImportDraft("admin-user")).resolves.toBeNull();
    expect(mockAsyncValues.size).toBe(0);
    expect(mockWebKeys.size).toBe(0);
  });

  it("rejects corrupt ciphertext and clears it safely", async () => {
    const storage = loadStorage("web");
    await storage.saveImportDraft("admin-user", draft);
    const entry = [...mockAsyncValues.entries()][0];
    expect(entry).toBeDefined();
    const [key, envelope] = entry!;
    const parsed = JSON.parse(envelope) as { iv: string; ciphertext: string };
    parsed.ciphertext = `${parsed.ciphertext[0] === "A" ? "B" : "A"}${parsed.ciphertext.slice(1)}`;
    mockAsyncValues.set(key, JSON.stringify(parsed));

    await expect(loadStorage("web").loadImportDraft("admin-user")).resolves.toBeNull();
    expect(mockAsyncValues.size).toBe(0);
    expect(mockWebKeys.size).toBe(0);
  });
});