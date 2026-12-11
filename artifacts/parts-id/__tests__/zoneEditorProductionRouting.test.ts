/** @jest-environment node */
import { spawn, type ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as os from "os";
import * as path from "path";

const { writeWebBuildMetadata } = require("../scripts/web-artifact-preflight");
const { buildAdminTools } = require("../scripts/build-admin-tools");
const projectRoot = path.resolve(__dirname, "..");

function put(root: string, name: string, body: string) {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}

function get(port: number, target: string, method = "GET") {
  return new Promise<{ status: number; body: string; type: string | undefined }>((resolve, reject) => {
    const req = http.request({
      hostname: "127.0.0.1", port, path: target, method,
      agent: false, timeout: 3000,
    }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => resolve({
        status: res.statusCode!, body, type: res.headers["content-type"],
      }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("request timed out")));
    req.on("error", reject);
    req.end();
  });
}

describe("published Zone Editor HTTP destination", () => {
  let root: string;
  let port: number;
  let child: ChildProcess;

  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "editor-routing-"));
    put(root, "web/index.html", "<title>Parts ID Map fixture</title>");
    put(root, "web/metadata.json", "{}");
    put(root, "web/_expo/static/js/web/entry.js", "console.log('fixture')");
    put(root, "ios/manifest.json", '{"platform":"ios"}');
    put(root, "android/manifest.json", '{"platform":"android"}');
    put(root, "native-bundle.js", "// native fixture");
    put(root, "admin-tools/index.html",
      '<title>Zone Editor fixture</title><script src="/__mockup/assets/editor.js"></script>');
    put(root, "admin-tools/assets/editor.js", "// zone editor");
    put(root, "admin-tools/assets/editor.css", "body{color:orange}");
    writeWebBuildMetadata({ staticRoot: root, buildId: "editor-routing" });

    const reservation = net.createServer();
    await new Promise<void>((resolve) => reservation.listen(0, "127.0.0.1", resolve));
    port = (reservation.address() as net.AddressInfo).port;
    await new Promise<void>((resolve, reject) =>
      reservation.close((error) => error ? reject(error) : resolve()));

    child = spawn(process.execPath, [path.join(projectRoot, "server/serve.js")], {
      env: {
        ...process.env, PORT: String(port), BASE_PATH: "/",
        PARTS_ID_STATIC_ROOT: root, PARTS_ID_SERVER_MODE: "production",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await new Promise<void>((resolve, reject) => {
      let output = "";
      const timer = setTimeout(() => finish(new Error("server startup timed out")), 5000);
      const exit = () => finish(new Error(`server exited during startup: ${output}`));
      const failure = (error: Error) => finish(error);
      const data = (chunk: Buffer) => {
        output += chunk.toString();
        if (output.includes("Serving static Expo build")) finish();
      };
      function finish(error?: Error) {
        clearTimeout(timer);
        child.off("exit", exit);
        child.off("error", failure);
        child.stdout?.off("data", data);
        error ? reject(error) : resolve();
      }
      child.once("exit", exit);
      child.once("error", failure);
      child.stdout?.on("data", data);
      child.stderr?.on("data", (chunk) => { output += chunk.toString(); });
    });
  });

  afterAll(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => child.kill("SIGKILL"), 1500);
        child.once("exit", () => { clearTimeout(timer); resolve(); });
        child.kill("SIGTERM");
      });
    }
    if (root) fs.rmSync(root, { recursive: true, force: true });
  });

  it.each([
    "/__mockup", "/__mockup/", "/__mockup/zone-editor",
    "/__mockup/zone-editor?from=map", "/__mockup/sign-in/sso-callback",
  ])("serves the editor app rather than Expo for %s", async (target) => {
    const response = await get(port, target);
    expect(response.status).toBe(200);
    expect(response.type).toContain("text/html");
    expect(response.body).toContain("Zone Editor fixture");
    expect(response.body).not.toContain("Parts ID Map fixture");
  });

  it.each([
    ["/__mockup/assets/editor.js", "javascript", "// zone editor"],
    ["/__mockup/assets/editor.css", "text/css", "body{color:orange}"],
  ])("serves the editor asset %s", async (target, type, body) => {
    expect(await get(port, target)).toEqual({
      status: 200, type: expect.stringContaining(type), body,
    });
  });

  it.each(["/__mockup/assets/missing.js", "/__mockup/unknown-page"])(
    "does not mask missing editor files with either SPA at %s", async (target) => {
      const response = await get(port, target);
      expect(response.status).toBe(404);
      expect(response.body).not.toMatch(/fixture/);
    },
  );

  it("returns a clear unavailable response when editor output is absent", async () => {
    const index = path.join(root, "admin-tools/index.html");
    fs.renameSync(index, `${index}.saved`);
    try {
      expect(await get(port, "/__mockup/zone-editor")).toEqual({
        status: 503, type: expect.stringContaining("text/plain"),
        body: "Admin tools are unavailable.",
      });
    } finally {
      fs.renameSync(`${index}.saved`, index);
    }
  });

  it.each(["/", "/map", "/__mockup-other"])(
    "retains Expo routing outside the exact editor prefix at %s", async (target) => {
      expect((await get(port, target)).body).toContain("Parts ID Map fixture");
    },
  );

  it("retains native static asset routing", async () => {
    expect((await get(port, "/native-bundle.js")).body).toBe("// native fixture");
  });

  it("retains native platform manifests", async () => {
    const body = await new Promise<string>((resolve, reject) => {
      http.get({
        hostname: "127.0.0.1", port, path: "/manifest", agent: false,
        headers: { "expo-platform": "ios" },
      }, (res) => {
        let text = "";
        res.on("data", (chunk) => { text += chunk; });
        res.on("end", () => resolve(text));
      }).on("error", reject);
    });
    expect(JSON.parse(body)).toEqual({ platform: "ios" });
  });

  it("supports HEAD without a response body", async () => {
    expect(await get(port, "/__mockup/zone-editor", "HEAD")).toEqual({
      status: 200, type: expect.stringContaining("text/html"), body: "",
    });
  });

  it("rejects writes to the static editor route", async () => {
    expect((await get(port, "/__mockup/zone-editor", "POST")).status).toBe(405);
  });

  it.each(["/__mockup/%E0%A4", "/__mockup/%2e%2e%2fnative-bundle.js"])(
    "rejects malformed or escaping paths at %s", async (target) => {
      expect((await get(port, target)).status).toBe(400);
    },
  );
});

describe("Zone Editor publishing integration", () => {
  let root: string;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "editor-build-")); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("builds the existing app at its routed base with resolved public auth configuration", () => {
    const run = jest.fn((_command, args) => {
      put(args[4], "index.html", "<title>Admin tools</title>");
    });
    const output = buildAdminTools({
      staticRoot: root, publishableKey: "pk_test_fixture",
      proxyUrl: "https://app.example.com/api/__clerk", run,
    });
    expect(run).toHaveBeenCalledWith(
      "pnpm", ["exec", "vite", "build", "--outDir", path.join(root, "admin-tools")],
      expect.objectContaining({
        cwd: path.resolve(projectRoot, "../mockup-sandbox"),
        timeout: 180_000,
        env: expect.objectContaining({
          NODE_ENV: "production", BASE_PATH: "/__mockup/",
          PORT: String(require("../../../scripts/dev-ports.json").workflowPorts.canvas),
          VITE_CLERK_PUBLISHABLE_KEY: "pk_test_fixture",
          VITE_CLERK_PROXY_URL: "https://app.example.com/api/__clerk",
        }),
      }),
    );
    expect(fs.existsSync(path.join(output, "index.html"))).toBe(true);
  });

  it("removes stale output and fails when the build omits its document", () => {
    put(root, "admin-tools/index.html", "stale");
    expect(() => buildAdminTools({
      staticRoot: root, publishableKey: "pk_test_fixture", run: jest.fn(),
    })).toThrow(/did not produce index.html/);
  });

  it("propagates a failed editor build instead of shipping Expo alone", () => {
    expect(() => buildAdminTools({
      staticRoot: root, publishableKey: "pk_test_fixture",
      run: () => { throw new Error("Vite failed"); },
    })).toThrow("Vite failed");
  });

  it("includes the editor build in the real publishing entrypoint before completion metadata", () => {
    const source = fs.readFileSync(path.join(projectRoot, "scripts/build.js"), "utf8");
    const sequence = source.slice(source.indexOf("await buildWeb(domain, expoPublicReplId);"));
    expect(sequence.indexOf("buildAdminTools({")).toBeGreaterThan(0);
    expect(sequence.indexOf("buildAdminTools({")).toBeLessThan(sequence.indexOf("writeWebBuildMetadata({"));
  });
});
