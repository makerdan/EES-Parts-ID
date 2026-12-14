/**
 * Standalone production server for Expo static builds.
 *
 * Serves the output of build.js (static-build/) with two special routes:
 * - GET / or /manifest with expo-platform header → platform manifest JSON
 * - GET / without expo-platform → landing page HTML
 * Everything else falls through to static file serving from ./static-build/.
 *
 * Zero external dependencies — uses only Node.js built-ins (http, fs, path).
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const { preflightWebArtifact } = require("../scripts/web-artifact-preflight");
const { serveAdminTools } = require("./admin-tools-static");

const STATIC_ROOT = path.resolve(
  process.env.PARTS_ID_STATIC_ROOT || path.resolve(__dirname, "..", "static-build"),
);
const TEMPLATE_PATH = path.resolve(__dirname, "templates", "landing-page.html");
const basePath = (process.env.BASE_PATH || "/").replace(/\/+$/, "");
const SERVER_MODE =
  process.env.PARTS_ID_SERVER_MODE ||
  (process.env.NODE_ENV === "development" ? "development" : "production");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".map": "application/json",
};

function getAppName() {
  try {
    const appJsonPath = path.resolve(__dirname, "..", "app.json");
    const appJson = JSON.parse(fs.readFileSync(appJsonPath, "utf-8"));
    return appJson.expo?.name || "App Landing Page";
  } catch {
    return "App Landing Page";
  }
}

function serveManifest(platform, res) {
  const manifestPath = path.join(STATIC_ROOT, platform, "manifest.json");

  if (!fs.existsSync(manifestPath)) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(
      JSON.stringify({ error: `Manifest not found for platform: ${platform}` }),
    );
    return;
  }

  const manifest = fs.readFileSync(manifestPath, "utf-8");
  res.writeHead(200, {
    "content-type": "application/json",
    "expo-protocol-version": "1",
    "expo-sfv-version": "0",
  });
  res.end(manifest);
}

function serveLandingPage(req, res, landingPageTemplate, appName) {
  const forwardedProto = req.headers["x-forwarded-proto"];
  const protocol = forwardedProto || "https";
  const host = req.headers["x-forwarded-host"] || req.headers["host"];
  const baseUrl = `${protocol}://${host}`;
  const expsUrl = `${host}`;

  const html = landingPageTemplate
    .replace(/BASE_URL_PLACEHOLDER/g, baseUrl)
    .replace(/EXPS_URL_PLACEHOLDER/g, expsUrl)
    .replace(/APP_NAME_PLACEHOLDER/g, appName);

  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
}

const WEB_ROOT = path.join(STATIC_ROOT, "web");

function serveFile(filePath, res) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  res.writeHead(200, { "content-type": contentType });
  res.end(fs.readFileSync(filePath));
}

/**
 * Serve a browser request from the Expo web build (static-build/web/).
 * Falls through to native static files (for Expo Go asset downloads),
 * then falls back to the Expo Go landing page only in explicit development
 * mode if no web build exists.
 */
function serveWebOrFallback(urlPath, req, res, landingPageTemplate, appName) {
  const safePath = path.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, "");
  const webIndexPath = path.join(WEB_ROOT, "index.html");

  // 1. Exact match in web build directory
  if (fs.existsSync(webIndexPath)) {
    const webFilePath = path.join(WEB_ROOT, safePath);
    if (
      webFilePath.startsWith(WEB_ROOT) &&
      fs.existsSync(webFilePath) &&
      fs.statSync(webFilePath).isFile()
    ) {
      return serveFile(webFilePath, res);
    }
  }

  // 2. Native static files — checked BEFORE SPA fallback so Expo Go bundle/asset
  //    requests (which lack expo-platform headers) are served correctly even when
  //    a web build exists.
  const staticFilePath = path.join(STATIC_ROOT, safePath);
  if (
    staticFilePath.startsWith(STATIC_ROOT) &&
    fs.existsSync(staticFilePath) &&
    fs.statSync(staticFilePath).isFile()
  ) {
    return serveFile(staticFilePath, res);
  }

  // 3. SPA fallback — serve index.html for client-side routes
  if (fs.existsSync(webIndexPath)) {
    return serveFile(webIndexPath, res);
  }

  // 4. No web build — the landing page is a development-only fallback.
  if (SERVER_MODE === "development") {
    return serveLandingPage(req, res, landingPageTemplate, appName);
  }

  res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
  res.end("Web artifact is unavailable.");
}

const landingPageTemplate = fs.readFileSync(TEMPLATE_PATH, "utf-8");
const appName = getAppName();

const devPorts = require("../../../scripts/dev-ports.json");
const API_PORT = parseInt(
  process.env.API_SERVER_PORT || String(devPorts.NATIVE_API_DEV_PORT),
  10,
);
const API_PROXY_TIMEOUT_MS = parsePositiveInteger(
  process.env.API_PROXY_TIMEOUT_MS,
  30_000,
);

function parsePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

try {
  preflightWebArtifact({ staticRoot: STATIC_ROOT, mode: SERVER_MODE });
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

/**
 * Forward /api/* requests to the API server running on localhost:API_PORT.
 * Streams status, headers, and body back to the client unchanged.
 */
function proxyToApiServer(pathname, search, req, res) {
  const target = `http://localhost:${API_PORT}${pathname}${search}`;
  const options = {
    hostname: "localhost",
    port: API_PORT,
    path: `${pathname}${search}`,
    method: req.method,
    headers: { ...req.headers, host: `localhost:${API_PORT}` },
  };

  let proxyReq;
  let upstreamResponse;
  let deadlineId;
  let drainHandler;
  let aborted = false;

  const clearDeadline = () => {
    if (deadlineId) {
      clearTimeout(deadlineId);
      deadlineId = undefined;
    }
  };

  const sendError = (status, message) => {
    if (res.headersSent || res.destroyed) return;
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: message }));
  };

  const abortUpstream = (error) => {
    if (aborted) return;
    aborted = true;
    clearDeadline();
    if (drainHandler) {
      res.off("drain", drainHandler);
      drainHandler = undefined;
    }
    req.unpipe(proxyReq);
    if (upstreamResponse && !upstreamResponse.destroyed) {
      upstreamResponse.unpipe(res);
      upstreamResponse.destroy(error);
    }
    if (proxyReq && !proxyReq.destroyed) {
      proxyReq.destroy(error);
    }
  };

  const armDeadline = () => {
    clearDeadline();
    deadlineId = setTimeout(() => {
      const error = new Error(`API proxy timed out after ${API_PROXY_TIMEOUT_MS} ms`);
      console.error(`[serve] API proxy timeout (${target}):`, error.message);
      abortUpstream(error);
      if (!res.headersSent) {
        sendError(504, "API server timed out");
      } else if (!res.destroyed) {
        res.destroy(error);
      }
    }, API_PROXY_TIMEOUT_MS);
  };

  proxyReq = http.request(options, (proxyRes) => {
    upstreamResponse = proxyRes;
    res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
    armDeadline();
    proxyRes.on("data", (chunk) => {
      if (aborted || res.destroyed) return;

      if (!res.write(chunk)) {
        // A slow downstream can pause the upstream stream for longer than the
        // inactivity deadline. The response is still active while waiting for
        // the writable side to drain, so only resume the deadline after that.
        clearDeadline();
        proxyRes.pause();
        drainHandler = () => {
          drainHandler = undefined;
          if (aborted || res.destroyed || proxyRes.destroyed) return;
          armDeadline();
          proxyRes.resume();
        };
        res.once("drain", drainHandler);
      } else {
        armDeadline();
      }
    });
    proxyRes.on("end", () => {
      clearDeadline();
      if (!res.destroyed && !res.writableEnded) res.end();
    });
    proxyRes.on("error", (err) => {
      clearDeadline();
      if (!res.headersSent && !res.destroyed) {
        console.error(`[serve] API proxy response error (${target}):`, err.message);
        sendError(502, "API server unavailable");
      } else if (!res.destroyed) {
        res.destroy(err);
      }
    });
    proxyRes.on("close", () => {
      if (proxyRes.complete || aborted) return;

      const error = new Error("API server closed before completing response");
      console.error(`[serve] API proxy incomplete response (${target}):`, error.message);
      abortUpstream(error);
      if (!res.headersSent) {
        sendError(502, "API server closed before completing response");
      } else if (!res.destroyed) {
        res.destroy(error);
      }
    });
  });

  proxyReq.on("error", (err) => {
    clearDeadline();
    if (!aborted) {
      console.error(`[serve] API proxy error (${target}):`, err.message);
      sendError(502, "API server unavailable");
    }
  });

  armDeadline();

  res.on("close", () => {
    if (!res.writableEnded && !aborted) {
      abortUpstream(new Error("downstream response closed"));
    }
  });

  req.on("aborted", () => {
    if (!aborted) {
      abortUpstream(new Error("downstream request aborted"));
    }
  });

  req.on("close", () => {
    // `aborted` is the usual signal for an incomplete incoming request, but
    // close is also needed when the client disappears before Node emits it.
    if (!req.complete && !aborted) {
      abortUpstream(new Error("downstream request closed"));
    }
  });

  req.pipe(proxyReq, { end: true });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  let pathname = url.pathname;

  if (basePath && pathname.startsWith(basePath)) {
    pathname = pathname.slice(basePath.length) || "/";
  }

  // Proxy /api/* requests to the API server
  if (pathname.startsWith("/api/")) {
    return proxyToApiServer(pathname, url.search, req, res);
  }

  // Native Expo Go manifest requests always take priority
  const platform = req.headers["expo-platform"];
  if ((platform === "ios" || platform === "android") &&
      (pathname === "/" || pathname === "/manifest")) {
    return serveManifest(platform, res);
  }

  if (serveAdminTools(pathname, req, res, STATIC_ROOT, serveFile)) return;

  serveWebOrFallback(pathname, req, res, landingPageTemplate, appName);
});

if (!process.env.PORT) {
  console.error(
    "[serve] PORT environment variable is required; refusing to fall back to an unregistered port.",
  );
  process.exit(1);
}
const port = parseInt(process.env.PORT, 10);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error(`[serve] Invalid PORT value: "${process.env.PORT}"`);
  process.exit(1);
}

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `[serve] Port ${port} is already in use. ` +
        `Kill the process holding it (node ../../scripts/free-ports.mjs ${port}) and retry.`,
    );
  } else {
    console.error(`[serve] Server error:`, err);
  }
  process.exit(1);
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Serving static Expo build on port ${port}`);
});
