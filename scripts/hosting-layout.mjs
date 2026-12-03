// Shared by build-hosting.mjs and dev-server.mjs.
//
// Firebase Hosting can only serve ONE folder, but the code is split in two:
//   frontend/  -> pages, CSS, UI scripts   (served at  /)
//   backend/   -> Firebase + Firestore code (served at  /backend/)
// Only the browser-side JavaScript of backend/ is published. Firestore rules
// and Cloud Functions are never copied.
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const FRONTEND_DIR = path.join(ROOT, "frontend");
export const BACKEND_DIR = path.join(ROOT, "backend");
export const DIST_DIR = path.join(ROOT, "dist");

/** Folders inside backend/ that must never be published. */
export const BACKEND_PRIVATE_DIRS = ["firebase", "functions", "node_modules"];

/** Is this file inside backend/ allowed to be published? (only .js, not in a private folder) */
export function isPublishableBackendFile(absolutePath) {
  const relative = path.relative(BACKEND_DIR, absolutePath);

  if (relative.startsWith("..") || path.isAbsolute(relative)) return false;

  const parts = relative.split(path.sep);

  if (BACKEND_PRIVATE_DIRS.includes(parts[0])) return false;
  if (parts.some((part) => part.startsWith("."))) return false;

  return absolutePath.endsWith(".js");
}
