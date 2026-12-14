## Resumable validation

Read this reference in full before adopting, maintaining or using resumable
validation, and before resuming or reattaching to an interrupted bound-tier run.

Resumable validation is an optional capability. Adopt it only when a project's
bound-tier runs are regularly long enough to be cut off by host limits, such as a
shell or observation timeout, a lost connection or an ended session. A project
without it reruns an interrupted tier from the start; its absence never blocks
other work. Adoption and its implementation are gate maintenance.

Handle an interrupted run in this order: **reattach** to it if it is still
running, **resume** it if it stopped and nothing changed, and **restart** from
the beginning otherwise.

### Launch and reattach

- Launch long bound-tier runs through the host's supported managed background
  mechanism, such as a tracked background job. Do not use `&`, `nohup`, or an
  untracked detached shell.
- Durably record a run handle before the workload starts: run ID, task ID,
  sealed revision, tier and owner.
- Status and reattach look up an existing run by its ID and only observe it.
  They never start a second run. Single flight still applies.
- The launching shell ending is not the run ending. The run's supervisor keeps
  finite timeouts, cleanup and process ownership.
- The supervisor must own the run's locks before the launcher can exit. If that
  handoff is uncertain, keep the lock and record the run as interrupted.
- If the supervisor is lost, the run stays interrupted and its locks stay held
  until the project's supported recovery confirms ownership.

### Per-file results and input fingerprint

- The unit of reuse is a whole test file. Never reuse part of a file.
- Record each file's outcome durably when it finishes, together with the run's
  input fingerprint.
- The fingerprint covers every input that can change a result: source tree or
  commit, dependency lockfile, toolchain and runtime versions, relevant
  configuration, sanitized environment, workload definition, gate and runner
  code, and the sealed plan revision and tier. The project chooses the format.
- Declare groups of files that share state or outputs, such as a build and the
  browser tests that use it. If any member of a group did not pass, rerun the
  whole group.

### Resume conditions

A new attempt may reuse earlier results only when all of these hold:

- Same task ID, sealed revision, tier and workload definition.
- Identical input fingerprint.
- The earlier run is confirmed stopped: its supervisor is gone, none of its
  processes survive, and its locks pass to the new attempt only by exact owner
  match. Otherwise keep the locks and report the run as blocked or incomplete.
- The checkpoint is intact. A corrupt or unreadable checkpoint means a full
  rerun, not partial trust.
- If the host restarted in between, the project can confirm the earlier run's
  state across that restart. If it cannot, rerun in full.

Reuse only files that passed. Rerun every file that failed, was interrupted,
skipped unexpectedly or never started. Link the new attempt to the earlier run.
Any fingerprint change means a full rerun.

### Completion

A resumed run may conclude **PASS** only when:

- reused and rerun files together equal exactly the tier's normally discovered
  file list, with none missing and none counted twice;
- every file passed under one matching fingerprint, with only the exclusions a
  normal run of that tier would have; and
- the report states how many files were reused and how many were rerun.

Otherwise the resumed run is **INCOMPLETE**. The interrupted run itself remains
INCOMPLETE. Filtered retries and diagnostics still cannot substitute for the
bound-tier workload.

### Verifying an adoption

- Run the gate's self-tests with per-file recording enabled for every step that
  produces it, so its parsers are tested on real output.
- Cover with disposable tests: reuse of passed files, full rerun after a
  fingerprint change, corrupt checkpoint, group rerun, missing file, refusal of
  a duplicate launch, and a lost supervisor.
- Live acceptance is a real background run that outlives its launching shell,
  reported separately from the self-tests. A run that finishes before the host
  limit proves launch and reattach, not survival past that limit; record survival
  as unverified. Use the next naturally long authorized run as the check. Do not
  create or borrow a task to obtain it.
