// Black-box source-copy maintenance fixtures; never use live leases or services.
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { startTicks } from "../lib/owned-worker.mjs";
import { finalizedProof, workerTerminated } from "../lib/worker-proof.mjs";

const json = JSON.stringify;
const read = path => JSON.parse(readFileSync(path, "utf8"));
const args = (resource, script) =>
  ["scripts/serial-lock.mjs", "--resource", resource, "--", process.execPath, "-e", script];

export async function runCleanupGapTests(h) {
  const { root, test, fixtureEnv, launch, waitFor, delay } = h;
  function privateCopy(name, file, from, to) {
    const target = mkdtempSync(join(root, name));
    for (const source of Object.keys(read(join(root, "source-manifest.json")))) {
      mkdirSync(dirname(join(target, source)), { recursive: true, mode: 0o700 });
      copyFileSync(join(root, source), join(target, source));
    }
    const path = join(target, file), original = readFileSync(path, "utf8");
    assert.equal(original.split(from).length, 2, "negative control no longer matches the repaired branch");
    writeFileSync(path, original.replace(from, to));
    return target;
  }

  async function startup({ reentrant, signal = "SIGTERM", phase = "startup", failed = false, cwd = root,
    negative = false }) {
    const directory = mkdtempSync(join(root, "cancel-registration-"));
    const inner = join(directory, "inner"), barrier = join(directory, "barrier.json");
    const release = join(directory, "release"), marker = join(directory, "dispatched");
    const resultFile = join(directory, "inner-result.json");
    mkdirSync(inner);
    const targetCommand = `require("node:fs").writeFileSync(${json(marker)},"unsafe")`;
    writeFileSync(join(inner, "sitecustomize.py"), `
import os, sys, json, time
if ${json(targetCommand)} in sys.argv:
    def barrier():
        data={"pid":os.getpid(),"owner":os.getppid(),"state":sys.argv[1]}
        with open(${json(barrier)}+".tmp","w") as stream: json.dump(data,stream)
        os.replace(${json(barrier)}+".tmp",${json(barrier)})
        until=time.monotonic()+4
        while not os.path.exists(${json(release)}) and time.monotonic()<until: time.sleep(.01)
        if ${failed ? "True" : "False"}: os._exit(71)
    if ${json(phase)} == "startup": barrier()
    else:
        original=os.replace
        def replace(src,dst,*a,**kw):
            if str(dst)==sys.argv[1]:
                with open(src) as stream: record=json.load(stream)
                if record.get("phase")=="registered": barrier()
            return original(src,dst,*a,**kw)
        os.replace=replace
`);
    const script = `
      const fs=require("node:fs"),{spawn}=require("node:child_process");
      const child=spawn(process.execPath,${json(args(reentrant ? "outer" : "inner", targetCommand))},
        {stdio:"inherit",env:{...process.env,PYTHONPATH:${json(inner)},
          SERIAL_LOCK_FILE:${json(join(inner, "lease"))},SERIAL_LOCK_QUEUE_DIR:${json(join(inner, "queue"))}}});
      child.on("close",(code,signal)=>{
        fs.writeFileSync(${json(resultFile)},JSON.stringify({code,signal}));
        process.exit(code||1);
      });
    `;
    const outer = launch(args("outer", script), fixtureEnv(directory), cwd);
    await waitFor(() => existsSync(barrier), "actual inner publisher startup barrier");
    const publisher = read(barrier), ticks = startTicks(publisher.pid);
    const outerState = readFileSync(join(directory, "lease"), "utf8").split("\n")[7];
    const cancelledAt = Date.now();
    process.kill(publisher.owner, signal);
    await delay(50);
    if (!negative) {
      assert(!workerTerminated(publisher.pid, ticks), "publisher was signalled before registration");
      // Repeated and mixed signals must neither dispatch nor reset the deadline.
      for (const repeat of [signal, "SIGINT", "SIGHUP", "SIGTERM"]) {
        process.kill(publisher.owner, repeat);
        await delay(10);
      }
    } else {
      await waitFor(() => workerTerminated(publisher.pid, ticks), "old unconditional TERM killed publisher");
    }
    writeFileSync(release, "");
    const result = await outer.result;
    assert.notEqual(result.code, 0, result.output);
    assert(Date.now() - cancelledAt < 14000, "cancellation exceeded existing cleanup bound");
    assert(!existsSync(marker) && !existsSync(`${publisher.state}.go`), "cancelled command was dispatched");
    assert.notEqual(read(resultFile).code, 0);
    if (failed || negative) {
      assert(!finalizedProof(publisher.state, {}));
      assert(!existsSync(join(dirname(publisher.state), "reaped.json")));
      assert(existsSync(join(directory, "lease")), "ancestor released uncertain registration");
      if (!reentrant) assert(existsSync(join(inner, "lease")));
    } else {
      assert(finalizedProof(publisher.state, { pid: publisher.pid, startTicks: ticks }));
      assert(finalizedProof(outerState, {}), "ancestor lacks matching original finalization");
      assert(!existsSync(join(directory, "lease")));
      if (!reentrant) assert(!existsSync(join(inner, "lease")));
    }
    return { directory, result };
  }

  for (const reentrant of [false, true]) {
    for (const phase of ["startup", "registration"]) {
      await test(`${reentrant ? "reentrant" : "acquiring"} cancellation at ${phase} preserves publisher for all three signals`, async () => {
        for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) {
          await startup({ reentrant, phase, signal });
        }
      });
    }
    await test(`${reentrant ? "reentrant" : "acquiring"} registration loss remains uncertain after cancellation`, async () => {
      await startup({ reentrant, failed: true });
    });
  }
  await test("old unconditional startup TERM is a detected negative control", async () => {
    const cwd = privateCopy("old-startup-", "scripts/serial-lock.mjs",
      "if (!signalled && workerState(child)) {", "if (!signalled) {");
    await startup({ reentrant: false, cwd, negative: true });
  });

  async function nestedFailure({ persistent, cwd = root, negative = false }) {
    const directory = mkdtempSync(join(root, "nested-stop-fault-"));
    const lock = join(directory, "lease"), release = join(directory, "release");
    const events = join(directory, "events.jsonl"), ready = join(directory, "ready.json");
    const badDir = join(directory, "bad"), goodDir = join(directory, "good");
    for (const path of [badDir, goodDir]) mkdirSync(path);
    // Only the parent publisher is faulted. Sort its known enrollments so the
    // bad request precedes the good one, making the old short-circuit decisive.
    writeFileSync(join(directory, "sitecustomize.py"), `
import os, json, time
if os.environ.get("OWNED_WORKER_PROOF_LEASE")==${json(lock)}:
    original=os.replace
    listdir=os.listdir
    attempts=0
    cached_bad_state=None
    def bad_state():
        global cached_bad_state
        if cached_bad_state is None:
            with open(${json(join(badDir, "lease"))}) as stream: cached_bad_state=stream.read().splitlines()[7]
        return cached_bad_state
    def ordered(path):
        names=listdir(path)
        if str(path).endswith(".children") and os.path.exists(${json(join(badDir, "lease"))}):
            def rank(name):
                if not name.endswith(".json"): return 1
                try:
                    with open(os.path.join(path,name)) as stream: record=json.load(stream)
                    return 0 if record.get("state")==bad_state() else 1
                except FileNotFoundError: return 1
            return sorted(names,key=rank)
        return names
    def replace(src,dst,*a,**kw):
        global attempts
        if str(dst).endswith(".stop"):
            with open(src) as stream: request=json.load(stream)
            bad=str(dst)==bad_state()+".stop"
            with open(${json(events)},"a") as stream:
                stream.write(json.dumps({"bad":bad,"time":time.monotonic(),**request})+"\\n")
            if bad:
                attempts+=1
                if ${persistent ? "True" : "False"} or attempts==1: raise OSError("private exact nested stop publication fault")
        return original(src,dst,*a,**kw)
    os.listdir=ordered
    os.replace=replace
`);
    const nestedWork = dir => `
      const fs=require("node:fs");
      fs.writeFileSync(${json(join(dir, "ready"))},String(process.pid));
      const timer=setInterval(()=>{if(fs.existsSync(${json(release)}))process.exit(7)},10);
    `;
    const siblingReady = join(directory, "sibling"), term = join(directory, "term");
    const siblingWork = `
      const fs=require("node:fs");
      process.on("SIGTERM",()=>fs.appendFileSync(${json(term)},"TERM\\n"));
      fs.writeFileSync(${json(siblingReady)},String(process.pid));
      setInterval(()=>{if(fs.existsSync(${json(release)}))process.exit(7)},10);
    `;
    const parentWork = `
      const fs=require("node:fs"),{spawn}=require("node:child_process");
      process.on("SIGTERM",()=>{});
      const children=[];
      for(const [resource,dir,command] of ${json([
        ["bad", badDir, nestedWork(badDir)], ["good", goodDir, nestedWork(goodDir)],
      ])}) {
        children.push(spawn(process.execPath,["scripts/serial-lock.mjs","--resource",resource,"--",
          process.execPath,"-e",command],{stdio:"inherit",env:{...process.env,
            SERIAL_LOCK_FILE:dir+"/lease",SERIAL_LOCK_QUEUE_DIR:dir+"/queue"}}));
      }
      children.push(spawn(process.execPath,["-e",${json(siblingWork)}],{stdio:"inherit"}));
      fs.writeFileSync(${json(ready)},JSON.stringify([process.pid,...children.map(child=>child.pid)]));
      setInterval(()=>{if(fs.existsSync(${json(release)}))process.exit(7)},10);
    `;
    const unrelated = launch(["-e", "setInterval(()=>{},1000)"], fixtureEnv(directory), cwd);
    const unrelatedTicks = startTicks(unrelated.child.pid);
    const parent = launch(args("outer", parentWork),
      fixtureEnv(directory, { PYTHONPATH: directory, SERIAL_LOCK_KILL_GRACE_MS: "800" }), cwd);
    let sibling, siblingTicks, badState, goodState;
    let owned = [];
    try {
      await waitFor(() => [ready, siblingReady, join(badDir, "ready"), join(goodDir, "ready")].every(existsSync),
        "both nested resources and independent sibling running");
      sibling = Number(readFileSync(siblingReady, "utf8"));
      siblingTicks = startTicks(sibling);
      badState = readFileSync(join(badDir, "lease"), "utf8").split("\n")[7];
      goodState = readFileSync(join(goodDir, "lease"), "utf8").split("\n")[7];
      owned = [...read(ready), read(badState).pid, read(goodState).pid]
        .map(pid => [pid, startTicks(pid)]);
      const state = readFileSync(lock, "utf8").split("\n")[7];
      const badIdentity = read(badState), lease = readFileSync(lock);
      const at = Date.now();
      parent.child.kill("SIGTERM");
      const outcome = await parent.result;
      assert.notEqual(outcome.code, 0, outcome.output);
      assert(Date.now() - at < 12000, "cleanup exceeded existing finite bound");
      assert(!workerTerminated(unrelated.child.pid, unrelatedTicks), "unrelated process was signalled");
      const requests = readFileSync(events, "utf8").trim().split("\n").map(JSON.parse);
      assert(requests.filter(r => r.bad).length >= 2, "fault was not retried");
      const retries = requests.filter(r => r.bad).slice(1);
      assert(retries.every(r => r.finishBy <= retries[0].finishBy && r.killBy <= retries[0].killBy),
        "retry extended inherited deadlines");
      if (negative) {
        assert(!existsSync(term), "old short circuit unexpectedly signalled sibling");
        assert(!workerTerminated(sibling, siblingTicks), "old short circuit unexpectedly reaped sibling");
        assert(!requests.some(r => !r.bad), "old short circuit unexpectedly reached good boundary");
      } else {
        assert(existsSync(term), "independent sibling did not receive TERM before escalation");
        assert(workerTerminated(sibling, siblingTicks), "TERM-ignoring sibling survived bounded KILL");
        assert(requests.some(r => !r.bad), "one failed request blocked another nested boundary");
        assert(finalizedProof(goodState, {}), "healthy nested publisher failed to finalize");
        assert(!existsSync(join(goodDir, "lease")));
      }
      if (persistent || negative) {
        assert(!workerTerminated(badIdentity.pid, badIdentity.startTicks),
          "failed request caused protected publisher to be killed");
        assert(existsSync(join(badDir, "lease")));
        assert.deepEqual(readFileSync(lock), lease);
        assert(!finalizedProof(state, {}) && !existsSync(join(dirname(state), "reaped.json")),
          "unresolved nested work acquired invented ECHILD proof");
        const successorMarker = join(directory, "successor");
        const successor = await launch(args("outer",
          `require("node:fs").writeFileSync(${json(successorMarker)},"unsafe")`),
        fixtureEnv(directory, { SERIAL_LOCK_TIMEOUT_MS: "300" }), cwd).result;
        assert.notEqual(successor.code, 0);
        assert(!existsSync(successorMarker));
        assert.deepEqual(readFileSync(lock), lease, "successor retired unresolved ownership");
      } else {
        assert(finalizedProof(badState, {}) && finalizedProof(state, {}));
        assert.notEqual(read(state).code, 0, "publication failure became success");
        assert(!existsSync(lock) && !existsSync(join(badDir, "lease")));
      }
    } finally {
      // Fixture-only cooperative completion AFTER uncertainty assertions.
      // Never forge ancestor proof or delete uncertain leases.
      writeFileSync(release, "");
      for (const state of [badState, goodState].filter(Boolean)) {
        await waitFor(() => finalizedProof(state, {}), "fixture nested workload cooperative completion");
      }
      if (sibling) await waitFor(() => workerTerminated(sibling, siblingTicks), "fixture sibling completion");
      await waitFor(() => owned.every(([pid, ticks]) => workerTerminated(pid, ticks)),
        "fixture callers finished guarded release and exited");
      unrelated.child.kill("SIGTERM");
      await unrelated.result;
    }
  }
  await test("transient nested stop write failure still cleans independent work and finalizes as failure",
    () => nestedFailure({ persistent: false }));
  await test("persistent nested stop write failure protects unresolved work but cleans healthy siblings",
    () => nestedFailure({ persistent: true }));
  await test("old stop-publication short circuit is a detected negative control", async () => {
    const cwd = privateCopy("old-stop-", "scripts/owned-worker.py",
      "publication_errors.append(error)", "raise");
    await nestedFailure({ persistent: true, cwd, negative: true });
  });
}
