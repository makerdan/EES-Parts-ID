import { Client } from "pg";

export const INVENTORY_ELIGIBILITY_LOCK_KEYS = [61041, 83] as const;

export async function acquireInventoryEligibilityLock(): Promise<() => Promise<void>> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await client.connect();
    await client.query(
      "SELECT pg_advisory_lock($1, $2)",
      [...INVENTORY_ELIGIBILITY_LOCK_KEYS],
    );
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }

  let released = false;
  return async () => {
    if (released) return;
    released = true;
    try {
      await client.query(
        "SELECT pg_advisory_unlock($1, $2)",
        [...INVENTORY_ELIGIBILITY_LOCK_KEYS],
      );
      await client.end();
    } catch (error) {
      await client.end().catch(() => {});
      throw error;
    }
  };
}