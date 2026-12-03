// Pro subscription: platform prices, the seller's payment requests and their history.
//
// Firestore:
//   platformSettings/billing                          -> prices and free order limit (set by Admin)
//   payments/{paymentId}                              -> payment requests (reviewed by Admin)
//   users/{uid}/subscriptionRequests/{paymentId}      -> the seller's own copy of each request
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  writeBatch,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";
import { docsToList } from "../shared/firestore-helpers.js";

/** Raw platformSettings/billing data, or null when Admin has not saved prices yet. */
export async function getBillingSettings() {
  const settingsRef = doc(db, "platformSettings", "billing");
  const snapshot = await getDoc(settingsRef);

  return snapshot.exists() ? snapshot.data() : null;
}

/** All payment requests of this seller as [{ id, ...data }] (unsorted). */
export async function listSellerPayments(uid) {
  const paymentsQuery = query(
    collection(db, "payments"),
    where("sellerUid", "==", uid)
  );

  const snapshot = await getDocs(paymentsQuery);

  return docsToList(snapshot);
}

/**
 * Save a pending Pro payment request: the main payment document and the
 * seller's own copy are written together (both succeed or both fail).
 */
export async function createPaymentRequest(
  user,
  sellerProfile,
  { billingCycle, amount, currency, paymentMethod, senderNumber, transactionId }
) {
  const paymentRef = doc(collection(db, "payments"));
  const requestRef = doc(
    db,
    "users",
    user.uid,
    "subscriptionRequests",
    paymentRef.id
  );

  const paymentData = {
    sellerUid: user.uid,
    sellerName:
      sellerProfile.name ||
      sellerProfile.fullName ||
      user.displayName ||
      "Seller",
    sellerEmail: user.email || sellerProfile.email || "",

    plan: "Pro",
    billingCycle,
    amount,
    currency,

    paymentMethod,
    senderNumber,
    transactionId,

    status: "pending",
    submittedAt: serverTimestamp(),

    subscriptionStart: null,
    subscriptionEnd: null,
    verifiedAt: null,
    verifiedBy: null
  };

  const requestData = {
    paymentId: paymentRef.id,
    sellerUid: user.uid,
    sellerName: paymentData.sellerName,
    sellerEmail: paymentData.sellerEmail,

    plan: paymentData.plan,
    billingCycle: paymentData.billingCycle,
    amount: paymentData.amount,
    currency: paymentData.currency,

    paymentMethod: paymentData.paymentMethod,
    senderNumber: paymentData.senderNumber,
    transactionId: paymentData.transactionId,

    status: "pending",
    createdAt: serverTimestamp(),
    submittedAt: serverTimestamp()
  };

  const batch = writeBatch(db);
  batch.set(paymentRef, paymentData);
  batch.set(requestRef, requestData);

  await batch.commit();
}
