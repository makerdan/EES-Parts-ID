// Fixture evidence can still be referenced by an enclosing owned supervisor
// after the test process exits. It is not caller-disposable scratch.
import { mkdirSync, mkdtempSync } from "node:fs";
import { join, resolve } from "node:path";

export function createFixtureProofRoot(prefix) {
  const retained = resolve(".local/retained-worker-fixtures");
  mkdirSync(retained, { recursive: true, mode: 0o700 });
  return mkdtempSync(join(retained, prefix));
}

export function finishFixtureProofRoot(root) {
  console.log(`Retained suite proof: ${root}`);
}
