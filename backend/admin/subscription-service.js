// Admin: subscription applications (each seller's subscriptionRequests).
import {
  collection,
  getDocs
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";

/** Every seller's subscription requests, each with sellerUid and sellerProfile attached. */
export async function listSubscriptionApplications() {
  const usersSnapshot = await getDocs(
    collection(db, "users")
  );

  const sellerDocuments = usersSnapshot.docs;

  const sellerApplications = await Promise.all(
    sellerDocuments.map(async (sellerDoc) => {
      const sellerUid = sellerDoc.id;
      const sellerProfile = sellerDoc.data();

      try {
        const requestSnapshot = await getDocs(
          collection(
            db,
            "users",
            sellerUid,
            "subscriptionRequests"
          )
        );

        return requestSnapshot.docs.map((requestDoc) => ({
          id: requestDoc.id,
          sellerUid,
          sellerProfile,
          ...requestDoc.data()
        }));

      } catch (error) {
        console.error(
          `Could not load subscription requests for ${sellerUid}:`,
          error
        );

        return [];
      }
    })
  );

  return sellerApplications.flat();
}
