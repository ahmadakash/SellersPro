// Admin dashboard: platform-wide numbers.
import {
  collection,
  getDocs,
  query,
  where
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";
import { docsToList } from "../shared/firestore-helpers.js";

/* Change this if your payment requests live in a different collection */
const PAYMENT_COLLECTION = "payments";

/**
 * Settled results of [all sellers, number of pending payment requests].
 * The sellers value is [{ id, ...data }], the pending value is a count.
 */
export function loadPlatformStats() {
  return Promise.allSettled([
    getDocs(collection(db, "users")).then(docsToList),
    getDocs(
      query(collection(db, PAYMENT_COLLECTION), where("status", "==", "pending"))
    ).then((snapshot) => snapshot.size)
  ]);
}
