#!/usr/bin/env node
/**
 * Shared development-port contract.
 *
 * The registry is intentionally plain JSON so shell scripts, Node services,
 * Metro, and Vite can all consume the same assignments without a package
 * dependency or a TOML parser.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const REGISTRY_PATH = resolve(ROOT, "scripts", "dev-ports.json");
export const REPLIT_PATH = resolve(ROOT, ".replit");
const ARTIFACT_MANIFESTS = {
  expo: ["parts-id", "Expo"],
  api: ["api-server", "API Server"],
  canvas: ["mockup-sandbox", "Component Preview Server"],
};
const DEVELOPMENT_TAKEOVER_PREFIX =
  "node ../../scripts/free-ports.mjs --include-own-tree ";

function section(source, heading) {
  return source.split(`${heading}\n`)[1]?.split(/^\[/m)[0] ?? "";
}

function quoted(source, key) {
  return source.match(new RegExp(`^\\s*${key}\\s*=\\s*"([^"]*)"\\s*$`, "m"))?.[1];
}

function assertExpoPreview({ replit, manifest, workflow, devCommand, expectedPort }, errors) {
  const exposures = replit.split("[[ports]]").slice(1).map((block) => ({
    local: Number(block.match(/^\s*localPort\s*=\s*(\d+)\s*$/m)?.[1]),
    external: Number(block.match(/^\s*externalPort\s*=\s*(\d+)\s*$/m)?.[1]),
    localhost: block.match(/^\s*exposeLocalhost\s*=\s*(\S+)\s*$/m)?.[1],
  }));
  if (exposures.some(({ local, external }) => local === 8082 || external === 3001)) {
    errors.push("Parts ID preview: retire obsolete local 8082 / public 3001 exposure; use local 19000 / public 5000");
  }
  const expo = exposures.filter(({ local, external }) => local === 19000 || external === 5000);
  if (expectedPort !== 19000 || expo.length !== 1 ||
      expo[0].local !== expectedPort || expo[0].external !== 5000 ||
      (expo[0].localhost !== undefined && expo[0].localhost !== "true")) {
    errors.push("Parts ID preview requires exactly one local 19000 / public 5000 exposure; exposeLocalhost may only be true when supplied");
  }
  const root = manifest.split(/^\[/m)[0];
  const service = section(manifest, "[[services]]");
  const env = section(manifest, "[services.env]");
  const task = section(workflow, "[[workflows.workflow.tasks]]");
  const taskEnv = section(workflow, "[workflows.workflow.tasks.env]");
  const metadata = section(workflow, "[workflows.workflow.metadata]");
  if (quoted(root, "previewPath") !== "/" || quoted(root, "router") !== "expo-domain" ||
      quoted(root, "kind") !== "mobile" ||
      quoted(service, "name") !== "expo" || !/^\s*paths\s*=\s*\[\s*"\/"\s*\]\s*$/m.test(service) ||
      quoted(service, "ensurePreviewReachable") !== "/status" ||
      quoted(env, "BASE_PATH") !== "/" || quoted(env, "PORT") !== String(expectedPort)) {
    errors.push("Parts ID preview metadata must declare mobile /, expo-domain, expo service paths [\"/\"], /status, and matching PORT/BASE_PATH");
  }
  if (quoted(metadata, "artifactId") !== quoted(root, "id") ||
      quoted(metadata, "outputType") !== "webview" ||
      quoted(task, "router") !== quoted(root, "router") ||
      quoted(task, "ensurePreviewReachable") !== quoted(service, "ensurePreviewReachable") ||
      quoted(task, "args") !== quoted(section(manifest, "[services.development]"), "run") ||
      quoted(task, "cwd") !== "./artifacts/parts-id" ||
      quoted(taskEnv, "PORT") !== String(expectedPort) ||
      quoted(taskEnv, "BASE_PATH") !== "/") {
    errors.push("Parts ID preview workflow must match artifact identity, expo-domain router, /status, development command, cwd and PORT/BASE_PATH");
  }
  if (typeof devCommand !== "string" || !devCommand.includes("expo start") ||
      !devCommand.includes("--localhost") || !devCommand.includes("--port $PORT")) {
    errors.push("Parts ID preview startup must preserve Expo --localhost --port $PORT transport");
  }
}

function artifactRoot() {
  return process.env.PORT_CONTRACT_ARTIFACT_ROOT
    ? resolve(process.env.PORT_CONTRACT_ARTIFACT_ROOT)
    : resolve(ROOT, "artifacts");
}

export function readPortRegistry() {
  return JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));
}

export function readArtifactManifests(root = artifactRoot()) {
  return Object.fromEntries(
    Object.entries(ARTIFACT_MANIFESTS).map(([key, [directory]]) => [
      key,
      readFileSync(resolve(root, directory, ".replit-artifact", "artifact.toml"), "utf8"),
    ]),
  );
}

export function readArtifactPackages(root = artifactRoot()) {
  return Object.fromEntries(
    Object.entries(ARTIFACT_MANIFESTS).map(([key, [directory]]) => [
      key,
      JSON.parse(readFileSync(resolve(root, directory, "package.json"), "utf8")),
    ]),
  );
}

export function isValidPort(value) {
  return Number.isInteger(value) && value > 0 && value <= 65535;
}

export function getCleanupPorts(registry = readPortRegistry()) {
  return [...new Set(registry.cleanupPorts)];
}

export function assertPortContract({
  registry = readPortRegistry(),
  replit = readFileSync(REPLIT_PATH, "utf8"),
  artifactManifests = readArtifactManifests(),
  artifactPackages = readArtifactPackages(),
} = {}) {
  const errors = [];
  const workflowPorts = registry.workflowPorts;
  const fallbackPorts = registry.fallbackPorts;
  const legacyPorts = registry.legacyPorts;

  if (!workflowPorts || typeof workflowPorts !== "object") {
    errors.push("registry.workflowPorts must be an object");
  }
  if (!fallbackPorts || typeof fallbackPorts !== "object") {
    errors.push("registry.fallbackPorts must be an object");
  }
  if (!Array.isArray(legacyPorts)) {
    errors.push("registry.legacyPorts must be an array");
  }
  if (!Array.isArray(registry.cleanupPorts)) {
    errors.push("registry.cleanupPorts must be an array");
  }

  const checkMap = (label, map) => {
    if (!map || typeof map !== "object") return;
    const seen = new Map();
    for (const [name, value] of Object.entries(map)) {
      if (!isValidPort(value)) {
        errors.push(`${label}.${name} is not a valid TCP port: ${String(value)}`);
      }
      if (seen.has(value)) {
        errors.push(`${label} collision: ${name} and ${seen.get(value)} both use ${value}`);
      } else {
        seen.set(value, name);
      }
    }
  };
  checkMap("workflowPorts", workflowPorts);
  checkMap("fallbackPorts", fallbackPorts);

  if (Array.isArray(legacyPorts)) {
    const seen = new Set();
    for (const value of legacyPorts) {
      if (!isValidPort(value)) errors.push(`legacyPorts contains invalid port ${String(value)}`);
      if (seen.has(value)) errors.push(`legacyPorts collision: ${value} is listed more than once`);
      seen.add(value);
    }
  }

  if (fallbackPorts && registry.API_SERVER_PORT !== fallbackPorts.api) {
    errors.push("API_SERVER_PORT must match fallbackPorts.api");
  }
  if (fallbackPorts && registry.STATIC_SERVER_PORT !== fallbackPorts.static) {
    errors.push("STATIC_SERVER_PORT must match fallbackPorts.static");
  }
  if (fallbackPorts && registry.NATIVE_API_DEV_PORT !== fallbackPorts.nativeApi) {
    errors.push("NATIVE_API_DEV_PORT must match fallbackPorts.nativeApi");
  }

  const expectedCleanup = new Set([
    ...Object.values(workflowPorts ?? {}),
    ...Object.values(fallbackPorts ?? {}),
    ...(Array.isArray(legacyPorts) ? legacyPorts : []),
  ]);
  const actualCleanup = new Set(registry.cleanupPorts ?? []);
  for (const port of expectedCleanup) {
    if (!actualCleanup.has(port)) errors.push(`cleanupPorts is missing registered port ${port}`);
  }
  for (const port of actualCleanup) {
    if (!expectedCleanup.has(port)) errors.push(`cleanupPorts contains unregistered port ${port}`);
  }

  for (const [key, [, label]] of Object.entries(ARTIFACT_MANIFESTS)) {
    const manifest = artifactManifests?.[key];
    const expected = workflowPorts?.[key];
    if (typeof manifest !== "string") {
      errors.push(`artifact manifest missing for ${key}`);
      continue;
    }
    if (!isValidPort(expected)) {
      errors.push(`artifact manifest ${key} cannot be checked without workflowPorts.${key}`);
      continue;
    }

    const localPorts = [...manifest.matchAll(/^\s*localPort\s*=\s*(\d+)\s*$/gm)].map((match) =>
      Number(match[1]),
    );
    if (localPorts.length !== 1) {
      errors.push(
        `${label} artifact manifest must declare exactly one localPort (found ${localPorts.length})`,
      );
    } else if (localPorts[0] !== expected) {
      errors.push(
        `${label} artifact manifest localPort drift: expected ${expected}, found ${localPorts[0]}`,
      );
    }

    const envPorts = [...manifest.matchAll(/^\s*PORT\s*=\s*"(\d+)"\s*$/gm)].map((match) =>
      Number(match[1]),
    );
    if (envPorts.length === 0) {
      errors.push(`${label} artifact manifest must declare a PORT environment value`);
    }
    for (const port of envPorts) {
      if (port !== expected) {
        errors.push(
          `${label} artifact manifest PORT drift: expected ${expected}, found ${port}`,
        );
      }
    }

    const devCommand = artifactPackages?.[key]?.scripts?.dev;
    if (typeof devCommand !== "string") {
      errors.push(`${label} package must declare a scripts.dev command`);
    } else if (
      !devCommand.startsWith(DEVELOPMENT_TAKEOVER_PREFIX) ||
      !devCommand.includes(" && ")
    ) {
      errors.push(
        `${label} development startup must begin with the canonical port cleaner and --include-own-tree before launching the replacement service`,
      );
    }
    for (const [scriptName, command] of Object.entries(artifactPackages?.[key]?.scripts ?? {})) {
      if (
        scriptName !== "dev" &&
        typeof command === "string" &&
        command.includes("--include-own-tree")
      ) {
        errors.push(
          `${label} script ${scriptName} must not use the development-only --include-own-tree takeover`,
        );
      }
    }
  }

  const workflowBlocks = replit.split("[[workflows.workflow]]").slice(1);
  assertExpoPreview({
    replit,
    manifest: artifactManifests?.expo ?? "",
    workflow: workflowBlocks.find((block) => quoted(block.split(/^\[/m)[0], "name") === "artifacts/parts-id: expo") ?? "",
    devCommand: artifactPackages?.expo?.scripts?.dev,
    expectedPort: workflowPorts?.expo,
  }, errors);
  const workflowPortsFromReplit = {};
  const completionTargets = [];
  const allowedWorkflowNames = new Set([
    "artifacts/parts-id: expo",
    "artifacts/api-server: API Server",
    "artifacts/mockup-sandbox: Component Preview Server",
    "test-fast",
    "test-standard",
    "test-standard-plus",
    "test-heavy",
  ]);
  for (const block of workflowBlocks) {
    const name = block.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1];
    if (!name) continue;
    if (/^\s*isValidation\s*=\s*true\s*$/m.test(block)) completionTargets.push(name);
    if (name === "Project") {
      const projectTasks = [...block.matchAll(/^\s*args\s*=\s*"([^"]+)"/gm)].map((match) => match[1]);
      if (projectTasks.length !== 1 || projectTasks[0] !== "test-fast") {
        errors.push(`Project workflow must contain exactly args = "test-fast" (found ${projectTasks.join(", ") || "none"})`);
      }
      continue;
    }
    if (!allowedWorkflowNames.has(name)) {
      errors.push(`stale one-shot workflow declaration remains: ${name}`);
      continue;
    }
    if (name.startsWith("test-")) {
      const expected = `pnpm run ${name === "test-standard" ? "test-standard:observed" : name}`;
      const commands = [...block.matchAll(/^\s*args\s*=\s*"([^"]+)"/gm)].map((match) => match[1]);
      if (commands.length !== 1 || commands[0] !== expected) {
        errors.push(`${name} must invoke ${expected}`);
      }
    }
    if (name.startsWith("test-")) continue;
    const port = Number(block.match(/^\s*waitForPort\s*=\s*(\d+)/m)?.[1]);
    const key = name.includes("parts-id")
      ? "expo"
      : name.includes("api-server")
        ? "api"
        : "canvas";
    workflowPortsFromReplit[key] = port;
  }
  if (completionTargets.length !== 1 ||
      !["test-fast", "test-standard", "test-standard-plus", "test-heavy"].includes(completionTargets[0])) {
    errors.push("automatic completion must select exactly one canonical validation tier");
  }

  for (const [name, expected] of Object.entries(workflowPorts ?? {})) {
    if (workflowPortsFromReplit[name] !== expected) {
      errors.push(`.replit workflow port drift for ${name}: expected ${expected}, found ${String(workflowPortsFromReplit[name])}`);
    }
  }

  const configuredPorts = [...replit.matchAll(/^\s*localPort\s*=\s*(\d+)/gm)].map((match) => Number(match[1]));
  for (const port of configuredPorts) {
    if (!actualCleanup.has(port)) errors.push(`.replit localPort ${port} is absent from cleanupPorts`);
  }

  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errors = assertPortContract();
  if (errors.length > 0) {
    console.error("Port Authority contract FAILED:");
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  console.log(`Port Authority contract OK (${getCleanupPorts().length} registered cleanup ports).`);
}