"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { workflowPorts } = require("../../../scripts/dev-ports.json");

/**
 * Package the existing Vite admin tools with the Expo deployment. Public Clerk
 * settings come from the same resolved configuration as the Expo web build.
 */
function buildAdminTools({ staticRoot, publishableKey, proxyUrl, run = execFileSync }) {
  if (!publishableKey) {
    throw new Error("[Build Guard] Admin tools require a Clerk publishable key.");
  }
  const output = path.join(staticRoot, "admin-tools");
  fs.rmSync(output, { recursive: true, force: true });
  run("pnpm", ["exec", "vite", "build", "--outDir", output], {
    cwd: path.resolve(__dirname, "../../mockup-sandbox"),
    stdio: "inherit",
    timeout: 180_000,
    env: {
      ...process.env,
      // Vite validates this setting even during a build (no listener is opened).
      PORT: String(workflowPorts.canvas),
      NODE_ENV: "production",
      BASE_PATH: "/__mockup/",
      VITE_CLERK_PUBLISHABLE_KEY: publishableKey,
      VITE_CLERK_PROXY_URL: proxyUrl || "",
    },
  });
  const index = path.join(output, "index.html");
  if (!fs.existsSync(index) || fs.statSync(index).size === 0) {
    throw new Error("[Build Guard] Admin tools build did not produce index.html.");
  }
  return output;
}

module.exports = { buildAdminTools };
