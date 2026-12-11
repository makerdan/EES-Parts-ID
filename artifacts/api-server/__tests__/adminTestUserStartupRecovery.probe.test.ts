import { db, usersTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { writeFileSync } from "node:fs";
import { referenceAdminTestUserIdForWorker } from "../src/lib/adminTestUserCleanup";

const probeEnabled = process.env.API_JEST_STARTUP_RECOVERY_PROBE === "1";
const cleanupFailureProbeEnabled =
  process.env.API_JEST_CLEANUP_FAILURE_PROBE === "1";

type ProbeIdEnvironmentVariable =
  | "API_JEST_STARTUP_RECOVERY_STALE_ID"
  | "API_JEST_STARTUP_RECOVERY_ACTIVE_ID"
  | "API_JEST_STARTUP_RECOVERY_BOOTSTRAP_ID"
  | "API_JEST_STARTUP_RECOVERY_REAL_ID";

function getProbeId(name: ProbeIdEnvironmentVariable): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing startup recovery probe setting: ${name}`);
  return value;
}

(probeEnabled ? describe : describe.skip)(
  "API Jest startup recovery probe",
  () => {
    it("starts only after stale admins are removed and protected rows remain", async () => {
      const staleId = getProbeId("API_JEST_STARTUP_RECOVERY_STALE_ID");
      const activeId = getProbeId("API_JEST_STARTUP_RECOVERY_ACTIVE_ID");
      const bootstrapId = getProbeId(
        "API_JEST_STARTUP_RECOVERY_BOOTSTRAP_ID",
      );
      const realId = getProbeId("API_JEST_STARTUP_RECOVERY_REAL_ID");

      const staleRows = await db
        .select({ clerkUserId: usersTable.clerkUserId })
        .from(usersTable)
        .where(eq(usersTable.clerkUserId, staleId));
      expect(staleRows).toEqual([]);

      const protectedIds = [activeId, bootstrapId, realId];
      const protectedRows = await db
        .select({ clerkUserId: usersTable.clerkUserId })
        .from(usersTable)
        .where(inArray(usersTable.clerkUserId, protectedIds));

      expect(protectedRows.map(({ clerkUserId }) => clerkUserId).sort()).toEqual(
        [...protectedIds].sort(),
      );
    });
  },
);

(cleanupFailureProbeEnabled ? describe : describe.skip)(
  "API Jest cleanup failure probe",
  () => {
    it("leaves an owned reference identity for wrapper cleanup", async () => {
      const clerkUserId = referenceAdminTestUserIdForWorker();
      const outputPath = process.env.API_JEST_CLEANUP_FAILURE_USER_FILE;
      if (!outputPath) {
        throw new Error("Missing API_JEST_CLEANUP_FAILURE_USER_FILE");
      }

      writeFileSync(outputPath, clerkUserId, "utf8");
      await db.insert(usersTable).values({
        clerkUserId,
        email: `${clerkUserId}@test.example`,
        status: "approved",
        role: "admin",
      });
      throw new Error("intentional test failure for cleanup reporting probe");
    });
  },
);
