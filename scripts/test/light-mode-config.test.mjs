#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getTierSteps } from "../validation-steps.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const checkerPath = join(projectRoot, "scripts", "check-light-mode-config-core.sh");
const rawImport =
  'import { useColorScheme } from "react-native";\nvoid useColorScheme;\n';

const registeredCheck = getTierSteps("fast").find(
  ([name]) => name === "light-mode-config",
);
assert.deepEqual(registeredCheck, [
  "light-mode-config",
  "bash scripts/check-light-mode-config.sh",
]);

function runFixture(uiFiles) {
  const fixtureRoot = mkdtempSync(join(tmpdir(), "light-mode-config-"));
  try {
    const partsIdRoot = join(fixtureRoot, "artifacts", "parts-id");
    const componentsRoot = join(partsIdRoot, "components");
    const appRoot = join(partsIdRoot, "app");
    mkdirSync(join(fixtureRoot, "scripts"), { recursive: true });
    mkdirSync(componentsRoot, { recursive: true });
    mkdirSync(join(componentsRoot, "__tests__"), { recursive: true });
    mkdirSync(appRoot, { recursive: true });
    mkdirSync(join(partsIdRoot, "contexts"), { recursive: true });
    mkdirSync(join(partsIdRoot, "hooks"), { recursive: true });
    copyFileSync(
      checkerPath,
      join(fixtureRoot, "scripts", "check-light-mode-config-core.sh"),
    );
    writeFileSync(
      join(partsIdRoot, "app.json"),
      JSON.stringify({ expo: { userInterfaceStyle: "light" } }),
    );
    writeFileSync(
      join(partsIdRoot, "contexts", "AppContext.tsx"),
      'export const DEFAULT_SETTINGS = { themeMode: "light" };\n',
    );

    for (const [relativePath, contents] of uiFiles) {
      const filePath = join(partsIdRoot, relativePath);
      mkdirSync(dirname(filePath), { recursive: true });
      writeFileSync(filePath, contents);
    }

    // These boundaries are intentional: tests may inject the hook mock, and the
    // shared hooks live outside the two UI roots the checker declares.
    writeFileSync(join(componentsRoot, "__tests__", "theme.test.ts"), rawImport);
    writeFileSync(join(partsIdRoot, "hooks", "useColorScheme.ts"), rawImport);

    return spawnSync("bash", ["scripts/check-light-mode-config-core.sh"], {
      cwd: fixtureRoot,
      encoding: "utf8",
    });
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true });
  }
}

const clean = runFixture([
  ["components/Palette.ts", "export const palette = ['light'];\n"],
  ["app/Overview screen.tsx", "export default function Overview() { return null; }\n"],
]);
assert.equal(clean.status, 0, `clean UI sources should pass:\n${clean.stderr}`);

const prohibitedTs = runFixture([
  ["components/Theme screen.ts", rawImport],
]);
assert.notEqual(prohibitedTs.status, 0, "a prohibited .ts import must fail");
assert.match(
  prohibitedTs.stderr,
  /components\/Theme screen\.ts/,
  "a .ts filename containing spaces must be reported intact",
);

const prohibitedTsx = runFixture([
  ["app/ThemeScreen.tsx", rawImport],
]);
assert.notEqual(prohibitedTsx.status, 0, "a prohibited .tsx import must fail");
assert.match(prohibitedTsx.stderr, /app\/ThemeScreen\.tsx/);

console.log(
  "Light-mode config fixtures: clean .ts/.tsx and intentional test/hook boundaries pass; prohibited .ts/.tsx imports fail, including spaced filenames.",
);
