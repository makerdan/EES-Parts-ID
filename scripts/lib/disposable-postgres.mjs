import { randomUUID } from "node:crypto";
import {
  accessSync,
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { delimiter, isAbsolute, join, relative, resolve, sep } from "node:path";
import { tmpdir } from "node:os";

const DATABASE_NAME = "validation_test";
const ROLE_NAME = "validation_runner";
const SOCKET_PORT = "5432";
const OWNER_MARKER = ".validation-owner";
const DATABASE_ENV_NAME =
  /(?:DATABASE|(?:^|_)DB(?:_|$)|^PG[A-Z0-9_]*$|^POSTGRES(?:_|$)|^REPLIT_DB_)/i;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function isWithin(parent, child) {
  const path = relative(resolve(parent), resolve(child));
  return path !== "" && path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

export function assertDisposableDatabaseUrl(
  connectionString,
  { rootDir, socketDir, database = DATABASE_NAME } = {},
) {
  assert(typeof connectionString === "string" && connectionString.length > 0,
    "Disposable database URL is required.");
  assert(rootDir && socketDir, "Disposable database ownership paths are required.");

  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("Disposable database URL is invalid.");
  }
  assert(url.protocol === "postgresql:" || url.protocol === "postgres:",
    "Disposable database URL must use PostgreSQL.");
  assert(url.hostname === "localhost" && url.port === SOCKET_PORT,
    "Disposable database URL must use the approved local socket endpoint.");
  assert(url.username === ROLE_NAME && url.password === "",
    "Disposable database URL must use the disposable local role without credentials.");
  assert(url.pathname === `/${database}`,
    "Disposable database URL does not target the approved disposable database.");
  assert(url.searchParams.get("host") === socketDir &&
    [...url.searchParams.keys()].every((key) => key === "host") &&
    url.searchParams.size === 1,
  "Disposable database URL must name only the owned Unix socket.");
  assert(isWithin(rootDir, socketDir),
    "Disposable database socket must be inside the owned temporary directory.");

  return true;
}

function cleanDatabaseEnvironment(inheritedEnv) {
  return Object.fromEntries(
    Object.entries(inheritedEnv).filter(([name]) => !DATABASE_ENV_NAME.test(name)),
  );
}

export function createDisposableTestEnvironment(
  inheritedEnv,
  connectionString,
  ownership,
) {
  assertDisposableDatabaseUrl(connectionString, ownership);
  return {
    ...cleanDatabaseEnvironment(inheritedEnv),
    DATABASE_URL: connectionString,
    DATABASE_ENV: "test",
    NODE_ENV: "test",
  };
}

export function assertSchemaSetupResult(result) {
  if (result.error) throw new Error(`Disposable PostgreSQL schema setup failed: ${result.error.message}`);
  assert(result.status === 0,
    `Disposable PostgreSQL schema setup exited ${result.status ?? result.signal}.`);
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`
    .replace(/\u001b\[[0-9;]*m/g, "");
  assert(!/(?:^|\n)\s*(?:error|[A-Za-z]*Error):/m.test(output),
    "Disposable PostgreSQL schema setup reported an error despite its exit status.");
  assert(/\b(?:Changes applied|No changes detected)\b/.test(output),
    "Disposable PostgreSQL schema setup did not confirm successful completion.");
}

function findExecutable(name, env) {
  for (const directory of (env.PATH ?? "").split(delimiter)) {
    if (!directory) continue;
    const candidate = join(directory, name);
    try {
      accessSync(candidate, 1);
      return candidate;
    } catch {
      // Continue through PATH; absence fails closed below.
    }
  }
  throw new Error(`Required local PostgreSQL executable is unavailable: ${name}.`);
}

function remainingMs(deadlineAt) {
  const remaining = deadlineAt - Date.now();
  if (remaining <= 0) throw new Error("Heavy validation budget expired during disposable database setup.");
  return remaining;
}

function runCommand(command, args, { env, deadlineAt, timeoutMs = 120_000, stdio = "inherit" }) {
  const timeout = Math.min(timeoutMs, remainingMs(deadlineAt));
  const result = spawnSync(command, args, {
    env,
    stdio,
    encoding: stdio === "pipe" ? "utf8" : undefined,
    timeout,
    killSignal: "SIGKILL",
  });
  if (result.error) {
    throw new Error(`${command.split(sep).at(-1)} failed: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${command.split(sep).at(-1)} exited ${result.status ?? result.signal}.`);
  }
  return result.stdout?.trim() ?? "";
}

function sqlLiteral(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

function connectionString(socketDir, database) {
  return `postgresql://${ROLE_NAME}@localhost:${SOCKET_PORT}/${database}?host=${encodeURIComponent(socketDir)}`;
}

function verifyPostmasterOwnership(dataDir, pid) {
  const pidFile = join(dataDir, "postmaster.pid");
  assert(existsSync(pidFile), "Disposable PostgreSQL did not create its owned postmaster PID file.");
  const recordedPid = Number(readFileSync(pidFile, "utf8").split(/\r?\n/, 1)[0]);
  assert(recordedPid === pid, "Disposable PostgreSQL PID does not match the process started by this runner.");
}

async function waitForServer({ child, pgIsReady, socketDir, env, deadlineAt }) {
  let startError;
  child.once("error", (error) => { startError = error; });
  const readinessDeadline = Math.min(deadlineAt, Date.now() + 30_000);
  while (Date.now() < readinessDeadline) {
    if (startError) throw new Error(`Disposable PostgreSQL could not start: ${startError.message}`);
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Disposable PostgreSQL exited before readiness (${child.exitCode ?? child.signalCode}).`);
    }
    const result = spawnSync(pgIsReady, [
      "--host", socketDir, "--port", SOCKET_PORT, "--username", ROLE_NAME, "--dbname", "postgres",
    ], {
      env,
      stdio: "ignore",
      timeout: Math.min(1_500, remainingMs(deadlineAt)),
    });
    if (result.status === 0) return;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 200));
  }
  throw new Error("Disposable PostgreSQL did not become ready on its private Unix socket.");
}

function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return Promise.resolve(true);
  return new Promise((resolvePromise) => {
    const onExit = () => {
      clearTimeout(timer);
      resolvePromise(true);
    };
    const timer = setTimeout(() => {
      child.off("exit", onExit);
      resolvePromise(false);
    }, timeoutMs);
    child.once("exit", onExit);
  });
}

export async function createDisposablePostgres({ deadlineAt, repositoryRoot = process.cwd() }) {
  const safeEnv = cleanDatabaseEnvironment(process.env);
  assert(Number.isFinite(deadlineAt) && deadlineAt > Date.now(),
    "A finite remaining heavy-validation deadline is required.");
  const initdb = findExecutable("initdb", safeEnv);
  const postgres = findExecutable("postgres", safeEnv);
  const psql = findExecutable("psql", safeEnv);
  const pgIsReady = findExecutable("pg_isready", safeEnv);
  const rootDir = mkdtempSync(join(tmpdir(), "validation-postgres-"));
  chmodSync(rootDir, 0o700);
  const socketDir = join(rootDir, "socket");
  const dataDir = join(rootDir, "data");
  const logPath = join(rootDir, "postgres.log");
  const ownerToken = randomUUID();
  writeFileSync(join(rootDir, OWNER_MARKER), ownerToken, { flag: "wx", mode: 0o600 });
  mkdirSync(socketDir, { mode: 0o700 });

  let server;
  let connection;
  let cleaned = false;

  const assertOwnedRoot = () => {
    assert(isWithin(tmpdir(), rootDir), "Disposable PostgreSQL directory is outside the temporary root.");
    const rootStat = lstatSync(rootDir);
    assert(rootStat.isDirectory() && !rootStat.isSymbolicLink(),
      "Disposable PostgreSQL ownership directory is not a private directory.");
    assert(readFileSync(join(rootDir, OWNER_MARKER), "utf8") === ownerToken,
      "Disposable PostgreSQL ownership marker changed.");
  };

  const stop = async () => {
    if (cleaned) return;
    assertOwnedRoot();
    let exit;
    if (server && server.exitCode === null && server.signalCode === null) {
      const gracefulExit = waitForExit(server, 10_000);
      server.kill("SIGINT");
      exit = await gracefulExit;
      if (!exit) {
        const forcedExit = waitForExit(server, 5_000);
        server.kill("SIGKILL");
        exit = await forcedExit;
      }
      assert(exit, "Disposable PostgreSQL did not stop; its private directory was retained.");
    } else if (server) {
      exit = { code: server.exitCode, signal: server.signalCode };
    }
    const pidFile = join(dataDir, "postmaster.pid");
    if (existsSync(pidFile)) {
      const recordedPid = Number(readFileSync(pidFile, "utf8").split(/\r?\n/, 1)[0]);
      assert(server && recordedPid === server.pid && (exit || server.exitCode !== null || server.signalCode !== null),
        "Disposable PostgreSQL PID ownership is uncertain; its private directory was retained.");
    }
    assertOwnedRoot();
    rmSync(rootDir, { recursive: true });
    cleaned = true;
  };

  try {
    runCommand(initdb, [
      "-D", dataDir,
      "--no-locale",
      "--encoding=UTF8",
      "--auth-local=trust",
      "--auth-host=reject",
      "--username", ROLE_NAME,
    ], { env: safeEnv, deadlineAt, timeoutMs: 120_000 });

    const serverLogFd = openSync(logPath, "wx", 0o600);
    try {
      server = spawn(postgres, [
        "-D", dataDir,
        "-c", "listen_addresses=",
        "-c", `unix_socket_directories=${socketDir}`,
        "-c", `port=${SOCKET_PORT}`,
      ], {
        env: safeEnv,
        stdio: ["ignore", serverLogFd, serverLogFd],
      });
    } finally {
      closeSync(serverLogFd);
    }
    await waitForServer({ child: server, pgIsReady, socketDir, env: safeEnv, deadlineAt });
    verifyPostmasterOwnership(dataDir, server.pid);

    const bootstrapUrl = connectionString(socketDir, "postgres");
    assertDisposableDatabaseUrl(bootstrapUrl, {
      rootDir,
      socketDir,
      database: "postgres",
    });
    const bootstrapTargetIsOwned = runCommand(psql, [
      "--no-psqlrc",
      "--set=ON_ERROR_STOP=1",
      "--no-align",
      "--tuples-only",
      "--command",
      `SELECT current_database() = 'postgres' AND current_user = '${ROLE_NAME}' ` +
        `AND inet_server_addr() IS NULL AND current_setting('listen_addresses') = '' ` +
        `AND current_setting('unix_socket_directories') = ${sqlLiteral(socketDir)};`,
      bootstrapUrl,
    ], { env: safeEnv, deadlineAt, stdio: "pipe" });
    assert(bootstrapTargetIsOwned === "t",
      "Disposable PostgreSQL target ownership or socket-only isolation could not be confirmed.");
    console.log("[disposable-postgres] owned local socket target verified; TCP listeners disabled");

    runCommand(psql, [
      "--no-psqlrc",
      "--set=ON_ERROR_STOP=1",
      "--command",
      `CREATE DATABASE ${DATABASE_NAME};`,
      bootstrapUrl,
    ], { env: safeEnv, deadlineAt, stdio: "ignore" });

    connection = connectionString(socketDir, DATABASE_NAME);
    assertDisposableDatabaseUrl(connection, { rootDir, socketDir });
    const testEnv = createDisposableTestEnvironment(process.env, connection, { rootDir, socketDir });
    const databaseTargetIsOwned = runCommand(psql, [
      "--no-psqlrc",
      "--set=ON_ERROR_STOP=1",
      "--no-align",
      "--tuples-only",
      "--command",
      `SELECT current_database() = '${DATABASE_NAME}' AND current_user = '${ROLE_NAME}' ` +
        `AND inet_server_addr() IS NULL AND current_setting('listen_addresses') = '' ` +
        `AND current_setting('unix_socket_directories') = ${sqlLiteral(socketDir)};`,
      connection,
    ], { env: testEnv, deadlineAt, stdio: "pipe" });
    assert(databaseTargetIsOwned === "t",
      "Disposable test database ownership or socket-only isolation could not be confirmed.");
    runCommand(psql, [
      "--no-psqlrc",
      "--set=ON_ERROR_STOP=1",
      "--command",
      "CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS unaccent;",
      connection,
    ], { env: testEnv, deadlineAt, stdio: "ignore" });

    console.log("[disposable-postgres] disposable test database target verified");
    return {
      connectionString: connection,
      environment: testEnv,
      async initializeSchema() {
        runCommand(psql, [
          "--no-psqlrc", "--set=ON_ERROR_STOP=1",
          "--file=lib/db/drizzle/immutable_array_to_string.sql", connection,
        ], { env: testEnv, deadlineAt, stdio: "ignore" });
        const immutableFunctionSignature = runCommand(psql, [
          "--no-psqlrc",
          "--set=ON_ERROR_STOP=1",
          "--no-align",
          "--tuples-only",
          "--command",
          "SELECT to_regprocedure('immutable_array_to_string(text[],text)')::text;",
          connection,
        ], { env: testEnv, deadlineAt, stdio: "pipe" });
        assert(immutableFunctionSignature === "immutable_array_to_string(text[],text)",
          "Disposable PostgreSQL immutable_array_to_string function is missing after setup.");

        const remaining = remainingMs(deadlineAt);
        const result = spawnSync(process.execPath, [
          "scripts/owned-command.mjs",
          String(remaining),
          "15000",
          "pnpm",
          "--filter",
          "@workspace/db",
          "run",
          "push-force",
        ], {
          cwd: repositoryRoot,
          env: testEnv,
          stdio: "pipe",
          encoding: "utf8",
          maxBuffer: 8 * 1024 * 1024,
          timeout: remaining + 60_000,
          killSignal: "SIGKILL",
        });
        if (result.stdout) process.stdout.write(result.stdout);
        if (result.stderr) process.stderr.write(result.stderr);
        assertSchemaSetupResult(result);

        runCommand(psql, [
          "--no-psqlrc",
          "--set=ON_ERROR_STOP=1",
          "--file=lib/db/drizzle/inventory_chip_text.sql",
          connection,
        ], { env: testEnv, deadlineAt, stdio: "ignore" });
        const functionSignature = runCommand(psql, [
          "--no-psqlrc",
          "--set=ON_ERROR_STOP=1",
          "--no-align",
          "--tuples-only",
          "--command",
          "SELECT to_regprocedure('inventory_chip_text(text,text,text,text[])')::text;",
          connection,
        ], { env: testEnv, deadlineAt, stdio: "pipe" });
        assert(functionSignature === "inventory_chip_text(text,text,text,text[])",
          "Disposable PostgreSQL schema helper function is missing after setup.");
        console.log("[disposable-postgres] existing schema setup verified");
      },
      stop,
    };
  } catch (error) {
    try {
      await stop();
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        "Disposable PostgreSQL setup failed and owned-resource cleanup was not confirmed.",
      );
    }
    throw error;
  }
}
