/**
 * Shared API Jest connection budget.
 *
 * Keep this in CommonJS because Jest's configuration is CommonJS while the
 * database package is TypeScript/ESM. The contract test imports the same
 * values used by jest.config.cjs and run-tests.mjs so worker-limit drift fails
 * deterministically. The serial and parallel Jest phases never overlap.
 */
module.exports = Object.freeze({
  parallelMaxWorkers: 2,
  dbSerialMaxWorkers: 1,
  poolMaxPerWorker: 2,
  globalSetupMaxConnections: 1,
  developmentServiceReservedConnections: 10,
  testConnectionBudget: 4,
  totalClientCeiling: 15,
});