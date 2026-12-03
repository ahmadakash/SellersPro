// Admin: seller accounts (users/{uid}) and their data.
import {
  collection,
  doc,
  getDoc,
  getDocs
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";
import { docsToList } from "../shared/firestore-helpers.js";

/** All seller profiles as [{ id, ...data }] (unsorted). */
export async function listAllSellers() {
  const snapshot = await getDocs(collection(db, "users"));

  return docsToList(snapshot);
}

/** One seller profile, or null when it does not exist. */
export async function getSellerProfile(sellerUid) {
  const profileSnap = await getDoc(doc(db, "users", sellerUid));

  return profileSnap.exists() ? profileSnap.data() : null;
}

/** One sub-collection of a seller (products, customers, orders ...) as [{ id, ...data }]. */
export async function loadSellerCollection(sellerUid, name) {
  const snapshot = await getDocs(collection(db, "users", sellerUid, name));

  return docsToList(snapshot);
}
