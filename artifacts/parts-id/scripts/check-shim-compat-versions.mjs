/**
 * SDK 58 uses upstream strict RN / React types. Do not revive the SDK 54
 * ambient module replacements: they hide removed native APIs.
 * types/sdk58-api-contract.tsx is compiled with the application against the
 * installed declarations (including negative assertions for removed APIs).
 */
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));

export function assertNoObsoleteShims(artifactRoot = root) {
  for (const name of ["third-party-compat.d.ts", "react-native-filter.d.ts"]) {
    if (existsSync(resolve(artifactRoot, "types", name))) {
      throw new Error(`[shim-compat] obsolete SDK 54 ambient shim: ${name}; use the installed SDK 58 APIs`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assertNoObsoleteShims();
  console.log("[shim-compat] upstream SDK 58 types enabled; obsolete ambient replacements absent");
}
