#!/usr/bin/env node
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  getBrowserBundleChecks,
  runBrowserBundleChecks,
} from "../check-browser-bundles.mjs";
import {
  buildGraph,
  collectClientRoots,
} from "../check-db-reachability.mjs";
import {
  findForbiddenBundleSources,
  runPartsIdBrowserBundleCheck,
} from "../../artifacts/parts-id/scripts/check-browser-bundle.mjs";

function makeSourceMap(sources) {
  const outputDir = mkdtempSync(join(tmpdir(), "browser-bundle-contract-"));
  const jsRoot = join(outputDir, "_expo/static/js/web");
  mkdirSync(jsRoot, { recursive: true });
  writeFileSync(
    join(jsRoot, "fixture.js.map"),
    JSON.stringify({ version: 3, sources, names: [], mappings: "" }),
  );
  return outputDir;
}

const workspaceRoot = resolve(".");
const partsIdDir = resolve("artifacts/parts-id");
const dbDir = resolve("lib/db");
const packages = new Map([
  ["@workspace/parts-id", { dir: partsIdDir, deps: new Set() }],
  ["@workspace/db", { dir: dbDir, deps: new Set() }],
]);

const workspacePackages = buildGraph(workspaceRoot);
assert.deepEqual(
  collectClientRoots(workspacePackages),
  ["@workspace/parts-id"],
  "development-only artifacts must remain excluded through explicit classification",
);
const clientChecks = getBrowserBundleChecks(workspacePackages);
assert.deepEqual(
  clientChecks.map(({ packageName }) => packageName),
  ["@workspace/parts-id"],
  "every client artifact must declare a focused browser bundle check",
);

const fixtureRoot = mkdtempSync(join(tmpdir(), "browser-bundle-dispatch-"));
try {
  const fixturePackages = new Map();
  for (const [name, kind] of [
    ["@fixture/mobile", "mobile"],
    ["@fixture/web", "web"],
    ["@fixture/api", "api"],
  ]) {
    const dir = join(fixtureRoot, name.split("/")[1]);
    mkdirSync(dir);
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name,
        scripts: kind === "api" ? {} : { "check:browser-bundle": "node check.mjs" },
      }),
    );
    fixturePackages.set(name, { dir, artifactKind: kind, deps: new Set() });
  }

  const invoked = [];
  assert.equal(
    runBrowserBundleChecks({
      packages: fixturePackages,
      spawn: (_command, args) => {
        invoked.push(args[1]);
        return { status: args[1] === "@fixture/mobile" ? 1 : 0 };
      },
    }),
    1,
    "a failed client check must fail the whole workspace check",
  );
  assert.deepEqual(
    invoked,
    ["@fixture/mobile", "@fixture/web"],
    "the dispatcher must run every declared client check, even after a failure",
  );
  assert.equal(
    runBrowserBundleChecks({ packages: fixturePackages, spawn: () => ({ status: 0 }) }),
    0,
  );
  const webManifest = join(fixturePackages.get("@fixture/web").dir, "package.json");
  writeFileSync(webManifest, JSON.stringify({ name: "@fixture/web", scripts: {} }));
  assert.throws(
    () => runBrowserBundleChecks({ packages: fixturePackages, spawn: () => ({ status: 0 }) }),
    /browser bundle check missing for @fixture\/web/,
    "an omitted client check must not silently pass",
  );
} finally {
  rmSync(fixtureRoot, { recursive: true, force: true });
}

const cleanOutput = makeSourceMap(["/artifacts/parts-id/app/index.tsx"]);
try {
  assert.equal(
    findForbiddenBundleSources({
      outputDir: cleanOutput,
      packages,
      forbiddenTargets: ["@workspace/db"],
    }).size,
    0,
  );
} finally {
  rmSync(cleanOutput, { recursive: true, force: true });
}

const forbiddenOutput = makeSourceMap(["/lib/db/src/index.ts"]);
for (const source of ["/node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm", "/node_modules/expo-sqlite/build/ExpoSQLite.web.js"]) {
  const nativeOutput = makeSourceMap([source]);
  try {
    assert.throws(() => findForbiddenBundleSources({
      outputDir: nativeOutput, packages, forbiddenTargets: [],
    }), /native SQLite\/WASM leaked/);
  } finally {
    rmSync(nativeOutput, { recursive: true, force: true });
  }
}
try {
  const found = findForbiddenBundleSources({
    outputDir: forbiddenOutput,
    packages,
    forbiddenTargets: ["@workspace/db"],
  });
  assert.equal(found.size, 1);
  assert.equal(found.has("@workspace/db"), true);
} finally {
  rmSync(forbiddenOutput, { recursive: true, force: true });
}

const fixtureOutput = makeSourceMap(["/lib/db/src/index.ts"]);
try {
  assert.throws(
    () =>
      runPartsIdBrowserBundleCheck({
        outputDir: fixtureOutput,
        packages,
        forbiddenTargets: ["@workspace/db"],
        spawn: () => ({ status: 0 }),
      }),
    /@workspace\/parts-id contains forbidden server-only dependencies:[\s\S]*@workspace\/db/,
    "a fixture-only server import must identify the offending browser artifact",
  );
} finally {
  rmSync(fixtureOutput, { recursive: true, force: true });
}

const missingMaps = mkdtempSync(join(tmpdir(), "browser-bundle-no-maps-"));
try {
  mkdirSync(join(missingMaps, "_expo/static/js/web"), { recursive: true });
  assert.throws(
    () => findForbiddenBundleSources({
      outputDir: missingMaps,
      packages,
      forbiddenTargets: ["@workspace/db"],
    }),
    /Expo emitted no browser source maps/,
  );
} finally {
  rmSync(missingMaps, { recursive: true, force: true });
}

const corruptMaps = makeSourceMap(["/artifacts/parts-id/app/index.tsx"]);
try {
  writeFileSync(join(corruptMaps, "_expo/static/js/web/fixture.js.map"), "{");
  assert.throws(
    () => findForbiddenBundleSources({
      outputDir: corruptMaps,
      packages,
      forbiddenTargets: ["@workspace/db"],
    }),
    /SyntaxError|Expected property name/,
  );
} finally {
  rmSync(corruptMaps, { recursive: true, force: true });
}

console.log(
  `Browser bundle dependency contract passed (${workspaceRoot}): ` +
    "client dispatch, missing checks, clean bundle, and invalid source-map coverage",
);