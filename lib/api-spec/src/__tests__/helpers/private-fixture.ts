import { existsSync, readdirSync, rmSync } from "node:fs";

// Match scripts/test/private-fixture-root.mjs, scoped to spawned black-box
// fixtures rather than mutating the Jest process or its real parent ownership.
export function privateFixtureEnvironment(
  environment: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const result = { ...environment };
  for (const key of [
    "OWNED_WORKER_PARENT_STATE",
    "OWNED_COMMAND_STATE_POINTER",
    "VALIDATION_STEP_TOKEN",
    "VALIDATION_FILE_DIRECTORY",
    "VALIDATION_FILE_FINGERPRINT",
    "VALIDATION_FILE_GROUP",
  ]) delete result[key];
  return result;
}

export function disposePrivateFixture(root: string): "removed" | "retained" {
  if (!existsSync(root)) return "removed";
  const entries = readdirSync(root);
  // Publishers own these records, including deliberately unfinalized negative
  // controls. Never erase/move them or infer cleanup from a child exit alone.
  if (entries.some((name) => name.endsWith(".workers") || name.endsWith(".lock")) ||
      (entries.includes("queue") && readdirSync(`${root}/queue`).length > 0)) {
    return "retained";
  }
  rmSync(root, { recursive: true, force: true });
  return "removed";
}
