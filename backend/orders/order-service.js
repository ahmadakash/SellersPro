// Orders: Firestore collection users/{uid}/orders (+ items sub-collection).
// Every function that changes stock or counts orders runs as ONE atomic transaction.
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";
import { docsToList } from "../shared/firestore-helpers.js";
import { getDateValue } from "../shared/date-helpers.js";

const userCollection = (uid, name) => collection(db, "users", uid, name);
const userDocument = (uid, name, id) => doc(db, "users", uid, name, id);

/* ---------- Free plan: monthly order limit ---------- */

const FREE_MONTHLY_ORDER_LIMIT = 10;

function getCurrentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function isSameMonth(value, monthKey) {
  const date = getDateValue(value);
  if (!date) return false;

  const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  return key === monthKey;
}

function getOrderMonthCount(orderList, monthKey) {
  return orderList.filter((order) =>
    isSameMonth(order.createdAt, monthKey)
  ).length;
}

/*
 * Check Pro expiry immediately before creating an order.
 * If expired, permanently update the seller profile to Free.
 */
/*
 * Check Pro subscription before creating an order.
 * If Pro is inactive or expired, downgrade the seller to Free.
 */
async function syncExpiredSubscription(uid) {
  const profileRef = doc(db, "users", uid);

  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(profileRef);

    if (!snapshot.exists()) {
      throw new Error("Seller profile not found. Please contact support.");
    }

    const profile = snapshot.data();

    const plan = String(profile.plan || "free").toLowerCase();

    const subscriptionStatus = String(
      profile.subscriptionStatus || ""
    ).toLowerCase();

    const expiryDate = getDateValue(
      profile.subscriptionEnd ||
      profile.subscriptionEndDate ||
      profile.currentPeriodEnd
    );

    const isActiveAndValidPro =
      plan === "pro" &&
      subscriptionStatus === "active" &&
      expiryDate &&
      expiryDate.getTime() > Date.now();

    // Keep a valid, active Pro subscription unchanged.
    if (isActiveAndValidPro) {
      return profile;
    }

    // Downgrade invalid, inactive, or expired Pro subscriptions.
    if (plan === "pro") {
      const newStatus =
        subscriptionStatus === "active"
          ? "expired"
          : (subscriptionStatus || "inactive");

      transaction.update(profileRef, {
        plan: "free",
        subscriptionStatus: newStatus,
        updatedAt: serverTimestamp()
      });

      return {
        ...profile,
        plan: "free",
        subscriptionStatus: newStatus
      };
    }

    return profile;
  });
}

/* ---------- Create ---------- */

/**
 * Create an order with subscription expiry and monthly limit checks.
 * Stock, monthly usage and notifications are updated in the same transaction.
 *
 * customer       : the selected customer document ({ id, name, phone, ... })
 * submittedItems : [{ productId, quantity, unitPrice }]
 */
export async function createOrder(
  uid,
  { customer, deliveryArea, notes, submittedItems, deliveryCharge }
) {
// Prevent duplicate product lines from bypassing stock validation.
  const quantityByProduct = new Map();

  for (const item of submittedItems) {
    quantityByProduct.set(
      item.productId,
      (quantityByProduct.get(item.productId) || 0) + item.quantity
    );
  }

  /*
   * Step 1: Check subscription expiry and automatically
   * downgrade an expired active Pro subscription to Free.
   */
  await syncExpiredSubscription(uid);

  const profileRef = doc(db, "users", uid);
  const monthKey = getCurrentMonthKey();

  /*
   * Step 2: Count existing orders for this month.
   * This also includes orders created before the new counter
   * was introduced.
   */
  const existingOrdersSnapshot = await getDocs(userCollection(uid, "orders"));

  const existingMonthlyOrderCount = getOrderMonthCount(
    existingOrdersSnapshot.docs.map((item) => ({
      id: item.id,
      ...item.data()
    })),
    monthKey
  );

  const orderRef = doc(userCollection(uid, "orders"));

  const itemRefs = submittedItems.map(() =>
    doc(collection(orderRef, "items"))
  );

  const orderNotificationRef = doc(
    db,
    "users",
    uid,
    "notifications",
    `new_order_${orderRef.id}`
  );

  await runTransaction(db, async (transaction) => {
    const profileSnapshot = await transaction.get(profileRef);

    if (!profileSnapshot.exists()) {
      throw new Error("Seller profile not found.");
    }

    const latestProfile = profileSnapshot.data();

    const currentPlan = String(
      latestProfile.plan || "free"
    ).toLowerCase();

    const subscriptionStatus = String(
      latestProfile.subscriptionStatus || ""
    ).toLowerCase();

    const expiryDate = getDateValue(
      latestProfile.subscriptionEnd ||
      latestProfile.subscriptionEndDate ||
      latestProfile.currentPeriodEnd
    );

    /*
     * Recheck expiry inside the order transaction too.
     * This prevents an expired Pro subscription from
     * being used if its status changed after the first check.
     */
    const proIsActive =
      currentPlan === "pro" &&
      subscriptionStatus === "active" &&
      expiryDate !== null &&
      expiryDate.getTime() > Date.now();

    if (currentPlan === "pro" && !proIsActive) {
      throw new Error(
        "Your Pro subscription has expired or is inactive. Please try creating the order again. Your account is now being switched to Free."
      );
    }

    const storedMonthCount =
      latestProfile.orderUsageMonth === monthKey
        ? Number(latestProfile.monthlyOrderCount) || 0
        : 0;

    /*
     * Use whichever count is higher:
     * - count from existing Firestore orders
     * - count stored on the seller profile
     *
     * This supports older accounts and transaction retries.
     */
    const currentMonthOrderCount = Math.max(
      existingMonthlyOrderCount,
      storedMonthCount
    );

    if (
      !proIsActive &&
      currentMonthOrderCount >= FREE_MONTHLY_ORDER_LIMIT
    ) {
      throw new Error(
        `Free plan limit reached. You have already created ${FREE_MONTHLY_ORDER_LIMIT} orders this month. Upgrade to Pro to create unlimited orders.`
      );
    }

    const notificationPreferences =
      latestProfile.notificationPreferences || {};

    const productSnapshots = new Map();

    // All product reads happen before transaction writes.
    for (const productId of quantityByProduct.keys()) {
      const productRef = userDocument(uid, "products", productId);
      const snapshot = await transaction.get(productRef);

      if (!snapshot.exists()) {
        throw new Error(
          "A selected product no longer exists. Reload products and try again."
        );
      }

      const productData = snapshot.data();
      const availableStock = Number(productData.stock) || 0;
      const requiredQuantity = quantityByProduct.get(productId);

      if (availableStock < requiredQuantity) {
        throw new Error(
          `Insufficient stock for "${productData.name || "a selected product"}". Available: ${availableStock}.`
        );
      }

      productSnapshots.set(productId, {
        ref: productRef,
        data: productData,
        availableStock
      });
    }

    const savedItems = submittedItems.map((item) => {
      const product = productSnapshots.get(item.productId).data;

      return {
        productId: item.productId,
        productName: product.name || "Product",
        sku: product.sku || "",
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.quantity * item.unitPrice
      };
    });

    const subtotal = savedItems.reduce(
      (sum, item) => sum + item.lineTotal,
      0
    );

    const total = subtotal + deliveryCharge;
    const now = serverTimestamp();

    const orderNumber =
      `ORD-${Date.now().toString(36).toUpperCase()}-${orderRef.id.slice(0, 5).toUpperCase()}`;

    // Create the order.
    transaction.set(orderRef, {
      orderNumber,
      customerId: customer.id,
      customerName: customer.name || "",
      customerPhone: customer.phone || "",
      customerEmail: customer.email || "",
      customerAddress: customer.address || "",
      deliveryArea,
      deliveryCharge,
      items: savedItems,
      itemCount: savedItems.reduce(
        (sum, item) => sum + item.quantity,
        0
      ),
      subtotal,
      total,
      status: "Pending",
      notes,
      stockRestored: false,
      createdAt: now,
      updatedAt: now
    });

    // Save order item subcollection documents.
    savedItems.forEach((item, index) => {
      transaction.set(itemRefs[index], {
        ...item,
        createdAt: now
      });
    });

    // Decrement product stock.
    for (const [productId, requiredQuantity] of quantityByProduct.entries()) {
      const product = productSnapshots.get(productId);

      transaction.update(product.ref, {
        stock: product.availableStock - requiredQuantity,
        updatedAt: now
      });
    }

    /*
     * Update monthly usage on the seller profile.
     * This is done for both Free and Pro plans so that
     * orders created during Pro are counted if the plan expires.
     */
    transaction.update(profileRef, {
      orderUsageMonth: monthKey,
      monthlyOrderCount: currentMonthOrderCount + 1,
      updatedAt: now
    });

    // New order notification.
    if (notificationPreferences.orderAlerts !== false) {
      transaction.set(orderNotificationRef, {
        type: "new_order",
        title: "New order received",
        message: `Order ${orderNumber} from ${customer.name || "Customer"} has been created.`,
        relatedId: orderRef.id,
        read: false,
        createdAt: now
      });
    }

    // Low stock notifications.
    if (notificationPreferences.lowStockAlerts !== false) {
      for (const [productId, requiredQuantity] of quantityByProduct.entries()) {
        const product = productSnapshots.get(productId);
        const newStock = product.availableStock - requiredQuantity;
        const threshold = Number(
          product.data.lowStockThreshold ?? 5
        );

        if (
          product.availableStock > threshold &&
          newStock <= threshold
        ) {
          const lowStockNotificationRef = doc(
            db,
            "users",
            uid,
            "notifications",
            `low_stock_${productId}`
          );

          transaction.set(lowStockNotificationRef, {
            type: "low_stock",
            title: "Low stock alert",
            message: `${product.data.name || "A product"} has only ${newStock} item(s) left.`,
            relatedId: productId,
            read: false,
            createdAt: now
          });
        }
      }
    }
  });
}

/* ---------- Read ---------- */

/**
 * Live list of the seller's orders ([{ id, ...data }], unsorted).
 * Returns the function that stops the listener.
 */
export function subscribeToOrders(uid, onData, onError) {
  return onSnapshot(
    userCollection(uid, "orders"),
    (snapshot) => {
      onData(docsToList(snapshot));
    },
    onError
  );
}

/* ---------- Status ---------- */

/** Move a Pending / Processing order to Pending, Processing or Delivered. */
export async function updateOrderStatus(uid, orderId, nextStatus) {
  await runTransaction(db, async (transaction) => {
    const orderRef = userDocument(uid, "orders", orderId);
    const snapshot = await transaction.get(orderRef);

    if (!snapshot.exists()) throw new Error("Order no longer exists.");

    const order = snapshot.data();

    const profileRef = doc(db, "users", uid);
    const profileSnapshot = await transaction.get(profileRef);

    const notificationPreferences = profileSnapshot.exists()
      ? profileSnapshot.data().notificationPreferences || {}
      : {};

    const statusNotificationRef = doc(
      db,
      "users",
      uid,
      "notifications",
      `order_status_${orderId}_${nextStatus.toLowerCase()}`
    );

    if (!["Pending", "Processing"].includes(order.status)) {
      throw new Error("This order can no longer be updated.");
    }

    if (!["Pending", "Processing", "Delivered"].includes(nextStatus)) {
      throw new Error("Invalid order status.");
    }

    const now = serverTimestamp();

    transaction.update(orderRef, {
      status: nextStatus,
      // Revenue and analytics are counted on the day the order is delivered.
      ...(nextStatus === "Delivered" ? { deliveredAt: now } : {}),
      updatedAt: now
    });

    if (notificationPreferences.orderAlerts !== false) {
      transaction.set(statusNotificationRef, {
        type: "order_status",
        title: "Order status updated",
        message: `Order ${order.orderNumber || orderId} is now ${nextStatus}.`,
        relatedId: orderId,
        read: false,
        createdAt: now
      });
}
  });
}

/* ---------- Cancel ---------- */

/** Cancel an order and restore its stock in the same transaction. */
export async function cancelOrderAndRestoreStock(uid, orderId) {
  await runTransaction(db, async (transaction) => {
    const orderRef = userDocument(uid, "orders", orderId);
    const orderSnapshot = await transaction.get(orderRef);

    if (!orderSnapshot.exists()) {
      throw new Error("Order no longer exists.");
    }

    const order = orderSnapshot.data();

    if (!["Pending", "Processing","Delivered"].includes(order.status)) {
      throw new Error("This order can no longer be cancelled.");
    }

    if (order.stockRestored === true) {
      throw new Error("Stock has already been restored for this order.");
    }

    const items = Array.isArray(order.items) ? order.items : [];

    if (!items.length) {
      throw new Error("This order has no saved items. Stock was not changed.");
    }

    const restoreByProduct = new Map();

    for (const item of items) {
      const productId = item.productId;
      const quantity = Number(item.quantity);

      if (!productId || !Number.isInteger(quantity) || quantity < 1) {
        throw new Error("Order item data is invalid. Stock was not changed.");
      }

      restoreByProduct.set(
        productId,
        (restoreByProduct.get(productId) || 0) + quantity
      );
    }

    const productSnapshots = new Map();

    // Complete all reads before writing.
    for (const productId of restoreByProduct.keys()) {
      const productRef = userDocument(uid, "products", productId);
      const productSnapshot = await transaction.get(productRef);

      if (!productSnapshot.exists()) {
        throw new Error(
          "A product in this order no longer exists. Cancellation stopped to avoid an incomplete stock restoration."
        );
      }

      productSnapshots.set(productId, {
        ref: productRef,
        data: productSnapshot.data()
      });
    }

    const now = serverTimestamp();

    for (const [productId, quantity] of restoreByProduct.entries()) {
      const product = productSnapshots.get(productId);

      transaction.update(product.ref, {
        stock: (Number(product.data.stock) || 0) + quantity,
        updatedAt: now
      });
    }

    transaction.update(orderRef, {
      status: "Cancelled",
      stockRestored: true,
      updatedAt: now
    });
  });
}
