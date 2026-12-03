// Builds dist/ = frontend/ + backend/*.js (at /backend/), which firebase.json serves.
// Runs automatically before "firebase deploy" (hosting.predeploy in firebase.json).
// Manual run:  node scripts/build-hosting.mjs
import fs from "node:fs";
import path from "node:path";

import {
  BACKEND_DIR,
  DIST_DIR,
  FRONTEND_DIR,
  isPublishableBackendFile
} from "./hosting-layout.mjs";

fs.rmSync(DIST_DIR, { recursive: true, force: true });

fs.cpSync(FRONTEND_DIR, DIST_DIR, { recursive: true });

let copied = 0;

fs.cpSync(BACKEND_DIR, path.join(DIST_DIR, "backend"), {
  recursive: true,
  filter: (source) => {
    if (fs.statSync(source).isDirectory()) {
      return !(
        path.dirname(source) === BACKEND_DIR &&
        ["firebase", "functions", "node_modules"].includes(path.basename(source))
      );
    }

    const publish = isPublishableBackendFile(source);
    if (publish) copied += 1;
    return publish;
  }
});

console.log(`dist/ ready: frontend + ${copied} backend scripts`);
