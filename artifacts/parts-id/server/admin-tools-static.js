"use strict";

const fs = require("fs");
const path = require("path");

const PREFIX = "/__mockup";
const CLIENT_ROUTES = /^\/(?:zone-editor\/?|warehouse-map\/?|anchor-calibration\/?|sign-in(?:\/.*)?|sign-up(?:\/.*)?)?$/;

/**
 * Return true for owned requests, including errors, so the Expo SPA can never
 * mask an unavailable editor or a missing editor asset.
 */
function serveAdminTools(pathname, req, res, staticRoot, serveFile) {
  if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) return false;

  const error = (status, message) => {
    res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
    res.end(message);
    return true;
  };
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return error(405, "Method not allowed.");
  }

  let relative;
  try {
    relative = decodeURIComponent(pathname.slice(PREFIX.length) || "/");
  } catch {
    return error(400, "Invalid admin-tools path.");
  }
  if (relative.includes("\0") || relative.includes("\\") ||
      relative.split("/").includes("..")) {
    return error(400, "Invalid admin-tools path.");
  }

  const root = path.join(staticRoot, "admin-tools");
  const index = path.join(root, "index.html");
  if (!fs.existsSync(index)) return error(503, "Admin tools are unavailable.");

  const file = path.resolve(root, `.${relative}`);
  const isInside = (candidate, parent) => candidate.startsWith(`${parent}${path.sep}`);
  if (!isInside(file, root) && file !== root) return error(400, "Invalid admin-tools path.");
  if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    // Build output must not expose files outside its directory through symlinks.
    if (!isInside(fs.realpathSync(file), fs.realpathSync(root))) {
      return error(404, "Admin-tools file not found.");
    }
    serveFile(file, res);
    return true;
  }
  if (CLIENT_ROUTES.test(relative)) {
    serveFile(index, res);
    return true;
  }
  return error(404, "Admin-tools file not found.");
}

module.exports = { serveAdminTools };
