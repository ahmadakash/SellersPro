// Local preview that serves the SAME layout as Firebase Hosting, without a build:
//   /backend/*  -> backend/*.js
//   everything else -> frontend/*
// Run:  node scripts/dev-server.mjs   (default http://localhost:5000, or PORT=3000)
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

import {
  BACKEND_DIR,
  FRONTEND_DIR,
  isPublishableBackendFile
} from "./hosting-layout.mjs";

const PORT = Number(process.env.PORT) || 5000;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff"
};

function resolveFile(urlPath) {
  let pathname;

  try {
    pathname = decodeURIComponent(urlPath.split("?")[0].split("#")[0]);
  } catch {
    return null;
  }

  if (pathname.startsWith("/backend/")) {
    const file = path.join(BACKEND_DIR, pathname.slice("/backend/".length));
    return isPublishableBackendFile(file) ? file : null;
  }

  let file = path.join(FRONTEND_DIR, pathname);

  if (path.relative(FRONTEND_DIR, file).startsWith("..")) return null;

  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    file = path.join(file, "index.html");
  }

  return file;
}

http
  .createServer((request, response) => {
    const file = resolveFile(request.url || "/");

    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }

    response.writeHead(200, {
      "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    fs.createReadStream(file).pipe(response);
  })
  .listen(PORT, () => {
    console.log(`SellersPro dev server: http://localhost:${PORT}/pages/auth/login.html`);
  });
