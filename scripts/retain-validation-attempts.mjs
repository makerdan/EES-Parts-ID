#!/usr/bin/env node
// Default is strictly read-only. Explicit archive delegates to the existing
// bounded, guarded validation owner, never a separate retention service.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  archiveAttemptLineage, inspectArchivedLineage, inspectAttemptRetention,
} from "./lib/attempt-retention.mjs";

const args = process.argv.slice(2);
try {
  if (!args.length) console.log(JSON.stringify(inspectAttemptRetention(), null, 2));
  else if (args.length === 2 && args[0] === "show") {
    console.log(JSON.stringify(inspectArchivedLineage(args[1]), null, 2));
  } else if (args.length === 2 && args[0] === "--archive") {
    const result = spawnSync(process.execPath, [
      fileURLToPath(new URL("./serial-lock.mjs", import.meta.url)),
      "--resource", "validation", "--priority", "2", "--", process.execPath,
      fileURLToPath(import.meta.url), "--owned-archive", args[1],
    ], { stdio: "inherit", env: { ...process.env, SERIAL_LOCK_BUDGET_MS: "120000" }, timeout: 10_950_000 });
    process.exitCode = result.status ?? 1;
  } else if (args.length === 2 && args[0] === "--owned-archive") {
    console.log(JSON.stringify(archiveAttemptLineage(args[1])));
  } else throw new Error("usage: retain-validation-attempts.mjs [--archive <lineage-id> | show <lineage-id>]");
} catch (error) {
  console.error(`[attempt-retention] ${error.message}`);
  process.exitCode = 1;
}
