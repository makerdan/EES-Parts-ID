import assert from "node:assert/strict";
import test from "node:test";

import {
  LOW_CARDINALITY_ROW_THRESHOLD,
  type QueryableClient,
  verifyFtsIndexes,
  type VerifyFtsLogger,
} from "./verify-fts-index.ts";

const VALID_FTS_INDEXDEF =
  "CREATE INDEX inventory_fts_idx ON public.inventory USING gin " +
  "(to_tsvector('english'::regconfig, COALESCE(vendor, ''::text) || ' ' || " +
  "COALESCE(catalog, ''::text) || ' ' || COALESCE(description, ''::text) || ' ' || " +
  "COALESCE(expanded_description, ''::text) || ' ' || " +
  "immutable_array_to_string(ai_keywords, ' '::text)))";

const VALID_TRGM_INDEXDEF =
  "CREATE INDEX inventory_fulltext_trgm_idx ON public.inventory USING gin " +
  "(lower(COALESCE(description, ''::text)) gin_trgm_ops)";

const SEQ_SCAN_PLAN = [
  { "QUERY PLAN": "Limit  (cost=0.00..12.66 rows=1 width=4)" },
  { "QUERY PLAN": "  ->  Seq Scan on inventory i  (cost=0.00..12.66 rows=1 width=4)" },
];

const BITMAP_INDEX_PLAN = [
  { "QUERY PLAN": "Limit  (cost=4.01..8.03 rows=1 width=4)" },
  { "QUERY PLAN": "  ->  Bitmap Heap Scan on inventory i  (cost=4.01..8.03 rows=1 width=4)" },
  { "QUERY PLAN": "        ->  Bitmap Index Scan on inventory_fts_idx  (cost=0.00..4.01 rows=1 width=0)" },
];

function createSilentLogger(): VerifyFtsLogger & {
  logs: Array<string>;
  warns: Array<string>;
  errors: Array<string>;
} {
  const logs: Array<string> = [];
  const warns: Array<string> = [];
  const errors: Array<string> = [];
  return {
    logs,
    warns,
    errors,
    log: (...args: Array<unknown>) => logs.push(args.map(String).join(" ")),
    warn: (...args: Array<unknown>) => warns.push(args.map(String).join(" ")),
    error: (...args: Array<unknown>) => errors.push(args.map(String).join(" ")),
  };
}

interface MockDbOptions {
  estimatedRows: number;
  exactRows: number;
  initialPlan: Array<{ "QUERY PLAN": string }>;
  probePlan?: Array<{ "QUERY PLAN": string }>;
  probeError?: Error;
}

function createMockClient(options: MockDbOptions): {
  client: QueryableClient;
  queries: Array<string>;
} {
  const queries: Array<string> = [];
  let inReadOnlyProbe = false;
  let seqScanDisabled = false;

  const client: QueryableClient = {
    async query<T = Record<string, unknown>>(text: string) {
      const normalized = text.trim();
      queries.push(normalized);

      if (normalized.includes("indexname  = 'inventory_fts_idx'")) {
        return {
          rowCount: 1,
          rows: [{ indexname: "inventory_fts_idx", indexdef: VALID_FTS_INDEXDEF }] as Array<T>,
        };
      }
      if (normalized.includes("indexname  = 'inventory_fulltext_trgm_idx'")) {
        return {
          rowCount: 1,
          rows: [{ indexdef: VALID_TRGM_INDEXDEF }] as Array<T>,
        };
      }
      if (normalized.includes("reltuples::bigint")) {
        return {
          rowCount: 1,
          rows: [{ n: String(options.estimatedRows) }] as Array<T>,
        };
      }
      if (normalized.includes("SELECT COUNT(*)::int AS n FROM inventory")) {
        return {
          rowCount: 1,
          rows: [{ n: String(options.exactRows) }] as Array<T>,
        };
      }
      if (normalized === "BEGIN READ ONLY") {
        inReadOnlyProbe = true;
        return { rowCount: null, rows: [] as Array<T> };
      }
      if (normalized === "SET LOCAL enable_seqscan = off") {
        assert.equal(
          inReadOnlyProbe,
          true,
          "SET LOCAL enable_seqscan = off must run inside BEGIN READ ONLY",
        );
        seqScanDisabled = true;
        return { rowCount: null, rows: [] as Array<T> };
      }
      if (normalized === "ROLLBACK") {
        inReadOnlyProbe = false;
        seqScanDisabled = false;
        return { rowCount: null, rows: [] as Array<T> };
      }
      if (normalized.startsWith("EXPLAIN (ANALYZE, FORMAT TEXT, BUFFERS OFF)")) {
        if (inReadOnlyProbe && seqScanDisabled) {
          if (options.probeError) {
            throw options.probeError;
          }
          return {
            rowCount: (options.probePlan ?? BITMAP_INDEX_PLAN).length,
            rows: (options.probePlan ?? BITMAP_INDEX_PLAN) as Array<T>,
          };
        }
        return {
          rowCount: options.initialPlan.length,
          rows: options.initialPlan as Array<T>,
        };
      }
      throw new Error(`Unexpected query in mock client: ${normalized}`);
    },
  };

  return { client, queries };
}

test("low-cardinality 1-row table passes when read-only enable_seqscan=off probe selects inventory_fts_idx", async () => {
  const { client, queries } = createMockClient({
    estimatedRows: 1,
    exactRows: 1,
    initialPlan: SEQ_SCAN_PLAN,
    probePlan: BITMAP_INDEX_PLAN,
  });
  const logger = createSilentLogger();

  const result = await verifyFtsIndexes(client, logger);

  assert.deepEqual(result, { ok: true, plannerMode: "low_cardinality_probe" });
  const beginIdx = queries.indexOf("BEGIN READ ONLY");
  const setLocalIdx = queries.indexOf("SET LOCAL enable_seqscan = off");
  const rollbackIdx = queries.indexOf("ROLLBACK");
  assert.ok(beginIdx >= 0, "expected BEGIN READ ONLY");
  assert.equal(setLocalIdx, beginIdx + 1, "expected SET LOCAL right after BEGIN READ ONLY");
  assert.ok(
    queries[setLocalIdx + 1]?.startsWith("EXPLAIN (ANALYZE, FORMAT TEXT, BUFFERS OFF)"),
    "expected EXPLAIN probe right after SET LOCAL",
  );
  assert.equal(rollbackIdx, setLocalIdx + 2, "expected ROLLBACK right after probe EXPLAIN");
  assert.ok(
    queries.some((q) => q.includes("inventory_fulltext_trgm_idx")),
    "expected Phase 3 trigram index check to run after low-cardinality probe passes",
  );
});

test("low-cardinality 1-row table fails if inventory_fts_idx is still unused with enable_seqscan=off", async () => {
  const { client, queries } = createMockClient({
    estimatedRows: 1,
    exactRows: 1,
    initialPlan: SEQ_SCAN_PLAN,
    probePlan: SEQ_SCAN_PLAN,
  });
  const logger = createSilentLogger();

  const result = await verifyFtsIndexes(client, logger);

  assert.deepEqual(result, { ok: false, plannerMode: "failed" });
  assert.ok(queries.includes("BEGIN READ ONLY"));
  assert.ok(queries.includes("SET LOCAL enable_seqscan = off"));
  assert.ok(queries.includes("ROLLBACK"));
  assert.match(logger.errors.join("\n"), /NOT eligible even with enable_seqscan = off/);
});

test("high-cardinality table fails without probing when planner chooses a sequential scan", async () => {
  const { client, queries } = createMockClient({
    estimatedRows: LOW_CARDINALITY_ROW_THRESHOLD + 50,
    exactRows: LOW_CARDINALITY_ROW_THRESHOLD + 50,
    initialPlan: SEQ_SCAN_PLAN,
    probePlan: BITMAP_INDEX_PLAN,
  });
  const logger = createSilentLogger();

  const result = await verifyFtsIndexes(client, logger);

  assert.deepEqual(result, { ok: false, plannerMode: "failed" });
  assert.equal(queries.includes("BEGIN READ ONLY"), false);
  assert.equal(queries.includes("SET LOCAL enable_seqscan = off"), false);
  assert.match(logger.errors.join("\n"), /inventory_fts_idx was NOT used by the query planner/);
});

test("populated table passes directly without probing when initial EXPLAIN uses inventory_fts_idx", async () => {
  const { client, queries } = createMockClient({
    estimatedRows: 500,
    exactRows: 500,
    initialPlan: BITMAP_INDEX_PLAN,
  });
  const logger = createSilentLogger();

  const result = await verifyFtsIndexes(client, logger);

  assert.deepEqual(result, { ok: true, plannerMode: "index" });
  assert.equal(queries.includes("BEGIN READ ONLY"), false);
  assert.ok(queries.some((q) => q.includes("inventory_fulltext_trgm_idx")));
});

test("empty table skips planner check cleanly", async () => {
  const { client, queries } = createMockClient({
    estimatedRows: 0,
    exactRows: 0,
    initialPlan: SEQ_SCAN_PLAN,
  });
  const logger = createSilentLogger();

  const result = await verifyFtsIndexes(client, logger);

  assert.deepEqual(result, { ok: true, plannerMode: "skipped_empty" });
  assert.equal(queries.includes("BEGIN READ ONLY"), false);
});

test("rolls back read-only transaction if probe EXPLAIN throws", async () => {
  const { client, queries } = createMockClient({
    estimatedRows: 1,
    exactRows: 1,
    initialPlan: SEQ_SCAN_PLAN,
    probeError: new Error("simulated planner error"),
  });
  const logger = createSilentLogger();

  await assert.rejects(
    () => verifyFtsIndexes(client, logger),
    /simulated planner error/,
  );
  assert.ok(queries.includes("BEGIN READ ONLY"));
  assert.ok(queries.includes("ROLLBACK"));
});
