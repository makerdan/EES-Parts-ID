import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export function exerciseGateOwnerIdentity(scenario) {
  const fixture = mkdtempSync(join(tmpdir(), "gate-owner-identity-"));
  const module = resolve("scripts/lib/validation-attempts.mjs");
  try {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", `
      import assert from "node:assert/strict";
      import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
      const {assertNoActiveTaskAttempt,assertAttemptStopped,beginAttempt} =
        await import(${JSON.stringify(`file://${module}`)});
      const bootId=readFileSync("/proc/sys/kernel/random/boot_id","utf8").trim();
      const raw=readFileSync("/proc/self/stat","utf8");
      const startTicks=raw.slice(raw.lastIndexOf(")")+2).trim().split(/\\s+/)[19];
      const id="11111111-1111-4111-8111-111111111111";
      const directory=".local/validation-attempts/"+id;
      mkdirSync(directory,{recursive:true,mode:0o700});
      const expected={pid:process.pid,startTicks};
      const scenario=${JSON.stringify(scenario)};
      if(scenario==="previous-boot") expected.bootId="00000000-0000-0000-0000-000000000000";
      if(scenario==="same-boot") expected.bootId=bootId;
      const start={task:{id},owner:{state:"missing-original-proof",expected}};
      const publish=()=>writeFileSync(directory+"/start.json",JSON.stringify(start),{mode:0o600});
      publish();
      const original=readFileSync(directory+"/start.json","utf8");
      if(scenario==="previous-boot") {
        // Identical live PID/ticks from another boot must not block this task.
        assert.doesNotThrow(()=>assertNoActiveTaskAttempt(id));
      } else {
        assert.throws(()=>assertNoActiveTaskAttempt(id),/live or unreadable/);
      }
      // Owner death alone never replaces original complete-workload proof.
      assert.throws(()=>assertAttemptStopped({start,results:[]}),/cleanup proof/);
      assert.equal(readFileSync(directory+"/start.json","utf8"),original);
      if(scenario==="legacy") {
        expected.startTicks="0";
        publish();
        assert.doesNotThrow(()=>assertNoActiveTaskAttempt(id));
        assert.equal(Object.hasOwn(expected,"bootId"),false);
      }
      // Exercise real owner publication without dispatch or any live lease.
      const {proofDirectory}=await import(${JSON.stringify(`file://${resolve("scripts/lib/worker-proof.mjs")}`)});
      const lease=${JSON.stringify(join(fixture, "synthetic-lease"))};
      const proof=proofDirectory(lease,"fixture-token");
      mkdirSync(proof,{recursive:true,mode:0o700});
      writeFileSync(proof+"/state.json",JSON.stringify({
        phase:"running",leaseFile:lease,leaseToken:"fixture-token",
        pid:process.pid,startTicks,bootId
      }),{mode:0o600});
      process.env.OWNED_WORKER_LEASE=lease;
      process.env.OWNED_WORKER_TOKEN="fixture-token";
      process.env.SERIAL_LOCK_HELD_RESOURCES="validation";
      const created=beginAttempt({id,revision:1,tier:"fast",contracts:{}},
        [["fixture","true"]],"a".repeat(64),null,{});
      const recorded=JSON.parse(readFileSync(".local/validation-attempts/"+created.start.id+"/start.json","utf8"));
      assert.equal(recorded.owner.expected.bootId,bootId);
      assert.equal(recorded.owner.expected.startTicks,startTicks);
      console.log("PASS "+scenario);
    `], { cwd: fixture, encoding: "utf8", timeout: 15_000 });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}
