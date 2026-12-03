// Admin: activity logs (auditLogs collection).
import {
  collection,
  getDocs
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";
import { docsToList } from "../shared/firestore-helpers.js";

/** All audit log entries as [{ id, ...data }] (unsorted). */
export async function listAuditLogs() {
  const snapshot = await getDocs(
    collection(db, "auditLogs")
  );

  return docsToList(snapshot);
}
