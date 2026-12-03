// Admin: platform pricing, document platformSettings/billing.
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";

const pricingRef = doc(db, "platformSettings", "billing");

/** Saved pricing data, or null when Admin has not saved any yet. */
export async function getPlatformPricing() {
  const snapshot = await getDoc(pricingRef);

  return snapshot.exists() ? snapshot.data() : null;
}

/** Save the plan prices and the free order limit. */
export async function savePlatformPricing(admin, { monthlyPrice, yearlyPrice, freeOrderLimit }) {
  await setDoc(pricingRef, {
    monthlyPrice,
    yearlyPrice,
    freeOrderLimit,
    currency: "BDT",
    updatedAt: serverTimestamp(),
    updatedBy: admin.uid,
    updatedByEmail: admin.email || ""
  }, { merge: true });
}
