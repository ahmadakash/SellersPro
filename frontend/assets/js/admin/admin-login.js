
import { watchAuthState } from "../../../backend/auth/session-service.js";
import { logoutUser } from "../../../backend/auth/auth-service.js";
import { getVerifiedAdmin, signInAdmin } from "../../../backend/admin/admin-auth-service.js";

const loginForm = document.getElementById("adminLoginForm");
const loginMessage = document.getElementById("loginMessage");
const loginButton = document.getElementById("adminLoginBtn");
const passwordInput = document.getElementById("adminPassword");
const togglePassword = document.getElementById("togglePassword");

function showMessage(message) {
  loginMessage.textContent = message;
  loginMessage.hidden = false;
}

function hideMessage() {
  loginMessage.textContent = "";
  loginMessage.hidden = true;
}

async function verifyAdmin(user) {
  return (await getVerifiedAdmin(user.uid)) !== null;
}

// Existing authenticated user check
watchAuthState(async (user) => {
  if (!user) return;

  try {
    const isAdmin = await verifyAdmin(user);

    if (isAdmin) {
      window.location.replace("dashboard.html");
    } else {
      await logoutUser();
    }
  } catch (error) {
    console.error("Admin verification error:", error);
  }
});

togglePassword.addEventListener("click", () => {
  const isPassword = passwordInput.type === "password";
  passwordInput.type = isPassword ? "text" : "password";

  togglePassword.innerHTML = isPassword
    ? '<i class="bi bi-eye-slash"></i>'
    : '<i class="bi bi-eye"></i>';
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideMessage();

  const email = document.getElementById("adminEmail").value.trim();
  const password = passwordInput.value;

  loginButton.disabled = true;
  loginButton.innerHTML = '<span>Verifying access...</span><i class="bi bi-arrow-repeat"></i>';

  try {
    const credential = await signInAdmin(
      email,
      password
    );

    const isAdmin = await verifyAdmin(credential.user);

    if (!isAdmin) {
      await logoutUser();
      throw new Error("This account is not authorized to access the Admin Panel.");
    }

    window.location.replace("dashboard.html");

  } catch (error) {
    console.error("Admin login error:", error);

    const message = error.code === "auth/invalid-credential"
      ? "Invalid email or password."
      : error.code === "auth/too-many-requests"
        ? "Too many attempts. Please try again later."
        : error.message || "Login failed. Please try again.";

    showMessage(message);

  } finally {
    loginButton.disabled = false;
    loginButton.innerHTML = '<span>Sign in to Admin Panel</span><i class="bi bi-arrow-right"></i>';
  }
});
