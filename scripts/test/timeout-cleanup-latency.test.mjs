// Bounded maintenance regression: slow durable cleanup publication must not
// consume the already-budgeted reaping/finalizer allowance.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createFixtureProofRoot } from "./fixture-proof-lifetime.mjs";

const root = createFixtureProofRoot("timeout-cleanup-latency-");
const directory = mkdtempSync(join(root, "case-"));
const pointer = join(directory, "pointer");
const marker = join(directory, "delayed");
const fixture = join(directory, "work.cjs");
writeFileSync(fixture, `
process.on("SIGTERM", () => {});
setInterval(() => {}, 10);
`);
writeFileSync(join(directory, "sitecustomize.py"), `
import os, json, time
original = os.replace
def replace(source, target):
    if target.endswith("state.json"):
        with open(source) as stream:
            record = json.load(stream)
        if record.get("phase") == "cleaning":
            with open(${JSON.stringify(marker)}, "w") as stream:
                stream.write("delayed")
            time.sleep(0.35)
    return original(source, target)
os.replace = replace
`);
const result = spawnSync(process.execPath, [
  "scripts/owned-command.mjs", "1000", "100", process.execPath, fixture,
], {
  env: { ...process.env, PYTHONPATH: directory,
    OWNED_WORKER_PARENT_STATE: "", OWNED_COMMAND_STATE_POINTER: pointer,
    OWNED_WORKER_STATE_ROOT: directory, VALIDATION_STEP_TOKEN: "" },
  encoding: "utf8", timeout: 15000,
});
assert.ok(existsSync(marker), "fixture did not reach delayed cleaning publication");
assert.equal(result.status, 124, `${result.stdout}\n${result.stderr}`);
const statePath = readFileSync(pointer, "utf8").trim();
const proof = JSON.parse(readFileSync(statePath, "utf8"));
assert.equal(proof.phase, "finished");
assert.equal(proof.reaped, true);
assert.equal(proof.code, 124);
console.log("PASS: delayed cleanup publication preserves bounded timeout finalization");
