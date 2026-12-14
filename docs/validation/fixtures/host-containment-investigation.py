#!/usr/bin/env python3
"""Investigation only. No arguments, live lease paths, or recovery adapter.

Creates only a private child cgroup and temporary negative-control leases.
Never creates terminal proof. Run from the repository root with a finite bound.
"""
import ctypes
import hashlib
import json
import os
from pathlib import Path
import select
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import uuid

ROOT = Path(__file__).resolve().parents[3]
NODE = shutil.which("node")
os.umask(0o077)


def emit(label, **details):
    print(json.dumps({"observation": label, **details}), flush=True)


def ticks(pid):
    return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[19]


def run(args, env=None):
    return subprocess.run(args, cwd=ROOT, env=env, capture_output=True,
                          text=True, timeout=15)


def denied(root, label, owner, worker, content=None, old=False):
    """Exercise actual guarded release AND real successor dispatch boundary."""
    directory = root / label
    directory.mkdir()
    lease = directory / "private.lock"
    token = uuid.uuid4().hex
    proof = Path(str(lease) + ".workers") / hashlib.sha256(token.encode()).hexdigest()
    proof.mkdir(parents=True)
    state = proof / "state.json"
    if content is not None:
        state.write_text(content)
    lease.write_text(f"{owner[0]}\n1\n1\n{owner[1]}\n{token}\n"
                     f"{worker[0]}\n{worker[1]}\n{state}\n")
    if old:
        os.utime(lease, (1, 1))
    before = lease.read_bytes()
    release = run(["flock", "--exclusive", str(directory / "guard"), NODE,
                   str(ROOT / "scripts/serial-lock-critical.mjs"),
                   str(lease), "investigation-private", "1", str(owner[0]),
                   owner[1], "100", "100", "release", token])
    assert release.returncode == 4, (label, release.returncode, release.stderr)
    marker = directory / "successor"
    env = {**os.environ, "SERIAL_LOCK_FILE": str(lease),
           "SERIAL_LOCK_QUEUE_DIR": str(directory / "queue"),
           "SERIAL_LOCK_HELD_PID": "", "SERIAL_LOCK_HELD_RESOURCES": "",
           "SERIAL_LOCK_POLL_MS": "10", "SERIAL_LOCK_TIMEOUT_MS": "150",
           "SERIAL_LOCK_HEARTBEAT_MS": "50", "SERIAL_LOCK_STALE_HEARTBEAT_MS": "100",
           "OWNED_WORKER_STATE_ROOT": str(directory / "helpers")}
    successor = run([NODE, str(ROOT / "scripts/serial-lock.mjs"),
                     "--resource", "investigation-private", "--", NODE, "-e",
                     "require('node:fs').writeFileSync(process.argv[1],'ran')",
                     str(marker)], env)
    assert successor.returncode == 3, (label, successor.returncode, successor.stderr)
    assert lease.read_bytes() == before and not marker.exists(), label
    emit(label, release_exit=4, successor_exit=3,
         lease_unchanged=True, successor_dispatched=False)


def main():
    assert NODE and ROOT.joinpath("scripts/serial-lock-critical.mjs").is_file()
    # The harness adopts ONLY its own fixture descendants after fixture loss.
    libc = ctypes.CDLL(None, use_errno=True)
    assert libc.prctl(36, 1, 0, 0, 0) == 0
    self_identity = (os.getpid(), ticks(os.getpid()))
    with tempfile.TemporaryDirectory(prefix="host-containment-private-") as tmp:
        root = Path(tmp)
        # An actual reaped private coordinator, not a guessed absent PID.
        gone = subprocess.Popen([sys.executable, "-c", "import time;time.sleep(.1)"])
        gone_identity = (gone.pid, ticks(gone.pid))
        gone.wait(timeout=3)
        for label, owner, worker, content, old in [
            ("missing-coordinator", gone_identity, self_identity, None, False),
            ("absent-worker-pid", self_identity, gone_identity, None, False),
            ("elapsed-lease-age", self_identity, gone_identity, None, True),
            ("missing-proof", self_identity, self_identity, None, False),
            ("corrupt-proof", self_identity, self_identity, "{", False),
            ("unavailable-host-attestation", self_identity, gone_identity, None, False),
        ]:
            denied(root, label, owner, worker, content, old)

        relative = Path("/proc/self/cgroup").read_text().strip().split("::", 1)[1]
        parent = Path("/sys/fs/cgroup") / relative.lstrip("/")
        group = parent / ("private-investigation-" + uuid.uuid4().hex)
        try:
            group.mkdir()
        except OSError as error:
            emit("private-cgroup-unavailable", errno=error.errno,
                 recovery_authorized=False, positive_control="not available")
            return
        proc = None
        pidfd = None
        try:
            def join_private_group():
                (group / "cgroup.procs").write_text(str(os.getpid()))

            leaf_code = "import time;time.sleep(30)"
            worker_code = (
                "import subprocess,sys,json,time,os;"
                f"p=subprocess.Popen([sys.executable,'-c',{leaf_code!r}],"
                "start_new_session=True,stdin=subprocess.DEVNULL,"
                "stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);"
                "print(json.dumps({'leaf':p.pid,'group':os.getpgrp()}),flush=True);"
                "time.sleep(30)"
            )
            proc = subprocess.Popen([sys.executable, "-u", "-c", worker_code],
                                    preexec_fn=join_private_group,
                                    start_new_session=True, stdout=subprocess.PIPE,
                                    text=True)
            pidfd = os.pidfd_open(proc.pid)
            poller = select.poll()
            poller.register(pidfd, select.POLLIN)
            assert select.select([proc.stdout], [], [], 3)[0], "fixture not ready"
            info = json.loads(proc.stdout.readline())
            worker_identity = (proc.pid, ticks(proc.pid))
            leaf_pidfd = os.pidfd_open(info["leaf"])
            try:
                assert Path(f"/proc/{info['leaf']}/cgroup").read_text().strip().endswith(
                    "/" + group.name)
                assert os.getpgid(info["leaf"]) != info["group"]
                signal.pidfd_send_signal(pidfd, signal.SIGKILL)
                proc.wait(timeout=3)
                assert poller.poll(100), "pidfd failed to report exact worker exit"
                leaf_poller = select.poll()
                leaf_poller.register(leaf_pidfd, select.POLLIN)
                assert not leaf_poller.poll(0), "descendant unexpectedly terminated"
                assert "populated 1" in (group / "cgroup.events").read_text()
                # Empty original process group is only a diagnostic, never proof.
                members = []
                for entry in Path("/proc").iterdir():
                    if entry.name.isdigit():
                        try:
                            fields = (entry / "stat").read_text().rsplit(")", 1)[1].split()
                            if int(fields[2]) == info["group"]:
                                members.append(int(entry.name))
                        except (FileNotFoundError, ProcessLookupError):
                            pass
                assert members == [], members
                emit("pidfd-exit-with-surviving-detached-descendant",
                     original_group_empty=True, cgroup_populated=1,
                     recovery_authorized=False)
                denied(root, "surviving-descendant", gone_identity, worker_identity)
                denied(root, "empty-process-group", gone_identity, worker_identity)
                # The only cgroup write targeting work is this fresh private subtree.
                (group / "cgroup.kill").write_text("1")
                deadline = time.monotonic() + 3
                while "populated 0" not in (group / "cgroup.events").read_text():
                    assert time.monotonic() < deadline, "private cgroup cleanup uncertain"
                    time.sleep(.01)
                assert leaf_poller.poll(1000), "leaf exact pidfd did not terminate"
                os.waitpid(info["leaf"], 0)
                emit("private-cgroup-completed-cleanup", cgroup_populated=0,
                     exact_leaf_terminated=True, recovery_authorized=False,
                     reason="kernel subtree control is not historical lease attestation")
                denied(root, "empty-cgroup-without-bound-proof", gone_identity,
                       worker_identity)
            finally:
                os.close(leaf_pidfd)
        finally:
            if pidfd is not None:
                os.close(pidfd)
            # Never addresses parent/sibling groups or an input-supplied path.
            (group / "cgroup.kill").write_text("1")
            if proc:
                proc.wait(timeout=3)
                proc.stdout.close()
            deadline = time.monotonic() + 3
            while True:
                try:
                    pid, _ = os.waitpid(-1, os.WNOHANG)
                    if pid == 0:
                        assert time.monotonic() < deadline
                        time.sleep(.01)
                except ChildProcessError:
                    break
            group.rmdir()
    emit("investigation-fixtures-finished", registered_tier_run=False,
         live_recovery_performed=False)


if __name__ == "__main__":
    main()
