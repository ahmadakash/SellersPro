// Seller profile: Firestore document users/{uid}.
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";

/** The seller's profile data, or null when the profile document does not exist. */
export async function getUserProfile(uid) {
  const snapshot = await getDoc(doc(db, "users", uid));

  return snapshot.exists() ? snapshot.data() : null;
}

/** Updates the given profile fields and stamps updatedAt. */
export async function updateUserProfile(uid, fields) {
  await updateDoc(doc(db, "users", uid), {
    ...fields,
    updatedAt: serverTimestamp()
  });
}

/* ---------- Settings page ---------- */

/** Update the profile when it exists, otherwise create it with the fallback fields. */
async function saveProfileFields(uid, updates, fieldsIfNew) {
  const ref = doc(db, "users", uid);
  const snapshot = await getDoc(ref);

  if (snapshot.exists()) {
    await updateDoc(ref, updates);
  } else {
    await setDoc(ref, {
      ...updates,
      ...fieldsIfNew
    });
  }
}

/** Settings > Business information. Returns the fields that were saved. */
export async function saveBusinessProfile(user, { businessName, ownerName, phone, address }) {
  const updates = {
    businessName,
    name: ownerName,
    fullName: ownerName,
    phone,
    businessAddress: address,
    updatedAt: serverTimestamp()
  };

  await saveProfileFields(user.uid, updates, {
    email: user.email || ""
  });

  return updates;
}

/** Settings > Account information. Returns the fields that were saved. */
export async function saveAccountName(user, name) {
  const updates = {
    name,
    fullName: name,
    updatedAt: serverTimestamp()
  };

  await saveProfileFields(user.uid, updates, {
    email: user.email || "",
    businessName: "",
    phone: ""
  });

  return updates;
}

/** Settings > Notification preferences. */
export async function saveNotificationPreferences(user, notificationPreferences) {
  const ref = doc(db, "users", user.uid);
  const snapshot = await getDoc(ref);

  if (snapshot.exists()) {
    await updateDoc(ref, {
      notificationPreferences,
      updatedAt: serverTimestamp()
    });
  } else {
    await setDoc(ref, {
      email: user.email || "",
      notificationPreferences,
      updatedAt: serverTimestamp()
    });
  }
}

/** Analytics page: saves name, business name and phone, creating the profile if it is missing. */
export async function saveProfileBasicsMerged(uid, { name, businessName, phone }) {
  await setDoc(
    doc(db, "users", uid),
    { name, businessName, phone, updatedAt: serverTimestamp() },
    { merge: true }
  );
}
