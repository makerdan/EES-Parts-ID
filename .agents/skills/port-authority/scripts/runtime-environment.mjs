/**
 * Runtime production guard plus host-backed attestation for advanced reclaim.
 * Production/deployment indicators: NODE_ENV=production or REPLIT_DEPLOYMENT=1.
 * REPLIT_ENVIRONMENT describes the Replit platform and is present in development
 * workspaces; it is never a production indicator and needs no exception.
 * Local records are not attestation or human authorization.
 */
import {
  constants, openSync, closeSync, fstatSync, readFileSync, readSync, realpathSync,
} from "node:fs";
import { attestRuntime } from "./host-capabilities.mjs";

// Nonblocking open + descriptor checks prevent FIFO/device/symlink inputs from
// hanging before any JS timer runs. Bound bytes even if a regular file grows.
export function readBoundedJSON(path, maxBytes = 65536, privateOwner = true) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > maxBytes ||
        (privateOwner && (stat.uid !== process.getuid() || stat.nlink !== 1 || (stat.mode & 0o022) !== 0))) {
      throw new Error("unsafe or oversized JSON file");
    }
    const data = Buffer.alloc(maxBytes + 1);
    const length = readSync(fd, data, 0, data.length, 0);
    if (length > maxBytes) throw new Error("JSON input exceeds byte bound");
    return JSON.parse(data.subarray(0, length).toString("utf8"));
  } finally { closeSync(fd); }
}
export async function boundedHostCall(fn, request) {
  const controller = new AbortController();
  const deadlineAt = Date.now() + 2000;
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => fn({ ...request, deadlineAt, abortSignal: controller.signal })),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("host capability deadline exceeded; outcome uncertain; no automatic retry"));
        }, 2000);
      }),
    ]);
  } finally { clearTimeout(timer); }
}
export function runtimeBinding(env = process.env) {
  return {
    projectRoot: realpathSync(process.cwd()),
    bootId: readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(),
    indicators: { nodeEnv: env.NODE_ENV ?? null, deployment: env.REPLIT_DEPLOYMENT ?? null,
      environment: env.REPLIT_ENVIRONMENT ?? null, devDomain: env.REPLIT_DEV_DOMAIN ?? null },
  };
}
export async function verifiedHostAttestation(env = process.env) {
  const binding = runtimeBinding(env);
  const result = await boundedHostCall(attestRuntime, { binding });
  if (result?.protocolVersion !== 1 || result.environment !== "development" ||
      typeof result.attestationId !== "string" || !result.attestationId.trim() ||
      result.projectRoot !== binding.projectRoot || result.bootId !== binding.bootId ||
      !Number.isSafeInteger(result.expiresAt) || result.expiresAt <= Date.now()) {
    throw new Error("host attestation missing, expired, or mismatched");
  }
  return result;
}
// Same answer for core and advanced profiles: only hard production/deployment
// indicators deny. Admission is not development attestation or authorization.
export async function classifyRuntimeEnvironment(env = process.env) {
  if (env.NODE_ENV === "production" || env.REPLIT_DEPLOYMENT === "1") {
    return { allowed: false, classification: "production", reason: "hard production/deployment indicator takes precedence" };
  }
  return { allowed: true, classification: "unmarked",
    reason: "no production/deployment indicator; REPLIT_ENVIRONMENT is a platform descriptor, not an app deployment marker" };
}
