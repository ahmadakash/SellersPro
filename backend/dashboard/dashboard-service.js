// Dashboard numbers: reads the signed-in seller's own collections.
import {
  collection,
  getDocs
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";
import { docsToList } from "../shared/firestore-helpers.js";

async function safeGetDocs(ref, label) {
  try {
    return await getDocs(ref);
  } catch (error) {
    console.error(`Failed to load ${label}:`, error);
    return null;
  }
}

/**
 * Each collection loads on its own, so one failure doesn't block the rest.
 * A collection that failed to load comes back as null.
 */
export async function loadDashboardCollections(uid) {
  const [productsSnapshot, customersSnapshot, ordersSnapshot] =
    await Promise.all([
      safeGetDocs(collection(db, "users", uid, "products"), "products"),
      safeGetDocs(collection(db, "users", uid, "customers"), "customers"),
      safeGetDocs(collection(db, "users", uid, "orders"), "orders")
    ]);

  return {
    products: productsSnapshot ? docsToList(productsSnapshot) : null,
    customers: customersSnapshot ? docsToList(customersSnapshot) : null,
    orders: ordersSnapshot ? docsToList(ordersSnapshot) : null
  };
}
