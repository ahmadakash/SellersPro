/*
 * Seller pages: only signed-in users with a VERIFIED email may stay.
 * (Firestore rules enforce the same thing on the server.)
 */

import { guardVerifiedEmail } from "../../../backend/auth/session-service.js";

guardVerifiedEmail(() => {
  window.location.replace("../auth/login.html?verify=1");
});
