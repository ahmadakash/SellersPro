// Order requests sent by customers through the Smart Order Link.
// Firestore: publicStores/{sellerUid}/orderRequests/{id}
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  getDocs
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";
import { docsToList } from "../shared/firestore-helpers.js";
import { getDateValue, monthKeyOf } from "../shared/date-helpers.js";
import { listProducts } from "../products/product-service.js";
import { listCustomers } from "../customers/customer-service.js";

/**
 * Live list of the seller's order requests (at most maxRequests).
 * onData(list) runs on every change, onError(error) if the listener fails.
 * Returns the function that stops the listener.
 */
export function subscribeToOrderRequests(uid, maxRequests, onData, onError) {
  return onSnapshot(
    query(collection(db, "publicStores", uid, "orderRequests"), limit(maxRequests)),
    (snapshot) => {
      onData(docsToList(snapshot));
    },
    onError
  );
}

/**
 * Public order form: a customer sends a new request to the store.
 * Returns the id of the new request.
 */
export async function submitOrderRequest(
  storeId,
  { customerName, customerPhone, customerEmail, customerAddress, deliveryArea, notes, items }
) {
  const reference = await addDoc(
    collection(db, "publicStores", storeId, "orderRequests"),
    {
      customerName,
      customerPhone,
      customerEmail,
      customerAddress,
      deliveryArea,
      notes,
      items,
      status: "new",
      createdAt: serverTimestamp()
    }
  );

  return reference.id;
}

const FREE_MONTHLY_ORDER_LIMIT = 10;
export const MAX_LINE_QTY = 100;

const userCollection = (uid, name) => collection(db, "users", uid, name);
const userDocument = (uid, name, id) => doc(db, "users", uid, name, id);
const requestDocument = (uid, id) =>
  doc(db, "publicStores", uid, "orderRequests", id);

/* ---------- request / customer rules ---------- */

const normalizePhone = (value) => {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
};

const normalizeEmail = (value) => String(value || "").trim().toLowerCase();

/**
 * Same person = same phone number OR same email.
 * Phone is compared by its last 10 digits (so 01712..., +88 01712... and 880 1712... match).
 * Phone match wins over email match. Empty values never match.
 */
export function findExistingCustomer(list, { phone, email }) {
  const phoneKey = normalizePhone(phone);
  const emailKey = normalizeEmail(email);

  if (phoneKey.length >= 7) {
    const byPhone = list.find((customer) => normalizePhone(customer.phone) === phoneKey);
    if (byPhone) return { customer: byPhone, by: "phone number" };
  }

  if (emailKey) {
    const byEmail = list.find((customer) => normalizeEmail(customer.email) === emailKey);
    if (byEmail) return { customer: byEmail, by: "email" };
  }

  return null;
}

/** Never trust request data: keep only well-formed lines, merge duplicates. */
export function cleanRequestItems(request) {
  const merged = new Map();

  (Array.isArray(request.items) ? request.items : []).forEach((item) => {
    const productId = typeof item?.productId === "string" ? item.productId : "";
    const quantity = Number(item?.quantity);

    if (!productId || !Number.isInteger(quantity) || quantity < 1) return;

    const entry = merged.get(productId) || {
      productId,
      quantity: 0,
      fallbackName: String(item.productName || "").slice(0, 120)
    };

    entry.quantity = Math.min(MAX_LINE_QTY, entry.quantity + quantity);
    merged.set(productId, entry);
  });

  return [...merged.values()];
}

/* ---------- plan check (same rule as the manual order form) ---------- */

async function syncExpiredSubscription(uid) {
  const profileRef = doc(db, "users", uid);

  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(profileRef);
    if (!snapshot.exists()) throw new Error("Seller profile not found.");

    const profile = snapshot.data();
    const plan = String(profile.plan || "free").toLowerCase();
    const status = String(profile.subscriptionStatus || "").toLowerCase();
    const expiry = getDateValue(
      profile.subscriptionEnd || profile.subscriptionEndDate || profile.currentPeriodEnd
    );

    const validPro =
      plan === "pro" && status === "active" && expiry && expiry.getTime() > Date.now();

    if (plan === "pro" && !validPro) {
      const newStatus = status === "active" ? "expired" : (status || "inactive");

      transaction.update(profileRef, {
        plan: "free",
        subscriptionStatus: newStatus,
        updatedAt: serverTimestamp()
      });
    }

    return profile;
  });
}

/* ---------- data ---------- */

/** Fresh products and customers of the seller, each as [{ id, ...data }]. */
export async function loadSellerCollections(uid) {
  const [products, customers] = await Promise.all([
    listProducts(uid),
    listCustomers(uid)
  ]);

  return { products, customers };
}

/** Reject = delete the request. */
export async function rejectOrderRequest(uid, requestId) {
  await deleteDoc(requestDocument(uid, requestId));
}

/**
 * Approve = ONE atomic transaction: create order + items, add (or reuse) customer,
 * reduce stock, count monthly usage (Free plan limit), notify, delete request.
 *
 * rows      : the reviewed lines [{ productId, quantity, unitPrice }]
 * customers : the seller's customers, used to find an existing one
 * Returns { orderNumber, customerResult }.
 */
export async function approveOrderRequest(uid, { requestId, rows, deliveryCharge, customers }) {
  await syncExpiredSubscription(uid);

  const profileRef = doc(db, "users", uid);
  const monthKey = monthKeyOf(new Date());

  const ordersSnapshot = await getDocs(userCollection(uid, "orders"));
  const existingMonthlyCount = ordersSnapshot.docs.filter((item) => {
    const created = getDateValue(item.data().createdAt);
    return created && monthKeyOf(created) === monthKey;
  }).length;

  const requestRef = requestDocument(uid, requestId);
  const orderRef = doc(userCollection(uid, "orders"));
  const itemRefs = rows.map(() => doc(collection(orderRef, "items")));

  const quantityByProduct = new Map();
  rows.forEach((row) => {
    quantityByProduct.set(
      row.productId,
      (quantityByProduct.get(row.productId) || 0) + row.quantity
    );
  });

  let createdOrderNumber = "";
  let customerResult = null;

  await runTransaction(db, async (transaction) => {
    /* ---- all reads first ---- */
    const requestSnap = await transaction.get(requestRef);

    if (!requestSnap.exists()) {
      throw new Error("This request was already approved or removed.");
    }

    const request = requestSnap.data();
    const allowedIds = new Set(cleanRequestItems(request).map((item) => item.productId));

    if (rows.some((row) => !allowedIds.has(row.productId))) {
      throw new Error("Items do not match the customer's request. Reopen the request.");
    }

    const profileSnap = await transaction.get(profileRef);
    if (!profileSnap.exists()) throw new Error("Seller profile not found.");

    const profile = profileSnap.data();
    const plan = String(profile.plan || "free").toLowerCase();
    const status = String(profile.subscriptionStatus || "").toLowerCase();
    const expiry = getDateValue(
      profile.subscriptionEnd || profile.subscriptionEndDate || profile.currentPeriodEnd
    );

    const proActive =
      plan === "pro" && status === "active" && expiry !== null && expiry.getTime() > Date.now();

    if (plan === "pro" && !proActive) {
      throw new Error(
        "Your Pro subscription has expired. Your account was switched to Free. Please approve again."
      );
    }

    const storedCount =
      profile.orderUsageMonth === monthKey ? Number(profile.monthlyOrderCount) || 0 : 0;
    const monthCount = Math.max(existingMonthlyCount, storedCount);

    if (!proActive && monthCount >= FREE_MONTHLY_ORDER_LIMIT) {
      const error = new Error(
        `Free plan limit reached (${FREE_MONTHLY_ORDER_LIMIT} orders this month). The request stays in your inbox.`
      );
      error.upgrade = true;
      throw error;
    }

    const prefs = profile.notificationPreferences || {};
    const productSnaps = new Map();

    for (const [productId, needed] of quantityByProduct.entries()) {
      const productRef = userDocument(uid, "products", productId);
      const snap = await transaction.get(productRef);

      if (!snap.exists()) {
        throw new Error("A product in this request no longer exists. Remove that line.");
      }

      const data = snap.data();
      const available = Number(data.stock) || 0;

      if (available < needed) {
        throw new Error(
          `Insufficient stock for "${data.name || "a product"}". Available: ${available}.`
        );
      }

      productSnaps.set(productId, { ref: productRef, data, available });
    }

    const found = findExistingCustomer(customers, {
      phone: request.customerPhone,
      email: request.customerEmail
    });

    const customerRef = found
      ? userDocument(uid, "customers", found.customer.id)
      : doc(userCollection(uid, "customers"));

    const customerSnap = found ? await transaction.get(customerRef) : null;
    const customerExists = Boolean(customerSnap && customerSnap.exists());

    customerResult = {
      id: customerRef.id,
      created: !customerExists,
      name: String(request.customerName || "").trim(),
      existingName: found ? (found.customer.name || "Unnamed") : "",
      by: found ? found.by : ""
    };

    /* ---- writes ---- */
    const now = serverTimestamp();

    const savedItems = rows.map((row) => {
      const product = productSnaps.get(row.productId).data;
      return {
        productId: row.productId,
        productName: product.name || "Product",
        sku: product.sku || "",
        quantity: row.quantity,
        unitPrice: row.unitPrice,
        lineTotal: row.quantity * row.unitPrice
      };
    });

    const subtotal = savedItems.reduce((sum, item) => sum + item.lineTotal, 0);
    const total = subtotal + deliveryCharge;

    const orderNumber =
      `ORD-${Date.now().toString(36).toUpperCase()}-${orderRef.id.slice(0, 5).toUpperCase()}`;
    createdOrderNumber = orderNumber;

    // Customer: create new, or only fill blanks on an existing one.
    if (!customerExists) {
      transaction.set(customerRef, {
        name: String(request.customerName || "").trim(),
        phone: String(request.customerPhone || "").trim(),
        email: String(request.customerEmail || "").trim(),
        address: String(request.customerAddress || "").trim(),
        notes: "",
        source: "smart_link",
        createdAt: now,
        updatedAt: now
      });
    } else {
      const existing = customerSnap.data();
      const patch = {};
      if (!existing.phone && request.customerPhone) patch.phone = request.customerPhone;
      if (!existing.email && request.customerEmail) patch.email = request.customerEmail;
      if (!existing.address && request.customerAddress) patch.address = request.customerAddress;

      if (Object.keys(patch).length) {
        transaction.update(customerRef, { ...patch, updatedAt: now });
      }
    }

    transaction.set(orderRef, {
      orderNumber,
      customerId: customerRef.id,
      customerName: String(request.customerName || ""),
      customerPhone: String(request.customerPhone || ""),
      customerEmail: String(request.customerEmail || ""),
      customerAddress: String(request.customerAddress || ""),
      deliveryArea: request.deliveryArea === "outside" ? "outside" : "inside",
      deliveryCharge,
      items: savedItems,
      itemCount: savedItems.reduce((sum, item) => sum + item.quantity, 0),
      subtotal,
      total,
      status: "Pending",
      notes: String(request.notes || ""),
      stockRestored: false,
      source: "smart_link",
      requestId,
      createdAt: now,
      updatedAt: now
    });

    savedItems.forEach((item, index) => {
      transaction.set(itemRefs[index], { ...item, createdAt: now });
    });

    for (const [productId, needed] of quantityByProduct.entries()) {
      const product = productSnaps.get(productId);
      transaction.update(product.ref, {
        stock: product.available - needed,
        updatedAt: now
      });
    }

    transaction.update(profileRef, {
      orderUsageMonth: monthKey,
      monthlyOrderCount: monthCount + 1,
      updatedAt: now
    });

    if (prefs.orderAlerts !== false) {
      transaction.set(
        doc(db, "users", uid, "notifications", `new_order_${orderRef.id}`),
        {
          type: "new_order",
          title: "Order request approved",
          message: `Order ${orderNumber} from ${request.customerName || "Customer"} has been created.`,
          relatedId: orderRef.id,
          read: false,
          createdAt: now
        }
      );
    }

    if (prefs.lowStockAlerts !== false) {
      for (const [productId, needed] of quantityByProduct.entries()) {
        const product = productSnaps.get(productId);
        const newStock = product.available - needed;
        const threshold = Number(product.data.lowStockThreshold ?? 5);

        if (product.available > threshold && newStock <= threshold) {
          transaction.set(
            doc(db, "users", uid, "notifications", `low_stock_${productId}`),
            {
              type: "low_stock",
              title: "Low stock alert",
              message: `${product.data.name || "A product"} has only ${newStock} item(s) left.`,
              relatedId: productId,
              read: false,
              createdAt: now
            }
          );
        }
      }
    }

    // Same transaction: the request can never be approved twice.
    transaction.delete(requestRef);
  });

  return { orderNumber: createdOrderNumber, customerResult };
}
