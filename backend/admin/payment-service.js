// Admin: Pro payment requests.
//   payments/{paymentId}                          -> main payment document
//   users/{sellerUid}/subscriptionRequests/{id}   -> the seller's copy (kept in sync)
import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  writeBatch
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";

/** All payments, each with its seller's profile attached as sellerProfile. */
export async function listPaymentsWithSellers() {
  // Main payment data source:
  // Firestore > payments
  const paymentSnapshot = await getDocs(
    collection(db, "payments")
  );

  const paymentDocuments = paymentSnapshot.docs;

  // Attach the relevant seller profile to each payment.
  return Promise.all(
    paymentDocuments.map(async (paymentDoc) => {
      const paymentData = paymentDoc.data();
      const sellerUid = paymentData.sellerUid;

      let sellerProfile = {};

      if (sellerUid) {
        try {
          const sellerSnap = await getDoc(
            doc(db, "users", sellerUid)
          );

          if (sellerSnap.exists()) {
            sellerProfile = sellerSnap.data();
          }
        } catch (error) {
          console.warn(
            `Could not load seller profile: ${sellerUid}`,
            error
          );
        }
      }

      return {
        id: paymentDoc.id,
        ...paymentData,
        sellerUid,
        sellerProfile
      };
    })
  );
}

/**
 * Approve or reject a payment. The payment, its seller copy and (when approved)
 * the seller's Pro plan are updated together: all succeed or all fail.
 */
export async function reviewPayment({ paymentId, payment, decision, reason, adminUid }) {
  const paymentRef = doc(db, "payments", paymentId);

  const subscriptionRequestRef = doc(
    db,
    "users",
    payment.sellerUid,
    "subscriptionRequests",
    paymentId
  );

  // Confirm the mirrored subscription request exists.
  const requestSnap = await getDoc(subscriptionRequestRef);

  if (!requestSnap.exists()) {
    throw new Error(
      "Subscription request mirror was not found. No changes were made."
    );
  }

  const batch = writeBatch(db);

  const reviewData = {
    status: decision,
    verifiedAt: serverTimestamp(),
    verifiedBy: adminUid
  };

  if (decision === "approved") {
    const sellerRef = doc(db, "users", payment.sellerUid);
    const sellerSnap = await getDoc(sellerRef);

    if (!sellerSnap.exists()) {
      throw new Error("Seller account was not found.");
    }

    const billingCycle = String(
      payment.billingCycle || ""
    ).toLowerCase();

    if (!["monthly", "yearly"].includes(billingCycle)) {
      throw new Error("Invalid subscription billing cycle.");
    }

    const startDate = new Date();
    const endDate = new Date(startDate);

    if (billingCycle === "monthly") {
      endDate.setMonth(endDate.getMonth() + 1);
    } else {
      endDate.setFullYear(endDate.getFullYear() + 1);
    }

    reviewData.subscriptionStart = serverTimestamp();
    reviewData.subscriptionEnd = endDate;

    // Activate seller's Pro subscription.
    batch.update(sellerRef, {
      plan: "pro",
      subscriptionStatus: "active",
      subscriptionStart: serverTimestamp(),
      subscriptionEnd: endDate,
      billingCycle,
      updatedAt: serverTimestamp()
    });
  }

  if (decision === "rejected") {
    reviewData.rejectionReason = reason.trim();
  }

  // Update the main payment document.
  batch.update(paymentRef, reviewData);

  // Update the mirrored subscription request.
  batch.update(subscriptionRequestRef, reviewData);

  // All updates succeed together or fail together.
  await batch.commit();
}
