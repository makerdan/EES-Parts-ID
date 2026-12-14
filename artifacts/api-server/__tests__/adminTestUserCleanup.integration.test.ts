import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";

import { db, usersTable } from "@workspace/db";
import { eq, inArray, sql } from "drizzle-orm";

import {
  adminTestUserIdForWorker,
  cleanupJestAdminUsers,
  createJestInvocationId,
  formatJestAdminCleanupReport,
  getJestInvocationLockKey,
  JEST_ADMIN_STALE_AFTER_MS,
  JEST_ADMIN_TEST_EMAIL_SUFFIX,
  referenceAdminTestUserIdForWorker,
} from "../src/lib/adminTestUserCleanup";

const { Client } = pg;
const NOW = new Date("2026-09-23T12:00:00.000Z");
const OLD = new Date("2026-09-23T08:00:00.000Z");
const RECENT = new Date("2026-09-23T11:59:00.000Z");
const INTERRUPTED_AT = OLD;
const ACTIVE_AT_RECOVERY = new Date("2026-09-23T09:59:00.000Z");
const BEFORE_STALE_CUTOFF = new Date(
  INTERRUPTED_AT.getTime() + JEST_ADMIN_STALE_AFTER_MS - 1,
);
const AFTER_STALE_CUTOFF = new Date(
  INTERRUPTED_AT.getTime() + JEST_ADMIN_STALE_AFTER_MS + 1,
);
const invocationA =
  process.env.JEST_INVOCATION_ID ??
  createJestInvocationId("cleanup-a", process.pid, NOW.getTime());
const invocationB = createJestInvocationId(
  "cleanup-b",
  process.pid,
  NOW.getTime(),
);
const invocationC = createJestInvocationId(
  "cleanup-c",
  2_000_000_000 + process.pid,
  NOW.getTime(),
);
const ownedId = adminTestUserIdForWorker("1", invocationA);
const concurrentId = adminTestUserIdForWorker("2", invocationB);
const staleId = adminTestUserIdForWorker("3", invocationC);
const configuredId = adminTestUserIdForWorker("9", invocationA);
const interruptedId = adminTestUserIdForWorker("4", invocationC);
const referenceOwnedId = referenceAdminTestUserIdForWorker("1", invocationA);
const activeReferenceId = referenceAdminTestUserIdForWorker("2", invocationB);
const legacyReferenceId =
  `jest-reference-admin-${2_000_000_000 + process.pid}-6`;
const referenceEmailConventionId = referenceAdminTestUserIdForWorker(
  "3",
  invocationC,
);
const malformedReferenceId =
  `jest-reference-admin-${invocationA}-not-a-run`;
const mismatchedReferenceEmailId = referenceAdminTestUserIdForWorker(
  "12",
  invocationA,
);
const legacyId = "jest-admin-user";
const malformedId = `jest-admin-user-${invocationA}-not-a-run`;
const mismatchedEmailId = adminTestUserIdForWorker("10", invocationA);
const realAccountId = `user_admin_cleanup_real_${process.pid}`;
const startupRecoveryInvocationId =
  `jcrashrecovery-${2_000_000_000 + process.pid}-startup`;
const startupActiveInvocationId = `jcurrentrun-${process.pid}-active`;
const startupBootstrapInvocationId = `jbootstrap-${2_000_000_000 + process.pid}-configured`;
const startupStaleId = adminTestUserIdForWorker(
  "single",
  startupRecoveryInvocationId,
);
const startupActiveId = adminTestUserIdForWorker(
  "single",
  startupActiveInvocationId,
);
const startupBootstrapId = adminTestUserIdForWorker(
  "single",
  startupBootstrapInvocationId,
);
const startupRealAccountId = `user_jest_admin_startup_real_${process.pid}`;
const remoteActiveInvocationId = createJestInvocationId(
  "remote-active",
  2_000_000_000 + process.pid,
  NOW.getTime(),
);
const remoteActiveId = adminTestUserIdForWorker(
  "5",
  remoteActiveInvocationId,
);
const seededIds = [
  ownedId,
  concurrentId,
  staleId,
  configuredId,
  interruptedId,
  referenceOwnedId,
  activeReferenceId,
  legacyReferenceId,
  referenceEmailConventionId,
  malformedReferenceId,
  mismatchedReferenceEmailId,
  legacyId,
  malformedId,
  mismatchedEmailId,
  realAccountId,
  startupStaleId,
  startupActiveId,
  startupBootstrapId,
  startupRealAccountId,
  remoteActiveId,
];
let originalLegacyRow: typeof usersTable.$inferSelect | undefined;
let originalLegacyRowCaptured = false;

function testEmail(clerkUserId: string): string {
  return `${clerkUserId}${JEST_ADMIN_TEST_EMAIL_SUFFIX}`;
}

async function seedRows(): Promise<void> {
  await db
    .delete(usersTable)
    .where(eq(usersTable.clerkUserId, ownedId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, concurrentId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, staleId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, configuredId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, interruptedId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, referenceOwnedId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, activeReferenceId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, legacyReferenceId));
  await db.delete(usersTable)
    .where(eq(usersTable.clerkUserId, referenceEmailConventionId));
  await db.delete(usersTable)
    .where(eq(usersTable.clerkUserId, malformedReferenceId));
  await db.delete(usersTable)
    .where(eq(usersTable.clerkUserId, mismatchedReferenceEmailId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, legacyId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, malformedId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, mismatchedEmailId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, realAccountId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, startupStaleId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, startupActiveId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, startupBootstrapId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, startupRealAccountId));
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, remoteActiveId));

  await db.insert(usersTable).values([
    {
      clerkUserId: ownedId,
      email: testEmail(ownedId),
      status: "approved",
      role: "admin",
      createdAt: RECENT,
      updatedAt: RECENT,
    },
    {
      clerkUserId: concurrentId,
      email: testEmail(concurrentId),
      status: "approved",
      role: "admin",
      createdAt: RECENT,
      updatedAt: RECENT,
    },
    {
      clerkUserId: staleId,
      email: testEmail(staleId),
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    },
    {
      clerkUserId: interruptedId,
      email: testEmail(interruptedId),
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    },
    {
      clerkUserId: referenceOwnedId,
      email: testEmail(referenceOwnedId),
      status: "approved",
      role: "admin",
      createdAt: RECENT,
      updatedAt: RECENT,
    },
    {
      clerkUserId: activeReferenceId,
      email: testEmail(activeReferenceId),
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    },
    {
      clerkUserId: legacyReferenceId,
      email: testEmail(legacyReferenceId),
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    },
    {
      clerkUserId: referenceEmailConventionId,
      email: `${referenceEmailConventionId.toLowerCase()}@jest.test.example`,
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    },
    {
      clerkUserId: malformedReferenceId,
      email: testEmail(malformedReferenceId),
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    },
    {
      clerkUserId: mismatchedReferenceEmailId,
      email: "mismatched.reference@example.com",
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    },
    {
      clerkUserId: configuredId,
      email: testEmail(configuredId),
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    },
    {
      clerkUserId: legacyId,
      email: testEmail(legacyId),
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    },
    {
      clerkUserId: malformedId,
      email: testEmail(malformedId),
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    },
    {
      clerkUserId: mismatchedEmailId,
      email: "mismatched.person@example.com",
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    },
    {
      clerkUserId: realAccountId,
      email: "real.person@example.com",
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    },
  ]);
}

async function seedStartupRecoveryRows(): Promise<void> {
  const interruptedAt = new Date("2020-01-01T00:00:00.000Z");
  const activeAt = new Date();
  const rows = [
    {
      clerkUserId: startupStaleId,
      email: testEmail(startupStaleId),
      updatedAt: interruptedAt,
    },
    {
      clerkUserId: startupActiveId,
      email: testEmail(startupActiveId),
      updatedAt: activeAt,
    },
    {
      clerkUserId: startupBootstrapId,
      email: testEmail(startupBootstrapId),
      updatedAt: interruptedAt,
    },
    {
      clerkUserId: startupRealAccountId,
      email: "real.startup@example.com",
      updatedAt: interruptedAt,
    },
  ];

  await db.insert(usersTable).values(
    rows.map(({ clerkUserId, email, updatedAt }) => ({
      clerkUserId,
      email,
      status: "approved" as const,
      role: "admin" as const,
      createdAt: updatedAt,
      updatedAt,
    })),
  );
}

beforeAll(async () => {
  const [legacyRow] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.clerkUserId, legacyId))
    .limit(1);
  originalLegacyRow = legacyRow;
  originalLegacyRowCaptured = true;
});

beforeEach(async () => {
  await seedRows();
});

afterAll(async () => {
  if (!originalLegacyRowCaptured) return;
  for (const clerkUserId of seededIds.filter((id) => id !== legacyId)) {
    await db.delete(usersTable).where(eq(usersTable.clerkUserId, clerkUserId));
  }
  await db.delete(usersTable).where(eq(usersTable.clerkUserId, legacyId));
  if (originalLegacyRow) {
    await db.insert(usersTable).values(originalLegacyRow);
  }
});

describe("Jest admin cleanup", () => {
  it("supports the explicit all-safe purge while preserving protected lookalikes", async () => {
    const report = await cleanupJestAdminUsers({
      mode: "all",
      configuredBootstrapAdminId: configuredId,
      apply: true,
      now: NOW,
    });

    expect(report.wouldDelete).toBeGreaterThanOrEqual(4);
    expect(report.deleted).toBe(report.wouldDelete);

    const protectedRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, malformedId));
    expect(protectedRows).toEqual([{ clerkUserId: malformedId }]);

    const realAccountRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, realAccountId));
    expect(realAccountRows).toEqual([{ clerkUserId: realAccountId }]);

    const unqualifiedLegacyRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, legacyId));
    expect(unqualifiedLegacyRows).toEqual([{ clerkUserId: legacyId }]);

    const activeReferenceRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, activeReferenceId));
    expect(activeReferenceRows).toEqual([{ clerkUserId: activeReferenceId }]);

    const malformedReferenceRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, malformedReferenceId));
    const mismatchedReferenceRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, mismatchedReferenceEmailId));
    expect(malformedReferenceRows).toEqual([
      { clerkUserId: malformedReferenceId },
    ]);
    expect(mismatchedReferenceRows).toEqual([
      { clerkUserId: mismatchedReferenceEmailId },
    ]);
  });

  it("deletes only the exact current invocation and is idempotent", async () => {
    const preview = await cleanupJestAdminUsers({
      mode: "exact",
      invocationId: invocationA,
      configuredBootstrapAdminId: configuredId,
      now: NOW,
    });

    expect(preview.apply).toBe(false);
    expect(preview.wouldDelete).toBe(2);
    expect(preview.deleted).toBe(0);
    expect(preview.protected).toBe(preview.before - 2);
    expect(formatJestAdminCleanupReport(preview)).toContain(
      `before=${preview.before} eligible=2`,
    );
    expect(formatJestAdminCleanupReport(preview)).toContain(
      "deleted=0 protected=",
    );
    expect(formatJestAdminCleanupReport(preview)).toContain("remaining=");

    const beforeApply = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(inArray(usersTable.clerkUserId, [ownedId, referenceOwnedId]));
    expect(beforeApply.map(({ clerkUserId }) => clerkUserId).sort()).toEqual(
      [ownedId, referenceOwnedId].sort(),
    );

    const applied = await cleanupJestAdminUsers({
      mode: "exact",
      invocationId: invocationA,
      configuredBootstrapAdminId: configuredId,
      apply: true,
      now: NOW,
    });
    expect(applied.deleted).toBe(2);
    expect(applied.remaining).toBe(applied.before - applied.deleted);

    const rerun = await cleanupJestAdminUsers({
      mode: "exact",
      invocationId: invocationA,
      configuredBootstrapAdminId: configuredId,
      apply: true,
      now: NOW,
    });
    expect(rerun.deleted).toBe(0);
    expect(rerun.remaining).toBe(applied.remaining);

    const concurrent = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, concurrentId));
    expect(concurrent).toEqual([{ clerkUserId: concurrentId }]);

    const owned = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, ownedId));
    expect(owned).toEqual([]);

    const referenceOwned = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, referenceOwnedId));
    expect(referenceOwned).toEqual([]);
  });

  it("rechecks email eligibility under the deletion lock", async () => {
    const raceInvocationId = createJestInvocationId(
      "eligibility-change",
      2_000_000_000 + process.pid,
      NOW.getTime(),
    );
    const raceId = adminTestUserIdForWorker("11", raceInvocationId);
    await db.insert(usersTable).values({
      clerkUserId: raceId,
      email: testEmail(raceId),
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    });

    const actualTransaction = db.transaction.bind(db);
    const transactionSpy = jest
      .spyOn(db, "transaction")
      .mockImplementation((callback) =>
        actualTransaction(async (tx) => {
          // Simulate the row becoming a real/protected identity after the
          // cleanup's initial candidate snapshot but before its locked recheck.
          await tx
            .update(usersTable)
            .set({ email: "protected.account@example.com" })
            .where(eq(usersTable.clerkUserId, raceId));
          return callback(tx);
        }),
      );

    try {
      const report = await cleanupJestAdminUsers({
        mode: "exact",
        invocationId: raceInvocationId,
        apply: true,
        now: NOW,
      });
      expect(report.eligible).toBe(1);
      expect(report.deleted).toBe(0);
      expect(report.protected).toBe(report.before);

      const [retained] = await db
        .select({
          clerkUserId: usersTable.clerkUserId,
          email: usersTable.email,
        })
        .from(usersTable)
        .where(eq(usersTable.clerkUserId, raceId));
      expect(retained).toEqual({
        clerkUserId: raceId,
        email: "protected.account@example.com",
      });
    } finally {
      transactionSpy.mockRestore();
      await db.delete(usersTable).where(eq(usersTable.clerkUserId, raceId));
    }
  });

  it("recovers stale rows without deleting active, configured, malformed, or real users", async () => {
    await db
      .update(usersTable)
      .set({ updatedAt: OLD })
      .where(inArray(usersTable.clerkUserId, [concurrentId, activeReferenceId]));

    const report = await cleanupJestAdminUsers({
      mode: "stale",
      configuredBootstrapAdminId: configuredId,
      apply: true,
      now: NOW,
      staleAfterMs: 60 * 60 * 1000,
    });

    expect(report.wouldDelete).toBeGreaterThanOrEqual(3);
    expect(report.deleted).toBe(report.wouldDelete);
    expect(report.remaining).toBe(report.before - report.deleted);

    const protectedRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(inArray(usersTable.clerkUserId, [concurrentId, activeReferenceId]));
    expect(protectedRows.map(({ clerkUserId }) => clerkUserId).sort()).toEqual(
      [concurrentId, activeReferenceId].sort(),
    );

    const configuredRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, configuredId));
    expect(configuredRows).toEqual([{ clerkUserId: configuredId }]);

    const staleRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, staleId));
    const legacyRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, legacyId));
    const legacyReferenceRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, legacyReferenceId));
    const referenceConventionRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, referenceEmailConventionId));
    expect(staleRows).toEqual([]);
    expect(referenceConventionRows).toEqual([]);
    expect(legacyRows).toEqual([{ clerkUserId: legacyId }]);
    expect(legacyReferenceRows).toEqual([
      { clerkUserId: legacyReferenceId },
    ]);
  });

  it("refuses production before querying or deleting candidate users", async () => {
    const originalEnvironment = process.env.DATABASE_ENV;
    process.env.DATABASE_ENV = "production";
    try {
      await expect(
        cleanupJestAdminUsers({ mode: "all", apply: true }),
      ).rejects.toThrow("refuses DATABASE_ENV=production");
    } finally {
      if (originalEnvironment === undefined) delete process.env.DATABASE_ENV;
      else process.env.DATABASE_ENV = originalEnvironment;
    }

    const protectedRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, staleId));
    expect(protectedRows).toEqual([{ clerkUserId: staleId }]);
  });

  it("recovers an interrupted worker only after the stale safety grace period", async () => {
    await db.delete(usersTable).where(eq(usersTable.clerkUserId, interruptedId));
    await db.insert(usersTable).values({
      clerkUserId: interruptedId,
      email: testEmail(interruptedId),
      status: "approved",
      role: "admin",
      createdAt: INTERRUPTED_AT,
      updatedAt: INTERRUPTED_AT,
    });
    await db
      .update(usersTable)
      .set({ updatedAt: ACTIVE_AT_RECOVERY })
      .where(eq(usersTable.clerkUserId, concurrentId));

    // This row represents a worker that exited without its afterAll hook.
    // Before the grace period expires, the next invocation must leave it alone.
    const beforeGrace = await cleanupJestAdminUsers({
      mode: "stale",
      configuredBootstrapAdminId: configuredId,
      apply: true,
      now: BEFORE_STALE_CUTOFF,
    });
    expect(beforeGrace.deleted).toBe(0);

    const interruptedBeforeRecovery = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, interruptedId));
    expect(interruptedBeforeRecovery).toEqual([{ clerkUserId: interruptedId }]);

    const afterGrace = await cleanupJestAdminUsers({
      mode: "stale",
      configuredBootstrapAdminId: configuredId,
      apply: true,
      now: AFTER_STALE_CUTOFF,
    });
    expect(afterGrace.deleted).toBeGreaterThanOrEqual(1);

    const remainingProtectedIds = [
      concurrentId,
      configuredId,
      realAccountId,
    ];
    const remainingProtected = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(inArray(usersTable.clerkUserId, remainingProtectedIds));
    expect(remainingProtected.map((row) => row.clerkUserId).sort()).toEqual(
      [...remainingProtectedIds].sort(),
    );

    const recovered = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(eq(usersTable.clerkUserId, interruptedId));
    expect(recovered).toEqual([]);

  });

  it("protects a live remote invocation and recovers it after its database session ends", async () => {
    await db.insert(usersTable).values({
      clerkUserId: remoteActiveId,
      email: testEmail(remoteActiveId),
      status: "approved",
      role: "admin",
      createdAt: OLD,
      updatedAt: OLD,
    });

    const remoteSession = new Client({
      connectionString: process.env.DATABASE_URL,
    });
    await remoteSession.connect();
    try {
      await remoteSession.query(
        "SELECT pg_advisory_lock(hashtextextended($1, 0))",
        [getJestInvocationLockKey(remoteActiveInvocationId)],
      );

      const whileLive = await cleanupJestAdminUsers({
        mode: "stale",
        apply: true,
        now: NOW,
      });
      expect(whileLive.deleted).toBeGreaterThan(0);
      const retainedWhileLive = await db
        .select({ clerkUserId: usersTable.clerkUserId })
        .from(usersTable)
        .where(eq(usersTable.clerkUserId, remoteActiveId));
      expect(retainedWhileLive).toEqual([{ clerkUserId: remoteActiveId }]);

      await remoteSession.query(
        "SELECT pg_advisory_unlock(hashtextextended($1, 0))",
        [getJestInvocationLockKey(remoteActiveInvocationId)],
      );

      const afterSessionEnds = await cleanupJestAdminUsers({
        mode: "stale",
        apply: true,
        now: NOW,
      });
      expect(afterSessionEnds.deleted).toBeGreaterThanOrEqual(1);

      const recovered = await db
        .select({ clerkUserId: usersTable.clerkUserId })
        .from(usersTable)
        .where(eq(usersTable.clerkUserId, remoteActiveId));
      expect(recovered).toEqual([]);
    } finally {
      await remoteSession.end();
    }
  });

  it("sweeps an interrupted worker before the next wrapper-launched Jest suite", async () => {
    await seedStartupRecoveryRows();
    await db
      .update(usersTable)
      .set({ updatedAt: new Date() })
      .where(
        inArray(usersTable.clerkUserId, [
          staleId,
          interruptedId,
          referenceEmailConventionId,
        ]),
      );

    const apiRoot = path.resolve(__dirname, "..");
    const probePath = "__tests__/adminTestUserStartupRecovery.probe.test.ts";
    const result = spawnSync(
      process.execPath,
      [
        path.join(apiRoot, "scripts", "run-tests.mjs"),
        "--runTestsByPath",
        probePath,
        "--runInBand",
      ],
      {
        cwd: apiRoot,
        env: {
          ...process.env,
          DATABASE_ENV: "test",
          NODE_ENV: "test",
          ADMIN_CLERK_USER_ID: startupBootstrapId,
          API_JEST_STARTUP_RECOVERY_PROBE: "1",
          API_JEST_STARTUP_RECOVERY_STALE_ID: startupStaleId,
          API_JEST_STARTUP_RECOVERY_ACTIVE_ID: startupActiveId,
          API_JEST_STARTUP_RECOVERY_BOOTSTRAP_ID: startupBootstrapId,
          API_JEST_STARTUP_RECOVERY_REAL_ID: startupRealAccountId,
        },
        encoding: "utf8",
        timeout: 120_000,
      },
    );

    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(
        [
          `Nested API Jest wrapper exited with status ${result.status ?? "unknown"}.`,
          result.stdout,
          result.stderr,
        ]
          .filter(Boolean)
          .join("\n"),
      );
    }

    const remainingRows = await db
      .select({ clerkUserId: usersTable.clerkUserId })
      .from(usersTable)
      .where(
        inArray(usersTable.clerkUserId, [
          startupStaleId,
          startupActiveId,
          startupBootstrapId,
          startupRealAccountId,
        ]),
      );
    expect(remainingRows.map(({ clerkUserId }) => clerkUserId).sort()).toEqual(
      [
        startupActiveId,
        startupBootstrapId,
        startupRealAccountId,
      ].sort(),
    );
  });

  it("reports cleanup failure without replacing the original failed Jest result", async () => {
    const apiRoot = path.resolve(__dirname, "..");
    const probePath = "__tests__/adminTestUserStartupRecovery.probe.test.ts";
    const temporaryDirectory = mkdtempSync(
      path.join(tmpdir(), "api-jest-cleanup-failure-"),
    );
    const userIdFile = path.join(temporaryDirectory, "clerk-user-id.txt");
    let clerkUserId: string | undefined;

    try {
      await db
        .update(usersTable)
        .set({ updatedAt: new Date() })
        .where(
          inArray(usersTable.clerkUserId, [
            staleId,
            interruptedId,
            referenceEmailConventionId,
          ]),
        );
      await db.execute(
        sql`DROP TRIGGER IF EXISTS jest_login_cleanup_failure_probe ON users`,
      );
      await db.execute(
        sql`DROP FUNCTION IF EXISTS jest_login_cleanup_failure_probe_fn()`,
      );
      await db.execute(sql`
        CREATE FUNCTION jest_login_cleanup_failure_probe_fn()
        RETURNS trigger
        LANGUAGE plpgsql
        AS $$
        BEGIN
          IF OLD.clerk_user_id LIKE 'jest-reference-admin-%'
             AND OLD.email LIKE '%@test.example' THEN
            RAISE EXCEPTION 'injected reference login cleanup failure';
          END IF;
          RETURN OLD;
        END;
        $$
      `);
      await db.execute(sql`
        CREATE TRIGGER jest_login_cleanup_failure_probe
        BEFORE DELETE ON users
        FOR EACH ROW
        EXECUTE FUNCTION jest_login_cleanup_failure_probe_fn()
      `);

      const result = spawnSync(
        process.execPath,
        [
          path.join(apiRoot, "scripts", "run-tests.mjs"),
          "--runTestsByPath",
          probePath,
          "--runInBand",
        ],
        {
          cwd: apiRoot,
          env: {
            ...process.env,
            DATABASE_ENV: "test",
            NODE_ENV: "test",
            ADMIN_CLERK_USER_ID: "cleanup-probe-configured-admin",
            API_JEST_CLEANUP_FAILURE_PROBE: "1",
            API_JEST_CLEANUP_FAILURE_USER_FILE: userIdFile,
          },
          encoding: "utf8",
          timeout: 120_000,
        },
      );

      if (result.error) throw result.error;
      expect(result.status).toBe(1);
      const output = `${result.stdout}\n${result.stderr}`;
      expect(output).toContain(
        "intentional test failure for cleanup reporting probe",
      );
      expect(output).toContain('Failed query: delete from "users"');
      expect(output).toContain(
        "current-run Jest login cleanup failed",
      );

      clerkUserId = readFileSync(userIdFile, "utf8");
      const retained = await db
        .select({ clerkUserId: usersTable.clerkUserId })
        .from(usersTable)
        .where(eq(usersTable.clerkUserId, clerkUserId));
      expect(retained).toEqual([{ clerkUserId }]);
    } finally {
      await db.execute(
        sql`DROP TRIGGER IF EXISTS jest_login_cleanup_failure_probe ON users`,
      );
      await db.execute(
        sql`DROP FUNCTION IF EXISTS jest_login_cleanup_failure_probe_fn()`,
      );
      if (clerkUserId) {
        await db
          .delete(usersTable)
          .where(eq(usersTable.clerkUserId, clerkUserId));
      }
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  });
});