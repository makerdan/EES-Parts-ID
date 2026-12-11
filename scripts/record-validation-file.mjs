#!/usr/bin/env node
// Maintenance-only whole-file observation around the existing finite supervisor.
import { spawnSync } from "node:child_process";
import files from "./lib/validation-files.cjs";
const [file] = process.argv.slice(2);
if (!file || !process.env.VALIDATION_FILE_DIRECTORY) throw new Error("file and private recording context required");
const result = spawnSync(process.execPath, [file], { stdio: "inherit", env: process.env });
files.record(file, result.status === 0 ? "passed" : "incomplete");
files.complete([file], result.status === 0);
process.exitCode = result.status ?? 1;
