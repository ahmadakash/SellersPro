// Plan status: reads the seller profile and turns an expired Pro plan into Free.
import {
  doc,
  getDoc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";

function getDate(value) {
  if (!value) return null;

  if (typeof value.toDate === "function") {
    return value.toDate();
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
}

async function expireSubscription(profileRef, profile) {
  const plan = String(profile.plan || "").toLowerCase();

  const status = String(
    profile.subscriptionStatus || ""
  ).toLowerCase();

  const endDate = getDate(
    profile.subscriptionEnd ||
    profile.subscriptionEndDate ||
    profile.currentPeriodEnd
  );

  const isExpired =
    plan === "pro" &&
    status === "active" &&
    endDate !== null &&
    endDate.getTime() <= Date.now();

  if (!isExpired) return profile;

  await updateDoc(profileRef, {
    plan: "free",
    subscriptionStatus: "expired",
    updatedAt: serverTimestamp()
  });

  return {
    ...profile,
    plan: "free",
    subscriptionStatus: "expired"
  };
}

/**
 * The seller profile, with an expired Pro plan automatically changed to Free.
 * Returns null when the profile document does not exist.
 */
export async function loadSellerPlanProfile(uid) {
  const profileRef = doc(db, "users", uid);

  const snapshot = await getDoc(profileRef);

  if (!snapshot.exists()) return null;

  let profile = snapshot.data();

  // Automatically change expired Pro profile to Free
  // when the seller loads a page using this service.
  profile = await expireSubscription(profileRef, profile);

  return profile;
}
