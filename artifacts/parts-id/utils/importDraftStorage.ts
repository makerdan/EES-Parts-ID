import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import type { ParsedRow, SelectiveUpdateField } from "@/utils/binSkipLogic";

const DRAFT_VERSION = 1;
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
const CHUNK_SIZE = 1_500;
const MAX_CHUNKS = 10_000;
const KEY_PREFIX = "parts_id_import_draft_v1";
const WEB_KEY_DB = "parts-id-import-draft-keys";
const WEB_KEY_STORE = "keys";
const userOperations = new Map<string, Promise<unknown>>();

type NativeStagingRecord = {
  version: 1;
  generation: string;
  previousGeneration: string | null;
  previousWasLegacy: boolean;
  chunkCount: number;
};

export type ImportDraft = {
  parsedRows: Array<ParsedRow>;
  rawCsv: string;
  fileName: string | null;
  fileType: "csv" | "xlsx" | "ods" | null;
  importMode: "full" | "selective";
  selectedUpdateFields: Array<SelectiveUpdateField>;
  skipBinRows: Array<number>;
  selectedUnknownRows: Array<number>;
};

type StoredDraft = Omit<ImportDraft, "importMode"> & {
  importMode: ImportDraft["importMode"] | "opoq";
  version: typeof DRAFT_VERSION;
  userId: string;
  expiresAt: number;
};

function userKey(userId: string): string {
  if (Platform.OS !== "web") {
    // SecureStore permits only alphanumeric characters, ".", "-", and "_".
    // Fixed-width UTF-16 preserves exact account IDs without sanitization aliases.
    // The former colon namespace was rejected by the native API, so do not probe
    // it for migration. Web's existing keys/encrypted data stay unchanged.
    const encodedUser = userId.split("")
      .map(character => character.charCodeAt(0).toString(16).padStart(4, "0"))
      .join("");
    return `${KEY_PREFIX}.${encodedUser}`;
  }
  return `${KEY_PREFIX}:${userId.replace(/[^A-Za-z0-9._-]/g, "_")}`;
}

function nativeActiveKey(key: string): string {
  return `${key}.active`;
}

function nativeStagingKey(key: string): string {
  return `${key}.staging`;
}

function nativeGenerationKey(key: string, generation: string): string {
  return `${key}.generation.${generation}`;
}

function isNativeGeneration(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function parseNativeStaging(value: string | null): NativeStagingRecord | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<NativeStagingRecord>;
    if (
      parsed.version !== 1 ||
      !isNativeGeneration(parsed.generation) ||
      !(parsed.previousGeneration === null || isNativeGeneration(parsed.previousGeneration)) ||
      typeof parsed.previousWasLegacy !== "boolean" ||
      !Number.isInteger(parsed.chunkCount) ||
      (parsed.chunkCount ?? 0) <= 0 ||
      (parsed.chunkCount ?? MAX_CHUNKS) >= MAX_CHUNKS
    ) {
      return null;
    }
    return parsed as NativeStagingRecord;
  } catch {
    return null;
  }
}

function validChunkCount(value: string | null): number | null {
  const count = Number(value);
  return Number.isInteger(count) && count > 0 && count < MAX_CHUNKS ? count : null;
}

async function deleteNativeChunks(keys: Array<string>): Promise<void> {
  const results = await Promise.allSettled(keys.map(key => SecureStore.deleteItemAsync(key)));
  const failedDelete = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failedDelete) throw failedDelete.reason;
}

async function clearNativeGeneration(
  key: string,
  generation: string,
  chunkCountHint?: number,
): Promise<void> {
  const generationKey = nativeGenerationKey(key, generation);
  const countRaw = await SecureStore.getItemAsync(`${generationKey}.count`);
  const count = validChunkCount(countRaw) ?? chunkCountHint ?? null;
  if (count !== null) {
    await deleteNativeChunks(Array.from(
      { length: count },
      (_, index) => `${generationKey}.chunk.${index}`,
    ));
  }
  await SecureStore.deleteItemAsync(`${generationKey}.count`);
}

async function clearLegacyNativeDraft(key: string): Promise<void> {
  const countRaw = await SecureStore.getItemAsync(`${key}.count`);
  const count = validChunkCount(countRaw);
  if (count !== null) {
    await deleteNativeChunks(Array.from({ length: count }, (_, index) => `${key}.${index}`));
  }
  await SecureStore.deleteItemAsync(`${key}.count`);
}

async function cleanupNativeStaging(
  key: string,
  activeGeneration: string | null,
): Promise<void> {
  const stagingKey = nativeStagingKey(key);
  const record = parseNativeStaging(await SecureStore.getItemAsync(stagingKey));
  if (!record) {
    await SecureStore.deleteItemAsync(stagingKey);
    return;
  }

  if (record.generation !== activeGeneration) {
    await clearNativeGeneration(key, record.generation, record.chunkCount);
  } else {
    if (record.previousGeneration && record.previousGeneration !== activeGeneration) {
      await clearNativeGeneration(key, record.previousGeneration);
    }
    if (record.previousWasLegacy) {
      await clearLegacyNativeDraft(key);
    }
  }
  await SecureStore.deleteItemAsync(stagingKey);
}

async function readNativeGeneration(key: string, generation: string): Promise<string | null> {
  const generationKey = nativeGenerationKey(key, generation);
  const count = validChunkCount(await SecureStore.getItemAsync(`${generationKey}.count`));
  if (count === null) return null;
  const chunks = await Promise.all(Array.from({ length: count }, (_, index) =>
    SecureStore.getItemAsync(`${generationKey}.chunk.${index}`),
  ));
  return chunks.every((chunk): chunk is string => chunk !== null)
    ? chunks.join("")
    : null;
}

async function readLegacyNativeDraft(key: string): Promise<string | null> {
  const count = validChunkCount(await SecureStore.getItemAsync(`${key}.count`));
  if (count === null) return null;
  const chunks = await Promise.all(Array.from({ length: count }, (_, index) =>
    SecureStore.getItemAsync(`${key}.${index}`),
  ));
  return chunks.every((chunk): chunk is string => chunk !== null)
    ? chunks.join("")
    : null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return Uint8Array.from(bytes).buffer;
}

function runForUser<T>(userId: string, operation: () => Promise<T>): Promise<T> {
  const previous = userOperations.get(userId) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(operation);
  userOperations.set(userId, next);
  void next.finally(() => {
    if (userOperations.get(userId) === next) userOperations.delete(userId);
  }).catch(() => {});
  return next;
}

function openWebKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(WEB_KEY_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(WEB_KEY_STORE)) {
        request.result.createObjectStore(WEB_KEY_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open import draft key store"));
  });
}

async function readWebCryptoKey(key: string): Promise<CryptoKey | null> {
  const db = await openWebKeyDb();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(WEB_KEY_STORE, "readonly").objectStore(WEB_KEY_STORE).get(key);
      request.onsuccess = () => resolve(request.result instanceof CryptoKey ? request.result : null);
      request.onerror = () => reject(request.error ?? new Error("Could not read import draft key"));
    });
  } finally {
    db.close();
  }
}

async function writeWebCryptoKey(key: string, cryptoKey: CryptoKey): Promise<void> {
  const db = await openWebKeyDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(WEB_KEY_STORE, "readwrite");
      transaction.objectStore(WEB_KEY_STORE).put(cryptoKey, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not save import draft key"));
    });
  } finally {
    db.close();
  }
}

async function deleteWebCryptoKey(key: string): Promise<void> {
  const db = await openWebKeyDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(WEB_KEY_STORE, "readwrite");
      transaction.objectStore(WEB_KEY_STORE).delete(key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not delete import draft key"));
    });
  } finally {
    db.close();
  }
}

async function getWebCryptoKey(key: string): Promise<CryptoKey> {
  const stored = await readWebCryptoKey(key);
  if (stored) return stored;
  const generated = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  await writeWebCryptoKey(key, generated);
  return generated;
}

async function encryptWebDraft(key: string, serialized: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await getWebCryptoKey(key);
  const plaintext = new TextEncoder().encode(serialized);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, plaintext);
  return JSON.stringify({
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  });
}

async function decryptWebDraft(key: string, envelope: string): Promise<string> {
  const parsed = JSON.parse(envelope) as { iv?: unknown; ciphertext?: unknown };
  if (typeof parsed.iv !== "string" || typeof parsed.ciphertext !== "string") {
    throw new Error("Invalid encrypted import draft");
  }
  const cryptoKey = await getWebCryptoKey(key);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(base64ToBytes(parsed.iv)) },
    cryptoKey,
    toArrayBuffer(base64ToBytes(parsed.ciphertext)),
  );
  return new TextDecoder().decode(decrypted);
}

async function clearNativeDraft(key: string): Promise<void> {
  const activeKey = nativeActiveKey(key);
  const [activeRaw, stagingRaw] = await Promise.all([
    SecureStore.getItemAsync(activeKey),
    SecureStore.getItemAsync(nativeStagingKey(key)),
  ]);
  const activeGeneration = isNativeGeneration(activeRaw) ? activeRaw : null;
  const staging = parseNativeStaging(stagingRaw);
  const generations = new Map<string, number | undefined>();

  if (activeGeneration) generations.set(activeGeneration, undefined);
  if (staging) {
    generations.set(staging.generation, staging.chunkCount);
    if (staging.previousGeneration) generations.set(staging.previousGeneration, undefined);
  }
  for (const [generation, count] of generations) {
    await clearNativeGeneration(key, generation, count);
  }
  await clearLegacyNativeDraft(key);
  await SecureStore.deleteItemAsync(nativeStagingKey(key));
  await SecureStore.deleteItemAsync(activeKey);
}

async function clearImportDraftNow(userId: string): Promise<void> {
  const key = userKey(userId);
  if (Platform.OS === "web") {
    await Promise.all([AsyncStorage.removeItem(key), deleteWebCryptoKey(key)]);
    return;
  }
  await clearNativeDraft(key);
}

export function clearImportDraft(userId: string): Promise<void> {
  return runForUser(userId, () => clearImportDraftNow(userId));
}

async function saveImportDraftNow(userId: string, draft: ImportDraft): Promise<void> {
  const key = userKey(userId);
  const serialized = JSON.stringify({
    ...draft,
    version: DRAFT_VERSION,
    userId,
    expiresAt: Date.now() + DRAFT_TTL_MS,
  } satisfies StoredDraft);

  if (Platform.OS === "web") {
    await AsyncStorage.setItem(key, await encryptWebDraft(key, serialized));
    return;
  }

  const chunks = Array.from(
    { length: Math.ceil(serialized.length / CHUNK_SIZE) },
    (_, index) => serialized.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE),
  );
  if (chunks.length === 0 || chunks.length >= MAX_CHUNKS) {
    throw new Error("Prepared import is too large to save securely");
  }

  const activeKey = nativeActiveKey(key);
  const activeRaw = await SecureStore.getItemAsync(activeKey);
  const activeGeneration = isNativeGeneration(activeRaw) ? activeRaw : null;
  await cleanupNativeStaging(key, activeGeneration);

  const legacyCount = activeGeneration
    ? null
    : validChunkCount(await SecureStore.getItemAsync(`${key}.count`));
  const generation = Crypto.randomUUID();
  const staging: NativeStagingRecord = {
    version: 1,
    generation,
    previousGeneration: activeGeneration,
    previousWasLegacy: legacyCount !== null,
    chunkCount: chunks.length,
  };
  const generationKey = nativeGenerationKey(key, generation);

  await SecureStore.setItemAsync(nativeStagingKey(key), JSON.stringify(staging));
  await SecureStore.setItemAsync(`${generationKey}.count`, String(chunks.length));
  const writes = await Promise.allSettled(chunks.map((chunk, index) =>
    SecureStore.setItemAsync(`${generationKey}.chunk.${index}`, chunk),
  ));
  const failedWrite = writes.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failedWrite) throw failedWrite.reason;

  if (await readNativeGeneration(key, generation) !== serialized) {
    throw new Error("Prepared import replacement could not be verified");
  }
  await SecureStore.setItemAsync(activeKey, generation);
  await cleanupNativeStaging(key, generation);
}

export function saveImportDraft(userId: string, draft: ImportDraft): Promise<void> {
  return runForUser(userId, () => saveImportDraftNow(userId, draft));
}

async function loadImportDraftNow(userId: string): Promise<ImportDraft | null> {
  const key = userKey(userId);
  let serialized: string | null;
  if (Platform.OS === "web") {
    const encrypted = await AsyncStorage.getItem(key);
    if (!encrypted) return null;
    try {
      serialized = await decryptWebDraft(key, encrypted);
    } catch {
      await clearImportDraftNow(userId);
      return null;
    }
  } else {
    const activeRaw = await SecureStore.getItemAsync(nativeActiveKey(key));
    const activeGeneration = isNativeGeneration(activeRaw) ? activeRaw : null;
    await cleanupNativeStaging(key, activeGeneration);
    if (activeGeneration) {
      serialized = await readNativeGeneration(key, activeGeneration);
    } else {
      if (activeRaw !== null) await SecureStore.deleteItemAsync(nativeActiveKey(key));
      serialized = await readLegacyNativeDraft(key);
    }
  }
  if (!serialized) return null;

  try {
    const stored = JSON.parse(serialized) as Partial<StoredDraft>;
    if (
      stored.version !== DRAFT_VERSION ||
      stored.userId !== userId ||
      typeof stored.expiresAt !== "number" ||
      stored.expiresAt <= Date.now() ||
      !Array.isArray(stored.parsedRows) ||
      stored.parsedRows.length === 0 ||
      typeof stored.rawCsv !== "string" ||
      !stored.rawCsv
    ) {
      await clearImportDraftNow(userId);
      return null;
    }
    return {
      parsedRows: stored.parsedRows,
      rawCsv: stored.rawCsv,
      fileName: typeof stored.fileName === "string" ? stored.fileName : null,
      fileType: stored.fileType === "csv" || stored.fileType === "xlsx" || stored.fileType === "ods"
        ? stored.fileType
        : null,
      importMode: stored.importMode === "opoq" || stored.importMode === "selective" ? "selective" : "full",
      selectedUpdateFields: Array.isArray(stored.selectedUpdateFields)
        ? stored.selectedUpdateFields.filter((field): field is SelectiveUpdateField =>
          field === "opoq" || field === "binLocations" || field === "description" || field === "barcodes")
        : stored.importMode === "opoq" ? ["opoq"] : ["opoq"],
      skipBinRows: Array.isArray(stored.skipBinRows)
        ? stored.skipBinRows.filter(Number.isInteger)
        : [],
      selectedUnknownRows: Array.isArray(stored.selectedUnknownRows)
        ? stored.selectedUnknownRows.filter(Number.isInteger)
        : [],
    };
  } catch {
    await clearImportDraftNow(userId);
    return null;
  }
}

export function loadImportDraft(userId: string): Promise<ImportDraft | null> {
  return runForUser(userId, () => loadImportDraftNow(userId));
}