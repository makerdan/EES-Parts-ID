#!/usr/bin/env python3
"""Linux subreaper for cooperative local validation, not a hostile-code sandbox.

The command cannot run until its caller publishes the go barrier. ECHILD,
not a process-group probe, is the final proof that all descendants are reaped.
Missing/unfinished state must retain the caller's exclusion.
"""
import ctypes
import json
import os
import signal
import subprocess
import sys
import time

state, owner, owner_ticks, budget, grace, *command = sys.argv[1:]
owner, budget, grace = int(owner), int(budget) / 1000, int(grace) / 1000
started = time.monotonic()
stopping = False
stop_deadline = None
work_deadline = None
term_signalled = set()
terminal_record = None
os.umask(0o077)


def atomic_record(path, record):
    temporary = path + ".tmp"
    with open(temporary, "w") as stream:
        json.dump(record, stream)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, path)
    directory = os.open(os.path.dirname(path), os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def publish(phase, code=None):
    global terminal_record
    record = {**identity, "phase": phase, "code": code}
    if phase == "finished":
        # No terminal publication until a separate ECHILD record and its
        # directory entry are durable. A storage failure cannot turn a
        # visible-but-unsynced candidate into authorization for recovery.
        if not reap():
            raise RuntimeError("terminal publication without kernel reaping")
        if not nested_finalized():
            raise RuntimeError("nested finalization unconfirmed")
        # A retry must finish the original terminal publication, not overwrite
        # an already durable reaping record with the error-handler's exit code.
        if terminal_record is None:
            terminal_record = {**record, "reaped": True}
        record = terminal_record
        # Enrollment publication can itself have failed before registration.
        # Complete it before ancestors are allowed to consume terminal proof.
        if enrollment:
            atomic_record(enrollment, {**identity, "state": state})
        record["reaped"] = True
        atomic_record(os.path.join(os.path.dirname(state), "reaped.json"),
                      {**record, "phase": "reaped"})
    atomic_record(state, record)


def stat(pid):
    try:
        with open("/proc/%s/stat" % pid) as stream:
            fields = stream.read().rsplit(")", 1)[1].split()
        return fields[0], int(fields[1]), fields[19]
    except (FileNotFoundError, ProcessLookupError):
        return None


def diagnostic(message):
    # The wrapper owns the read end. Its death must never make logging abort
    # the independent watchdog before cleanup/finalization.
    try:
        os.write(2, ("owned-worker: " + message + "\n").encode())
    except OSError:
        pass


def owner_alive():
    entry = stat(owner)
    return entry is not None and entry[0] != "Z" and entry[2] == owner_ticks


def lease_alive():
    # Only an acquiring serial wrapper supplies this private binding; standalone
    # harness steps rely on their owning supervisor instead.
    path = os.environ.get("OWNED_WORKER_LEASE")
    if not path:
        return True
    try:
        with open(path) as stream:
            lines = stream.read().splitlines()
        age = time.time() - os.stat(path).st_mtime
        return lines[4] == os.environ["OWNED_WORKER_TOKEN"] and age < float(
            os.environ["OWNED_WORKER_STALE_MS"]) / 1000
    except (OSError, IndexError, KeyError, ValueError):
        return False


def descendants():
    entries = {}
    for name in os.listdir("/proc"):
        if name.isdigit():
            entry = stat(name)
            if entry:
                entries[int(name)] = entry
    owned = {os.getpid()}
    while True:
        found = {pid for pid, entry in entries.items() if entry[1] in owned}
        if found.issubset(owned):
            break
        owned.update(found)
    owned.remove(os.getpid())
    return {pid: entries[pid] for pid in owned}


def reap():
    """True only when the kernel confirms there are no children."""
    global child_code
    while True:
        try:
            pid, status = os.waitpid(-1, os.WNOHANG)
            if pid == 0:
                return False
            if pid == child_pid:
                child_code = os.waitstatus_to_exitcode(status)
        except ChildProcessError:
            return True


def request_stop(_signal, _frame):
    global stopping
    stopping = True


def coordinated_stop():
    """Only the owning ancestor writes this private, incarnation-bound request."""
    global stopping, stop_deadline, work_deadline
    try:
        with open(state + ".owner-stop") as stream:
            recovery = json.load(stream)
        keys = ("pid", "startTicks", "ownerPid", "ownerStartTicks", "leaseFile",
                "leaseToken", "bootId", "pidNamespace", "mountNamespace")
        if recovery.get("version") != 1 or any(
                recovery.get(key) != identity.get(key) for key in keys):
            raise RuntimeError("invalid owner recovery stop identity")
        stopping = True
    except FileNotFoundError:
        pass
    try:
        with open(state + ".stop") as stream:
            request = json.load(stream)
    except FileNotFoundError:
        return
    if request["ownerPid"] != owner or request["ownerStartTicks"] != owner_ticks:
        raise RuntimeError("invalid nested shutdown identity")
    stopping = True
    stop_deadline = min(stop_deadline or float("inf"), request["finishBy"])
    work_deadline = min(work_deadline or float("inf"), request["killBy"])


def nested_boundaries(tree):
    """Registered callers, not arbitrary signal-exempt workload processes.

    Select outermost live callers. Their whole tree includes release helpers;
    cancelling those separately would destroy the very finalization we await.
    Dead callers leave their independent supervisor as the boundary root.
    """
    directory = state + ".children"
    try:
        names = os.listdir(directory)
    except FileNotFoundError:
        return []
    boundaries = []
    for name in names:
        if not name.endswith(".json"):
            continue
        with open(os.path.join(directory, name)) as stream:
            record = json.load(stream)
        caller = stat(record["ownerPid"])
        root = None
        if (caller and caller[0] != "Z" and caller[2] == record["ownerStartTicks"]
                and record["ownerPid"] in tree):
            root = record["ownerPid"]
        elif record.get("pid") in tree:
            worker = tree[record["pid"]]
            if worker[2] == record["startTicks"]:
                root = record["pid"]
        if root is not None:
            boundaries.append((root, record))
    roots = {root for root, _ in boundaries}
    selected = []
    for root, record in boundaries:
        ancestor = tree[root][1]
        while ancestor in tree and ancestor not in roots:
            ancestor = tree[ancestor][1]
        if ancestor not in roots:
            selected.append((root, record))
    return selected


def signal_work(sig, kill_by, finish_by):
    tree = descendants()  # discovery errors retain exclusion
    boundaries = nested_boundaries(tree)
    protected = {root for root, _ in boundaries}
    publication_errors = []
    for _, record in boundaries:
        try:
            atomic_record(record["state"] + ".stop", {
                "ownerPid": record["ownerPid"],
                "ownerStartTicks": record["ownerStartTicks"],
                "killBy": kill_by, "finishBy": finish_by - 0.25,
            })
        except OSError as error:
            # A failed request does NOT make this publisher/caller safe to
            # signal directly. Keep its whole subtree protected, but attempt
            # every independent request and owned-work signal before failing.
            publication_errors.append(error)
    while True:
        children = {pid for pid, entry in tree.items() if entry[1] in protected}
        if children.issubset(protected):
            break
        protected.update(children)
    for pid, entry in tree.items():
        if pid not in protected:
            current = stat(pid)
            if current is not None and current[2] == entry[2]:
                try:
                    incarnation = (pid, entry[2])
                    # A nested request can arrive after its inherited killBy.
                    # Never skip TERM for a newly observed workload incarnation.
                    # This does not reset killBy/finishBy or add another grace:
                    # the next cleanup pass can escalate within the same bound.
                    delivered = (signal.SIGTERM if sig == signal.SIGKILL
                                 and incarnation not in term_signalled else sig)
                    os.kill(pid, delivered)
                    if delivered == signal.SIGTERM:
                        term_signalled.add(incarnation)
                except ProcessLookupError:
                    pass
    if publication_errors:
        # Reuse the existing finite exception cleanup/retry path and failure
        # outcome. Never publish success just because other work was reaped.
        raise publication_errors[0]
    return bool(boundaries)


def nested_finalized():
    """Ancestor ECHILD cannot substitute for an inner publisher's proof."""
    directory = state + ".children"
    try:
        names = os.listdir(directory)
    except FileNotFoundError:
        return True
    for name in names:
        if not name.endswith(".json"):
            continue
        with open(os.path.join(directory, name)) as stream:
            record = json.load(stream)
        with open(record["state"]) as stream:
            finished = json.load(stream)
        with open(os.path.join(os.path.dirname(record["state"]), "reaped.json")) as stream:
            reaped = json.load(stream)
        if (finished.get("version") != 1 or finished.get("proofVersion") != 1
                or finished.get("phase") != "finished" or finished.get("reaped") is not True
                or type(finished.get("code")) is not int or not 0 <= finished["code"] <= 255
                or reaped != {**finished, "phase": "reaped"}
                or any(finished.get(key) != record.get(key) for key in identity)):
            return False
    return True


for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
    signal.signal(sig, request_stop)

libc = ctypes.CDLL(None, use_errno=True)
if libc.prctl(36, 1, 0, 0, 0) != 0:  # PR_SET_CHILD_SUBREAPER
    raise OSError(ctypes.get_errno(), "subreaper unavailable; no work dispatched")

child_pid = None
child_code = None
identity = {
    "version": 1, "proofVersion": 1, "pid": os.getpid(),
    "startTicks": stat(os.getpid())[2],
    "ownerPid": owner, "ownerStartTicks": owner_ticks,
    "leaseFile": os.environ.get("OWNED_WORKER_PROOF_LEASE"),
    "leaseToken": os.environ.get("OWNED_WORKER_PROOF_TOKEN"),
    "pidNamespace": os.readlink("/proc/self/ns/pid"),
    "mountNamespace": os.readlink("/proc/self/ns/mnt"),
}
with open("/proc/sys/kernel/random/boot_id") as stream:
    identity["bootId"] = stream.read().strip()
code = None
cleanup_at = None
enrollment = None
try:
    enrollment = os.environ.get("OWNED_WORKER_ENROLLMENT")
    if enrollment:
        atomic_record(enrollment, {**identity, "state": state})
    publish("registered")
    # No executable work before registration. An interrupted attach cannot
    # escape: owner loss or the finite handshake deadline abandons dispatch.
    while not os.path.exists(state + ".go"):
        coordinated_stop()
        if stopping or not owner_alive() or time.monotonic() - started >= min(budget, 10):
            publish("finished", 1)
            sys.exit(1)
        time.sleep(0.01)
    if stopping or not owner_alive() or time.monotonic() - started >= budget:
        publish("finished", 124)
        sys.exit(124)
    coordinated_stop()
    if stopping:
        publish("finished", 1)
        sys.exit(1)
    command_env = {**os.environ, "OWNED_WORKER_PARENT_STATE": state}
    try:
        child = subprocess.Popen(command, stdin=subprocess.DEVNULL, env=command_env)
    except (FileNotFoundError, PermissionError) as error:
        # Popen has already waited for its failed exec child. Only ECHILD plus
        # durable publication authorizes release; storage/discovery faults still
        # take the uncertain exception path below.
        diagnostic(type(error).__name__ + ": " + str(error))
        publish("finished", 127 if isinstance(error, FileNotFoundError) else 126)
        sys.exit(127 if isinstance(error, FileNotFoundError) else 126)
    child_pid = child.pid
    publish("running")
    while True:
        coordinated_stop()
        empty = reap()
        now = time.monotonic()
        if cleanup_at is None:
            reason = None
            if stopping:
                reason = "cancellation"
                code = 1
            elif not owner_alive():
                reason = "owner-lost"
                code = 1
            elif not lease_alive():
                reason = "lease-lost"
                code = 1
            elif now - started >= budget:
                reason = "execution-deadline"
                code = 124
            elif child_code is not None:
                reason = "command-exit"
                code = max(0, child_code) if child_code >= 0 else 1
                if not empty:
                    reason = "surviving-descendants"
                    code = code or 1  # normal-exit survivors are a failure
            if code is not None:
                if code and reason != "command-exit":
                    diagnostic("cleanup reason=" + reason)
                cleanup_at = now
                publish("cleaning", code)
        if empty:
            if not nested_finalized():
                raise RuntimeError("nested finalization unconfirmed")
            publish("finished", code if code is not None else 1)
            sys.exit(code if code is not None else 1)
        if cleanup_at is not None:
            # Every worker may need durable publication and kernel reaping,
            # not only workers with registered nested callers. Use the existing
            # wrapper's 10s drain allowance, reserving 1s for exit observation.
            # TERM/KILL timing and inherited parent deadlines are unchanged.
            finish_by = cleanup_at + 2 * grace + 9
            if stop_deadline is not None:
                finish_by = min(finish_by, stop_deadline)
            kill_by = min(cleanup_at + grace, work_deadline or float("inf"))
            if now >= finish_by:
                publish("uncertain", 4)
                sys.exit(4)
            sig = signal.SIGKILL if now >= kill_by else signal.SIGTERM
            signal_work(sig, kill_by, finish_by)
        time.sleep(0.01)
except Exception as error:
    diagnostic(type(error).__name__ + ": " + str(error))
    # Keep the original publisher alive for cleanup AND proof publication.
    # Preserve the existing exception-path bound (two grace intervals), capped
    # by any already-started normal/inherited finalizer deadline.
    failed_at = time.monotonic()
    deadline = failed_at + 2 * grace
    if cleanup_at is not None:
        deadline = min(deadline, cleanup_at + 2 * grace + 9)
    cleanup_at = cleanup_at if cleanup_at is not None else failed_at
    kill_by = min(cleanup_at + grace, work_deadline or float("inf"))
    last_error = str(error)
    while time.monotonic() < min(deadline, stop_deadline or float("inf")):
        # A malformed stop request must not prevent owned-child cleanup.
        try:
            coordinated_stop()
        except Exception:
            pass
        finish_by = min(deadline, stop_deadline or float("inf"))
        kill_by = min(kill_by, work_deadline or float("inf"))
        try:
            if reap():
                # publish rechecks ECHILD and nested identities. Storage or
                # nested-proof failure leaves exclusion intact and is retried.
                publish("finished", code if code else 4)
                break
            sig = signal.SIGKILL if time.monotonic() >= kill_by else signal.SIGTERM
            signal_work(sig, kill_by, finish_by)
        except Exception as cleanup_error:
            if str(cleanup_error) != last_error:
                diagnostic(type(cleanup_error).__name__ + ": " + str(cleanup_error))
                last_error = str(cleanup_error)
        time.sleep(0.01)
    sys.exit(4)
