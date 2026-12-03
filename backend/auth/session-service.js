// Session service: who is signed in, and reacting to sign-in / sign-out.
// Frontend pages use these functions instead of touching Firebase Auth directly.
import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";

import { auth } from "../config/firebase.js";

/** Calls callback(user) now and on every sign-in / sign-out. Returns the unsubscribe function. */
export function watchAuthState(callback) {
  return onAuthStateChanged(auth, callback);
}

/** The user that is signed in right now (or null). */
export function getCurrentUser() {
  return auth.currentUser;
}

/** Resolves when Firebase has finished restoring the saved session (undefined on very old SDKs). */
export function whenAuthReady() {
  return auth.authStateReady?.();
}

/**
 * Seller pages: only signed-in users with a VERIFIED email may stay.
 * (Firestore rules enforce the same thing on the server.)
 * onRejected() runs after an unverified session has been signed out.
 */
export function guardVerifiedEmail(onRejected) {
  onAuthStateChanged(auth, async (user) => {
    if (!user || user.emailVerified) return;

    // The link may have been opened after this session started: refresh once.
    try {
      await user.reload();
      await user.getIdToken(true);
    } catch (error) {
      console.warn("Could not refresh verification state:", error);
    }

    if (auth.currentUser && auth.currentUser.emailVerified) return;

    await signOut(auth).catch(() => {});
    onRejected();
  });
}
