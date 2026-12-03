// Admin access: Firestore document adminUsers/{uid} decides who is an Admin.
// (Firestore rules enforce the same thing on the server.)
import {
  doc,
  getDoc
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { signInWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";

import { auth, db } from "../config/firebase.js";

/** Raw adminUsers/{uid} data, or null when the document does not exist. */
export async function getAdminRecord(uid) {
  const snapshot = await getDoc(doc(db, "adminUsers", uid));

  return snapshot.exists() ? snapshot.data() : null;
}

/** The admin's data when the account is an active admin / superadmin, otherwise null. */
export async function getVerifiedAdmin(uid) {
  const admin = await getAdminRecord(uid);

  if (!admin) return null;

  return admin.active === true &&
    ["superadmin", "admin"].includes(admin.role)
    ? admin
    : null;
}

/** Email + password sign-in for the Admin Panel. Returns the Firebase credential. */
export function signInAdmin(email, password) {
  return signInWithEmailAndPassword(
    auth,
    email,
    password
  );
}
