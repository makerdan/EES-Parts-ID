/** @type {import('jest').Config} */

/**
 * Shared configuration inherited by both Jest projects below.
 *
 * Split rationale:
 *   db-serial  — tests that mutate singleton/canonical table rows, perform a
 *                global Jest-admin cleanup, or exercise the floor-plan
 *                latest-row contract. They must run sequentially because
 *                concurrent execution can remove active admin rows, flip
 *                canonical state, or select another suite's newest floor plan.
 *
 *   parallel   — every other test file.  Pure-unit tests have no DB at all;
 *                integration tests that do touch the DB use JEST-ITG- prefixed
 *                fixture rows that are isolated per suite, so concurrent
 *                execution is safe.
 *
 * The shared pool is intentionally not closed by individual test files or
 * setup hooks. Jest test environments run each suite's own afterAll cleanup
 * before the worker advances, and the test-only short idle timeout releases
 * clients from completed suite runtimes without racing that cleanup.
 */
const testConnectionBudget = require("./test-connection-budget.cjs");
const liveProviderOptIn = process.env.POE_LIVE_PROVIDER === "1";

const sharedConfig = {
  preset: "ts-jest",
  testEnvironment: "node",
  testTimeout: 10_000,
  setupFilesAfterEnv: ["<rootDir>/jest.integrationSetup.cjs"],
  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      {
        // isolatedModules is set in tsconfig.jest.json (via tsconfig.base.json
        // which carries "isolatedModules": true).  Using a file path instead of
        // an inline object keeps the setting compatible with ts-jest v30, which
        // removed the deprecated inline `isolatedModules` transform option.
        // isolatedModules erases `import type` statements without needing to
        // resolve their target modules.  This allows test files to import
        // parts-id utilities (e.g. editItemCache.ts, searchHelpers.ts) whose
        // type-only imports reference React Native components that are
        // unavailable in the Node.js Jest environment.  Runtime correctness is
        // unaffected; separate typecheck CI catches actual type errors.
        tsconfig: "./tsconfig.jest.json",
      },
    ],
    // Transpile the ESM-only `uuid` package (pulled in transitively by exceljs
    // and @google-cloud/storage) down to CommonJS so it can be require()d in the
    // Jest CJS environment. Runs transpile-only (isolatedModules) so ts-jest
    // does not type-check third-party JS. See transformIgnorePatterns below,
    // which un-ignores uuid so this transform is applied to it.
    "^.+\\.jsx?$": [
      "ts-jest",
      {
        // isolatedModules inherited from tsconfig.base.json via
        // tsconfig.jest.js.json — see comment on the tsx transform above.
        tsconfig: "./tsconfig.jest.js.json",
      },
    ],
  },
  // Resolve workspace packages to their TypeScript source so ts-jest can
  // transform them without relying on package.json "exports" field support
  // (which "moduleResolution: node" does not honour).
  moduleNameMapper: {
    // Stub @clerk/express so tests can authenticate by passing a Clerk user id
    // as the Bearer token (see __mocks__/clerkExpress.cjs).
    "^@clerk/express$": "<rootDir>/__mocks__/clerkExpress.cjs",
    // Stub the ESM-only http-proxy-middleware (see __mocks__/httpProxyMiddleware.cjs).
    "^http-proxy-middleware$": "<rootDir>/__mocks__/httpProxyMiddleware.cjs",
    // Stub the ESM-only pdfjs legacy build (uses import.meta at module scope,
    // unparseable in the Jest CJS runtime). Tests that need behaviour mock
    // this specifier themselves; the stub just prevents the parse crash.
    "^pdfjs-dist/legacy/build/pdf\\.mjs$": "<rootDir>/__mocks__/pdfjs-dist-legacy.cjs",
    "^@workspace/db$":
      "<rootDir>/../../lib/db/src/index.ts",
    "^@workspace/zone-validation$":
      "<rootDir>/../../lib/zone-validation/src/index.ts",
    "^@workspace/db/runtime-data-boundary$":
      "<rootDir>/../../lib/db/src/runtimeDataBoundary.ts",
    "^@workspace/api-zod$":
      "<rootDir>/../../lib/api-zod/src/index.ts",
    "^@workspace/integrations-openai-ai-server/batch$":
      "<rootDir>/../../lib/integrations-openai-ai-server/src/batch/index.ts",
    "^@workspace/integrations-openai-ai-server$":
      "<rootDir>/../../lib/integrations-openai-ai-server/src/index.ts",
    // Map gemini-ai to a CJS stub so that p-limit (ESM-only) is never loaded
    // in the Jest CJS environment. Tests that need real behaviour should add
    // their own jest.mock() call on top of this stub.
    "^@workspace/integrations-gemini-ai$":
      "<rootDir>/__mocks__/integrations-gemini-ai-mock.cjs",
    // @google-cloud/storage is stubbed so tests never reach for real GCS
    // credentials or the network. (It also transitively pulls the ESM-only
    // uuid package, which the `.jsx?` transform + transformIgnorePatterns below
    // now handle for the code paths that do load uuid, e.g. real exceljs.)
    "^@google-cloud/storage$": "<rootDir>/__mocks__/google-cloud-storage.cjs",
    "^@workspace/integrations-poe-server$":
      "<rootDir>/../../lib/integrations-poe-server/src/index.ts",
    // Stub @workspace/api-client-react so editItemCache.ts can be imported in
    // the Node.js Jest environment without pulling in React Native / TanStack
    // Query bundles.  Only the runtime export (getListInventoryQueryKey) is
    // needed; all other exports are type-only and are erased by isolatedModules.
    "^@workspace/api-client-react$":
      "<rootDir>/__mocks__/api-client-react.cjs",
    // Map @/ aliases used inside parts-id utility files (searchHelpers.ts,
    // editItemCache.ts) to their real source so ts-jest can transform them.
    // The `import type` references inside these files (e.g. FilterPanel) are
    // erased by isolatedModules without needing the RN module to be resolved.
    "^@/utils/searchHelpers$":
      "<rootDir>/../../artifacts/parts-id/utils/searchHelpers.ts",
    // The floor-plan replacement workflow crosses the API/server boundary
    // into the pure web scene contract used by WarehouseMapView.
    "^@/utils/mapViewport$":
      "<rootDir>/../../artifacts/parts-id/utils/mapViewport.ts",
  },
  // Allow ts-jest to transform the workspace library source files even though
  // they live inside (or are symlinked from) node_modules.
  transformIgnorePatterns: [
    // Transform @workspace source and the ESM-only `uuid` package; ignore
    // everything else in node_modules. The `(?:\.pnpm/)?` prefix matches the
    // pnpm virtual-store layout (node_modules/.pnpm/uuid@x.y.z/...).
    "/node_modules/(?!(?:\\.pnpm/)?(?:@workspace|uuid)[@/])",
  ],
};

// ── Shared development-database connection budget ────────────────────────────
//
// `maxWorkers` is a root-level Jest setting; placing it in an individual
// project config is ignored. The canonical runner executes db-serial first
// (one worker), then parallel (two workers), so the phases do not overlap.
// With a two-client pool per worker, that caps active test use at four clients.
// Global setup uses at most one transient client before workers start. The
// development API keeps its normal 10-client application pool reserved, for a
// documented steady-state ceiling of 15 clients for this validation shape.
//
// Do not raise these values without updating dbPoolBudget.test.ts. The test
// deliberately checks the arithmetic and the production/test pool split.

module.exports = {
  // Safe default for direct Jest invocations as well. run-tests.mjs applies
  // the stricter per-phase limits for canonical full-suite runs.
  maxWorkers: testConnectionBudget.parallelMaxWorkers,
  // globalSetup runs once before all projects — keeps DB preflight + schema
  // sync to a single execution regardless of how many projects are defined.
  globalSetup: "./jest.globalSetup.cjs",
  // forceExit is unnecessary because the Jest-only pg pool allows process exit
  // when idle. Per-suite teardown remains responsible for owned fixture cleanup;
  // a global pool close would run before those suite hooks.

  // ── Coverage configuration ─────────────────────────────────────────────────
  // Scope coverage to production source only.  Excludes:
  //   - src/__tests__/**  — test-helper files living under src/
  //   - src/seed/**       — one-off seed/migration scripts, not API surface
  //   - **/__mocks__/**   — manual mock stubs
  //   - **/*.test.ts      — test files (shouldn't match src/** anyway)
  collectCoverageFrom: [
    "src/**/*.ts",
    "!src/__tests__/**",
    "!src/seed/**",
    "!**/__mocks__/**",
    "!**/*.test.ts",
  ],

  // Coverage thresholds — set ~5 % below the measured full-suite baseline,
  // rounded down to the nearest 5 %, so the gate is meaningfully tight while
  // leaving a small buffer for normal churn.  Ratchet upward as coverage
  // improves.
  //
  // Full-suite baseline measured 2026-07-21 (all 84 suites, 1425 tests):
  //   statements 69.72 %, branches 59.07 %, functions 66.24 %, lines 70.63 %
  coverageThreshold: {
    global: {
      statements: 60,
      branches: 50,
      functions: 60,
      lines: 65,
    },
  },

  projects: [
    {
      ...sharedConfig,
      displayName: "db-serial",
      // These suites mutate canonical rows or exercise the floor-plan route's
      // intentional "latest metadata row wins" production contract.  A
      // floor-plan suite's object-storage mock is process-local, so another
      // suite's newer metadata row would pair the wrong hash with the wrong
      // SVG and turn a valid tile request into a 500.
      //
      // run-tests.mjs runs this project in its own single-worker phase so
      // canonical-state and floor-plan suites remain sequential.
      testMatch: [
        "<rootDir>/__tests__/floorPlanMapWorkflow.integration.test.ts",
        "<rootDir>/__tests__/floorPlanTiles.integration.test.ts",
        "<rootDir>/__tests__/floorPlanViewBoxParsing.integration.test.ts",
        "<rootDir>/__tests__/publicWarehouseLayout.integration.test.ts",
        "<rootDir>/__tests__/testIsolation.integration.test.ts",
        "<rootDir>/__tests__/adminPreferences.integration.test.ts",
        "<rootDir>/__tests__/adminAiProvider.integration.test.ts",
        "<rootDir>/__tests__/adminAiStatus.integration.test.ts",
        "<rootDir>/__tests__/adminTestUserCleanup.integration.test.ts",
        "<rootDir>/__tests__/adminTestUserStartupRecovery.probe.test.ts",
      ],
    },
    {
      ...sharedConfig,
      displayName: "parallel",
      // Mirror the original flat testMatch — "**/__tests__/**/*.test.ts"
      // matches both <rootDir>/__tests__/ and <rootDir>/src/__tests__/ so all
      // test files are covered regardless of which subdirectory they live in.
      testMatch: ["**/__tests__/**/*.test.ts"],
      testPathIgnorePatterns: [
        "/node_modules/",
        ...(!liveProviderOptIn ? ["/poeModelName\\.live\\.test\\.ts$"] : []),
        "/floorPlanMapWorkflow\\.integration\\.test\\.ts$",
        "/floorPlanTiles\\.integration\\.test\\.ts$",
        "/floorPlanViewBoxParsing\\.integration\\.test\\.ts$",
        "/publicWarehouseLayout\\.integration\\.test\\.ts$",
        "/testIsolation\\.integration\\.test\\.ts$",
        "/adminPreferences\\.integration\\.test\\.ts$",
        "/adminAiProvider\\.integration\\.test\\.ts$",
        "/adminAiStatus\\.integration\\.test\\.ts$",
        "/adminTestUserCleanup\\.integration\\.test\\.ts$",
        "/adminTestUserStartupRecovery\\.probe\\.test\\.ts$",
      ],
    },
  ],
};
