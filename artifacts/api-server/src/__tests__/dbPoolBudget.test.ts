import {
  DEFAULT_POOL_IDLE_TIMEOUT_MS,
  DEFAULT_POOL_MAX,
  getPoolIdleTimeoutMillis,
  getPoolMax,
  JEST_POOL_IDLE_TIMEOUT_MS,
  JEST_POOL_MAX,
} from "@workspace/db";

// The CommonJS budget is intentionally the source of truth for project worker
// limits. Requiring it here keeps this contract tied to the values Jest uses,
// rather than duplicating worker settings in a test-only constant.
const testConnectionBudget = require("../../test-connection-budget.cjs") as {
  parallelMaxWorkers: number;
  dbSerialMaxWorkers: number;
  poolMaxPerWorker: number;
  globalSetupMaxConnections: number;
  developmentServiceReservedConnections: number;
  testConnectionBudget: number;
  totalClientCeiling: number;
};
const jestConfig = require("../../jest.config.cjs") as {
  maxWorkers: number;
  projects: Array<{ displayName: string; maxWorkers?: number }>;
};

describe("API Jest database connection budget", () => {
  it("keeps the test pool smaller while preserving the application default", () => {
    expect(getPoolMax(true)).toBe(JEST_POOL_MAX);
    expect(JEST_POOL_MAX).toBe(2);
    expect(getPoolMax(false)).toBe(DEFAULT_POOL_MAX);
    expect(DEFAULT_POOL_MAX).toBe(10);
    expect(JEST_POOL_MAX).toBeLessThan(DEFAULT_POOL_MAX);
  });

  it("expires idle Jest clients promptly without changing the application pool timeout", () => {
    expect(getPoolIdleTimeoutMillis(true)).toBe(JEST_POOL_IDLE_TIMEOUT_MS);
    expect(JEST_POOL_IDLE_TIMEOUT_MS).toBe(1_000);
    expect(getPoolIdleTimeoutMillis(false)).toBe(DEFAULT_POOL_IDLE_TIMEOUT_MS);
    expect(DEFAULT_POOL_IDLE_TIMEOUT_MS).toBe(30_000);
  });

  it("bounds sequential Jest phases within the documented shared-database ceiling", () => {
    const peakWorkerCount = Math.max(
      testConnectionBudget.parallelMaxWorkers,
      testConnectionBudget.dbSerialMaxWorkers,
    );
    const testConnections =
      peakWorkerCount * testConnectionBudget.poolMaxPerWorker;

    expect(testConnectionBudget.parallelMaxWorkers).toBe(2);
    expect(testConnectionBudget.dbSerialMaxWorkers).toBe(1);
    expect(jestConfig.maxWorkers).toBe(
      testConnectionBudget.parallelMaxWorkers,
    );
    expect(jestConfig.projects.map((project) => project.displayName)).toEqual([
      "db-serial",
      "parallel",
    ]);
    expect(jestConfig.projects.every((project) => project.maxWorkers == null)).toBe(
      true,
    );
    expect(testConnectionBudget.poolMaxPerWorker).toBe(JEST_POOL_MAX);
    expect(testConnections).toBe(testConnectionBudget.testConnectionBudget);
    expect(testConnectionBudget.testConnectionBudget).toBe(4);
    expect(testConnectionBudget.totalClientCeiling).toBe(
      testConnections +
        testConnectionBudget.globalSetupMaxConnections +
        testConnectionBudget.developmentServiceReservedConnections,
    );
    expect(testConnectionBudget.totalClientCeiling).toBe(15);
  });

  it("keeps at least two clients available for concurrent-request coverage", () => {
    expect(testConnectionBudget.poolMaxPerWorker).toBeGreaterThanOrEqual(2);
  });
});