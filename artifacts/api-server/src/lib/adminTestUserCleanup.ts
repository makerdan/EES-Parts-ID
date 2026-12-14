import {
  db,
  usersTable,
} from "@workspace/db";
import { getDatabaseEnvironment } from "@workspace/db/runtime-data-boundary";
import { and, eq, like, or, sql } from "drizzle-orm";

import { getJestInvocationLockKey } from "../../scripts/jest-invocation-lock.cjs";

export { getJestInvocationLockKey } from "../../scripts/jest-invocation-lock.cjs";

const JEST_ADMIN_USER_PREFIX = "jest-admin-user";
const JEST_REFERENCE_ADMIN_USER_PREFIX = "jest-reference-admin";
export const JEST_ADMIN_TEST_EMAIL_SUFFIX = "@test.example";
const JEST_TEST_EMAIL_SUFFIXES = [
  JEST_ADMIN_TEST_EMAIL_SUFFIX,
  "@jest.test.example",
] as const;
export const JEST_ADMIN_STALE_AFTER_MS = 2 * 60 * 60 * 1000;

const LEGACY_ADMIN_USER_ID = /^jest-admin-user$/;
const LEGACY_WORKER_ADMIN_USER_ID =
  /^jest-admin-user-([0-9]+)-(?:[0-9]+|single)$/;
const LEGACY_REFERENCE_ADMIN_USER_ID =
  /^jest-reference-admin-([0-9]+)-(?:[0-9]+|single)$/;
const CURRENT_ADMIN_USER_ID =
  /^jest-admin-user-([a-z0-9]+-[0-9]+-[a-z0-9]+)-worker-(?:[0-9]+|single)$/;
const CURRENT_REFERENCE_ADMIN_USER_ID =
  /^jest-reference-admin-([a-z0-9]+-[0-9]+-[a-z0-9]+)-worker-(?:[0-9]+|single)$/;
const INVOCATION_ID = /^[a-z0-9]+-[0-9]+-[a-z0-9]+$/;
const INVOCATION_PROCESS_ID = /^j[a-z0-9]+-([0-9]+)-[a-z0-9]+$/;

type AdminUserCandidate = {
  clerkUserId: string;
  email: string;
  createdAt: Date;
  updatedAt: Date;
};

export type JestAdminCleanupMode = "all" | "exact" | "stale";

export type JestAdminCleanupOptions = {
  mode: JestAdminCleanupMode;
  apply?: boolean;
  invocationId?: string;
  configuredBootstrapAdminId?: string;
  now?: Date;
  staleAfterMs?: number;
};

export type JestAdminCleanupReport = {
  databaseEnvironment: "development" | "test";
  mode: JestAdminCleanupMode;
  apply: boolean;
  before: number;
  safeBefore: number;
  eligible: number;
  wouldDelete: number;
  deleted: number;
  protected: number;
  remaining: number;
};

export function createJestInvocationId(
  randomPart: string,
  pid: number,
  now = Date.now(),
): string {
  const normalizedRandomPart = randomPart.toLowerCase().replace(/[^a-z0-9]/g, "");
  const value = `j${now.toString(36)}-${pid}-${normalizedRandomPart.slice(0, 12)}`;
  if (!INVOCATION_ID.test(value)) {
    throw new Error("Generated Jest invocation id does not satisfy its safety contract.");
  }
  return value;
}

function getJestInvocationId(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const candidate = env.JEST_INVOCATION_ID;
  if (candidate && INVOCATION_ID.test(candidate)) return candidate;
  return createJestInvocationId("fallback", process.pid);
}

function jestLoginUserIdForWorker(
  prefix: string,
  workerId = process.env.JEST_WORKER_ID ?? "single",
  invocationId = getJestInvocationId(),
): string {
  if (!/^(?:[0-9]+|single)$/.test(workerId)) {
    throw new Error("Jest worker id does not satisfy its safety contract.");
  }
  if (!INVOCATION_ID.test(invocationId)) {
    throw new Error("Jest invocation id does not satisfy its safety contract.");
  }
  return `${prefix}-${invocationId}-worker-${workerId}`;
}

export function adminTestUserIdForWorker(
  workerId = process.env.JEST_WORKER_ID ?? "single",
  invocationId = getJestInvocationId(),
): string {
  return jestLoginUserIdForWorker(
    JEST_ADMIN_USER_PREFIX,
    workerId,
    invocationId,
  );
}

export function referenceAdminTestUserIdForWorker(
  workerId = process.env.JEST_WORKER_ID ?? "single",
  invocationId = getJestInvocationId(),
): string {
  return jestLoginUserIdForWorker(
    JEST_REFERENCE_ADMIN_USER_PREFIX,
    workerId,
    invocationId,
  );
}

type JestLoginIdentity =
  | { kind: "current"; invocationId: string; processId: number }
  | { kind: "legacy-worker"; processId: number }
  | { kind: "legacy-unqualified" };

function parseJestLoginIdentity(
  clerkUserId: string,
): JestLoginIdentity | undefined {
  if (LEGACY_ADMIN_USER_ID.test(clerkUserId)) {
    return { kind: "legacy-unqualified" };
  }

  const legacyWorkerMatch =
    LEGACY_WORKER_ADMIN_USER_ID.exec(clerkUserId) ??
    LEGACY_REFERENCE_ADMIN_USER_ID.exec(clerkUserId);
  if (legacyWorkerMatch) {
    return {
      kind: "legacy-worker",
      processId: Number(legacyWorkerMatch[1]),
    };
  }

  const currentMatch =
    CURRENT_ADMIN_USER_ID.exec(clerkUserId) ??
    CURRENT_REFERENCE_ADMIN_USER_ID.exec(clerkUserId);
  if (!currentMatch) return undefined;
  const processMatch = INVOCATION_PROCESS_ID.exec(currentMatch[1]!);
  if (!processMatch) return undefined;
  return {
    kind: "current",
    invocationId: currentMatch[1]!,
    processId: Number(processMatch[1]),
  };
}

function isStrictJestLoginUserId(clerkUserId: string): boolean {
  return parseJestLoginIdentity(clerkUserId) !== undefined;
}

function isInvocationProcessAlive(processId: number): boolean {
  if (!Number.isSafeInteger(processId) || processId <= 0) return true;
  try {
    process.kill(processId, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but is not signalable. Any unknown
    // failure is treated as active to avoid deleting a live invocation.
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

type CleanupQueryExecutor = Pick<typeof db, "execute">;

async function isOwnedByActiveInvocation(
  clerkUserId: string,
  queryExecutor?: CleanupQueryExecutor,
): Promise<boolean> {
  const identity = parseJestLoginIdentity(clerkUserId);
  if (!identity || identity.kind === "legacy-unqualified") return true;

  if (identity.kind === "current") {
    const checkLock = async (executor: CleanupQueryExecutor) => {
      const result = await executor.execute(sql`
        SELECT pg_try_advisory_xact_lock(
          hashtextextended(
            ${getJestInvocationLockKey(identity.invocationId)},
            0
          )
        ) AS held
      `);
      return result.rows[0]?.held === false;
    };

    const invocationLockHeld = queryExecutor
      ? await checkLock(queryExecutor)
      : await db.transaction(checkLock);
    if (invocationLockHeld) return true;
  }

  // Keep the host-local signal as a conservative fallback for wrappers that
  // predate database locks and for legacy identity formats.
  return isInvocationProcessAlive(identity.processId);
}

function belongsToInvocation(
  clerkUserId: string,
  invocationId: string | undefined,
): boolean {
  if (!invocationId) return false;
  const identity = parseJestLoginIdentity(clerkUserId);
  return (
    identity?.kind === "current" &&
    identity.invocationId === invocationId
  );
}

function isSafeCandidate(
  row: AdminUserCandidate,
  configuredBootstrapAdminId: string | undefined,
): boolean {
  return (
    row.clerkUserId !== configuredBootstrapAdminId &&
    isStrictJestLoginUserId(row.clerkUserId) &&
    JEST_TEST_EMAIL_SUFFIXES.some(
      (suffix) => row.email === `${row.clerkUserId.toLowerCase()}${suffix}`,
    )
  );
}

async function isEligible(
  row: AdminUserCandidate,
  options: JestAdminCleanupOptions,
  configuredBootstrapAdminId: string | undefined,
  queryExecutor?: CleanupQueryExecutor,
): Promise<boolean> {
  if (!isSafeCandidate(row, configuredBootstrapAdminId)) return false;

  if (options.mode === "exact") {
    return belongsToInvocation(row.clerkUserId, options.invocationId);
  }

  // Legacy identities do not encode an invocation reliably enough for
  // automatic recovery. In particular, the unqualified `jest-admin-user`
  // identity is retained even by the explicit one-time purge.
  const identity = parseJestLoginIdentity(row.clerkUserId);
  if (!identity || identity.kind === "legacy-unqualified") return false;
  if (await isOwnedByActiveInvocation(row.clerkUserId, queryExecutor)) {
    return false;
  }

  if (options.mode === "all") return true;

  if (identity.kind !== "current") return false;
  const staleAfterMs = options.staleAfterMs ?? JEST_ADMIN_STALE_AFTER_MS;
  if (!Number.isFinite(staleAfterMs) || staleAfterMs <= 0) {
    throw new Error("staleAfterMs must be a positive finite number.");
  }
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - staleAfterMs);
  return row.updatedAt < cutoff;
}

async function selectCandidates(): Promise<Array<AdminUserCandidate>> {
  return db
    .select({
      clerkUserId: usersTable.clerkUserId,
      email: usersTable.email,
      createdAt: usersTable.createdAt,
      updatedAt: usersTable.updatedAt,
    })
    .from(usersTable)
    .where(
      or(
        like(usersTable.clerkUserId, `${JEST_ADMIN_USER_PREFIX}%`),
        like(usersTable.clerkUserId, `${JEST_REFERENCE_ADMIN_USER_PREFIX}%`),
      ),
    );
}

async function deleteIfStillEligible(
  clerkUserId: string,
  options: JestAdminCleanupOptions,
  configuredBootstrapAdminId: string | undefined,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        clerkUserId: usersTable.clerkUserId,
        email: usersTable.email,
        createdAt: usersTable.createdAt,
        updatedAt: usersTable.updatedAt,
      })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, clerkUserId))
      .limit(1)
      .for("update");
    if (
      !current ||
      !(await isEligible(current, options, configuredBootstrapAdminId, tx))
    ) {
      return false;
    }

    const deletedRows = await tx
      .delete(usersTable)
      .where(
        and(
          eq(usersTable.clerkUserId, current.clerkUserId),
          eq(usersTable.email, current.email),
        ),
      )
      .returning({ clerkUserId: usersTable.clerkUserId });
    return deletedRows.length > 0;
  });
}

/**
 * Delete only verified synthetic Jest login identities with matching test
 * email addresses. `all` is reserved for an explicit purge; wrappers use
 * `exact` and `stale`. Legacy identities without a verifiable invocation stay
 * protected from recovery.
 */
export async function cleanupJestAdminUsers(
  options: JestAdminCleanupOptions,
): Promise<JestAdminCleanupReport> {
  const databaseEnvironment = getDatabaseEnvironment();
  if (databaseEnvironment === "production") {
    throw new Error(
      "Jest admin cleanup refuses DATABASE_ENV=production.",
    );
  }

  if (options.mode === "exact" && !options.invocationId) {
    throw new Error("Exact Jest admin cleanup requires an invocation id.");
  }

  const configuredBootstrapAdminId =
    options.configuredBootstrapAdminId ?? process.env.ADMIN_CLERK_USER_ID;
  const beforeRows = await selectCandidates();
  const safeRows = beforeRows.filter((row) =>
    isSafeCandidate(row, configuredBootstrapAdminId),
  );
  const eligibleRows: Array<AdminUserCandidate> = [];
  for (const row of beforeRows) {
    if (await isEligible(row, options, configuredBootstrapAdminId)) {
      eligibleRows.push(row);
    }
  }
  let deleted = 0;
  if (options.apply) {
    for (const row of eligibleRows) {
      if (
        await deleteIfStillEligible(
          row.clerkUserId,
          options,
          configuredBootstrapAdminId,
        )
      ) {
        deleted += 1;
      }
    }
  }

  const remaining = (await selectCandidates()).length;
  return {
    databaseEnvironment,
    mode: options.mode,
    apply: Boolean(options.apply),
    before: beforeRows.length,
    safeBefore: safeRows.length,
    eligible: eligibleRows.length,
    wouldDelete: eligibleRows.length,
    deleted,
    protected:
      beforeRows.length - (options.apply ? deleted : eligibleRows.length),
    remaining,
  };
}

export function formatJestAdminCleanupReport(
  report: JestAdminCleanupReport,
): string {
  return [
    `Jest login cleanup (${report.databaseEnvironment}, ${report.mode}, ${report.apply ? "apply" : "dry-run"})`,
    `before=${report.before} eligible=${report.eligible} safe=${report.safeBefore} wouldDelete=${report.wouldDelete} deleted=${report.deleted} protected=${report.protected} remaining=${report.remaining}`,
  ].join("\n");
}