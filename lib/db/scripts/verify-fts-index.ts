/**
 * Post-migration check: verify that inventory_fts_idx exists in the live
 * database, covers the expected columns, AND is actually chosen by the query
 * planner for a representative FTS query.
 *
 * Two phases:
 *   1. Schema check  — pg_indexes confirms the index exists with all expected
 *                      column fragments in its definition.
 *   2. Planner check — EXPLAIN ANALYZE on the same WHERE clause used by the
 *                      /search route confirms PostgreSQL uses inventory_fts_idx
 *                      rather than falling back to a sequential scan.
 *
 * Run with:
 *   pnpm --filter @workspace/db run verify-fts
 *
 * Exits 0 on success, 1 on failure.
 */

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import pg from "pg";

export interface QueryableClient {
  query<T = Record<string, unknown>>(
    text: string,
  ): Promise<{ rowCount: number | null; rows: Array<T> }>;
}

export interface VerifyFtsLogger {
  log: (...args: Array<unknown>) => void;
  warn: (...args: Array<unknown>) => void;
  error: (...args: Array<unknown>) => void;
}

export type VerifyFtsPlannerMode =
  | "index"
  | "low_cardinality_probe"
  | "skipped_empty"
  | "failed";

export interface VerifyFtsResult {
  ok: boolean;
  plannerMode: VerifyFtsPlannerMode;
}

/**
 * Below this exact row count, PostgreSQL rationally chooses a sequential scan
 * over a GIN bitmap index scan even when the index is valid and analyzed.
 * For these small tables we verify index eligibility in a read-only
 * transaction with `SET LOCAL enable_seqscan = off`.
 */
export const LOW_CARDINALITY_ROW_THRESHOLD = 100;

const REQUIRED_FRAGMENTS = [
  "inventory_fts_idx",
  "to_tsvector",
  "vendor",
  "catalog",
  "description",
  "expanded_description",
  "immutable_array_to_string",
  "ai_keywords",
];

/**
 * The canonical FTS vector expression — must stay in sync with
 * inventoryFtsVector() in lib/db/src/schema/inventory.ts.
 */
const FTS_VECTOR_EXPR =
  `to_tsvector('english', ` +
  `coalesce(i.vendor,'') || ' ' || ` +
  `coalesce(i.catalog,'') || ' ' || ` +
  `coalesce(i.description,'') || ' ' || ` +
  `coalesce(i.expanded_description,'') || ' ' || ` +
  `immutable_array_to_string(i.ai_keywords,' '))`;

// Match any scan node that references the index by name.
// PostgreSQL emits one of:
//   "Index Scan using inventory_fts_idx on …"
//   "Bitmap Index Scan on inventory_fts_idx"
const INDEX_SCAN_RE =
  /(?:Index Scan using|Bitmap Index Scan on)\s+inventory_fts_idx\b/;

export async function verifyFtsIndexes(
  client: QueryableClient,
  logger: VerifyFtsLogger = console,
): Promise<VerifyFtsResult> {
  // -------------------------------------------------------------------------
  // Phase 1: Schema check — does inventory_fts_idx exist with the right def?
  // -------------------------------------------------------------------------
  logger.log("[verify-fts] Phase 1: checking index definition...");

  const indexResult = await client.query<{
    indexname: string;
    indexdef: string;
  }>(
    `SELECT indexname, indexdef
     FROM pg_indexes
     WHERE schemaname = 'public'
       AND tablename  = 'inventory'
       AND indexname  = 'inventory_fts_idx'`,
  );

  if (indexResult.rowCount === 0) {
    logger.error(
      "FAIL: inventory_fts_idx does not exist in the database.\n" +
        "Run: drizzle-kit push  (or manually apply the CREATE INDEX from 0019_expanded_description.sql)",
    );
    return { ok: false, plannerMode: "failed" };
  }

  const { indexdef } = indexResult.rows[0];
  const missing = REQUIRED_FRAGMENTS.filter((f) => !indexdef.includes(f));

  if (missing.length > 0) {
    logger.error(
      `FAIL: inventory_fts_idx is missing expected fragments: ${missing.join(", ")}\n` +
        `Actual definition:\n${indexdef}`,
    );
    return { ok: false, plannerMode: "failed" };
  }

  logger.log(
    "OK: inventory_fts_idx exists and covers all expected columns.",
  );
  logger.log(`    ${indexdef}`);

  // -------------------------------------------------------------------------
  // Phase 2: Planner check — does EXPLAIN ANALYZE show inventory_fts_idx?
  // -------------------------------------------------------------------------
  logger.log("[verify-fts] Phase 2: checking query planner...");

  // How many rows are in the table?  PostgreSQL will always choose a seqscan
  // on an empty table regardless of statistics, so we skip the planner check
  // (with a warning) rather than producing a false failure.
  const countResult = await client.query<{ n: string }>(
    `SELECT reltuples::bigint AS n FROM pg_class WHERE relname = 'inventory'`,
  );
  const estimatedRows = parseInt(countResult.rows[0]?.n ?? "0", 10);

  if (estimatedRows < 1) {
    // Fall back to an exact count for freshly-loaded tables where reltuples
    // has not yet been updated by ANALYZE.
    const exactResult = await client.query<{ n: string }>(
      `SELECT COUNT(*)::int AS n FROM inventory`,
    );
    const exactRows = parseInt(exactResult.rows[0]?.n ?? "0", 10);

    if (exactRows === 0) {
      logger.warn(
        "WARN: inventory table is empty — planner check skipped.\n" +
          "      PostgreSQL never uses a GIN index on an empty table; re-run\n" +
          "      after loading production data to confirm index use.",
      );
      logger.log("[verify-fts] Done (schema OK, planner check skipped).");
      return { ok: true, plannerMode: "skipped_empty" };
    }
  }

  // Run EXPLAIN ANALYZE with the same WHERE clause used by the /search route
  // (see artifacts/api-server/src/routes/inventory.ts, inventoryFtsVector('i')).
  // We use a literal search term that is very unlikely to match any row so the
  // query returns quickly; the planner decision is visible regardless of matches.
  const explainQuery = `
    EXPLAIN (ANALYZE, FORMAT TEXT, BUFFERS OFF)
    SELECT i.id
    FROM   inventory i
    WHERE  ${FTS_VECTOR_EXPR}
           @@ websearch_to_tsquery('english', 'xverifyftszz')
    LIMIT  1
  `;

  const explainResult = await client.query<{ "QUERY PLAN": string }>(
    explainQuery,
  );

  const planLines = explainResult.rows.map((r) => r["QUERY PLAN"]);
  const planText = planLines.join("\n");

  logger.log("[verify-fts] Query plan:");
  planLines.forEach((line) => logger.log("  " + line));

  let plannerMode: VerifyFtsPlannerMode = "index";

  if (!INDEX_SCAN_RE.test(planText)) {
    // Before failing, verify the table's exact row count.  reltuples can be
    // stale-positive (reports rows when the table is truly empty), and on very
    // small tables PostgreSQL rationally prefers a sequential scan even when
    // the GIN index is valid and eligible.
    const exactResult2 = await client.query<{ n: string }>(
      `SELECT COUNT(*)::int AS n FROM inventory`,
    );
    const exactRows2 = parseInt(exactResult2.rows[0]?.n ?? "0", 10);

    if (exactRows2 === 0) {
      logger.warn(
        "WARN: inventory table is empty — planner used a seq scan, but\n" +
          "      that is expected for an empty relation. Treating as OK.\n" +
          "      Re-run after loading data to confirm index use.",
      );
      logger.log("[verify-fts] Done (schema OK, planner check inconclusive).");
      return { ok: true, plannerMode: "skipped_empty" };
    }

    if (exactRows2 <= LOW_CARDINALITY_ROW_THRESHOLD) {
      logger.log(
        `[verify-fts] inventory has only ${exactRows2} row(s); probing index eligibility with enable_seqscan = off in a read-only transaction...`,
      );

      let probePlanLines: Array<string> = [];
      await client.query("BEGIN READ ONLY");
      try {
        await client.query("SET LOCAL enable_seqscan = off");
        const probeResult = await client.query<{ "QUERY PLAN": string }>(
          explainQuery,
        );
        probePlanLines = probeResult.rows.map((r) => r["QUERY PLAN"]);
      } finally {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Do not mask an earlier probe error.
        }
      }

      const probePlanText = probePlanLines.join("\n");
      logger.log("[verify-fts] Eligibility probe query plan:");
      probePlanLines.forEach((line) => logger.log("  " + line));

      if (!INDEX_SCAN_RE.test(probePlanText)) {
        logger.error(
          "\nFAIL: inventory_fts_idx was NOT eligible even with enable_seqscan = off.\n" +
            `      The table has ${exactRows2} row(s), and the planner still performed a sequential scan.\n` +
            "      Likely causes:\n" +
            "        • Index expression does not match the query WHERE clause.\n" +
            "        • Index is invalid or unusable.\n" +
            "        • Index was dropped or rebuilt under a different name.",
        );
        return { ok: false, plannerMode: "failed" };
      }

      plannerMode = "low_cardinality_probe";
      logger.log(
        `\nOK: inventory_fts_idx is planner-eligible for the FTS WHERE clause (low-cardinality table: ${exactRows2} row(s)).`,
      );
    } else {
      logger.error(
        "\nFAIL: inventory_fts_idx was NOT used by the query planner.\n" +
          "      The planner is performing a sequential scan instead.\n" +
          "      Likely causes:\n" +
          "        • Stale table statistics — run: ANALYZE inventory;\n" +
          "        • enable_seqscan forced on — check GUC settings.\n" +
          "        • Index was dropped or rebuilt under a different name.\n" +
          "      Run 'ANALYZE inventory;' and re-run this script.",
      );
      return { ok: false, plannerMode: "failed" };
    }
  } else {
    logger.log(
      "\nOK: query planner uses inventory_fts_idx for the FTS WHERE clause.",
    );
  }

  // -------------------------------------------------------------------------
  // Phase 3: Check that inventory_fulltext_trgm_idx exists.
  // This trigram GIN index is required by the uncategorized-browse exclusion
  // query (id NOT IN (SELECT id FROM inventory WHERE lower(concat) ~ regex)).
  // -------------------------------------------------------------------------
  logger.log("[verify-fts] Phase 3: checking inventory_fulltext_trgm_idx...");

  const trgmResult = await client.query<{ indexdef: string }>(
    `SELECT indexdef
     FROM pg_indexes
     WHERE schemaname = 'public'
       AND tablename  = 'inventory'
       AND indexname  = 'inventory_fulltext_trgm_idx'`,
  );

  if (trgmResult.rowCount === 0) {
    logger.error(
      "FAIL: inventory_fulltext_trgm_idx does not exist.\n" +
        "Run migration 0032_inventory_fulltext_trgm_idx.sql to create it:\n" +
        "  psql $DATABASE_URL -f lib/db/drizzle/0032_inventory_fulltext_trgm_idx.sql",
    );
    return { ok: false, plannerMode: "failed" };
  }

  const trgmDef = trgmResult.rows[0].indexdef;
  const trgmMissing = ["gin_trgm_ops", "lower", "inventory_fulltext_trgm_idx"].filter(
    (f) => !trgmDef.includes(f),
  );
  if (trgmMissing.length > 0) {
    logger.error(
      `FAIL: inventory_fulltext_trgm_idx is missing expected fragments: ${trgmMissing.join(", ")}\n` +
        `Actual definition:\n${trgmDef}`,
    );
    return { ok: false, plannerMode: "failed" };
  }

  logger.log("OK: inventory_fulltext_trgm_idx exists.");
  logger.log(`    ${trgmDef}`);
  logger.log("[verify-fts] Done.");
  return { ok: true, plannerMode };
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("ERROR: DATABASE_URL is not set.");
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();

  try {
    const result = await verifyFtsIndexes(client);
    if (!result.ok) {
      process.exit(1);
    }
  } finally {
    await client.end();
  }
}

function isMainModule(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  main().catch((err) => {
    console.error("ERROR:", err);
    process.exit(1);
  });
}
