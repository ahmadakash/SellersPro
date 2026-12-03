// Seller notifications: Firestore collection users/{uid}/notifications.
import {
  collection,
  doc,
  onSnapshot,
  query,
  orderBy,
  limit,
  serverTimestamp,
  updateDoc
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";
import { docsToList } from "../shared/firestore-helpers.js";

/**
 * Live list of the newest 30 notifications.
 * onData(list) runs on every change, onError(error) if the listener fails.
 * Returns the function that stops the listener.
 */
export function subscribeToNotifications(uid, onData, onError) {
  const notificationsRef = collection(
    db,
    "users",
    uid,
    "notifications"
  );

  const notificationsQuery = query(
    notificationsRef,
    orderBy("createdAt", "desc"),
    limit(30)
  );

  return onSnapshot(
    notificationsQuery,
    (snapshot) => {
      onData(docsToList(snapshot));
    },
    onError
  );
}

export async function markNotificationRead(uid, notificationId) {
  await updateDoc(
    doc(
      db,
      "users",
      uid,
      "notifications",
      notificationId
    ),
    {
      read: true,
      readAt: serverTimestamp()
    }
  );
}

export async function markNotificationsRead(uid, notificationIds) {
  await Promise.all(
    notificationIds.map((notificationId) =>
      updateDoc(
        doc(
          db,
          "users",
          uid,
          "notifications",
          notificationId
        ),
        {
          read: true,
          readAt: serverTimestamp()
        }
      )
    )
  );
}
