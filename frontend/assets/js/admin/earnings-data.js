/*
 * Admin earnings data (shared by Sellers page + Earning report page).
 *
 * Two kinds of money, never mixed:
 *   1) SellersPro income  = approved Pro-plan payments (the platform's own revenue)
 *   2) Sellers' revenue   = Delivered orders of all sellers (their business sales)
 *
 * Dates:
 *   - Pro income is counted in the month the Admin approved the payment.
 *   - Seller revenue is counted in the month the order was DELIVERED.
 *
 * Read-only. Admin permission comes from Firestore rules.
 */

import { db } from "../config/firebase.js";

import {
  collection,
  collectionGroup,
  getDocs
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

/* ---------- small helpers ---------- */

export const toDate = (value) => {
  if (!value) return null;

  const date = typeof value.toDate === "function"
    ? value.toDate()
    : new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
};

export const monthKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

export const monthLabel = (key) => {
  const [year, month] = key.split("-").map(Number);

  return new Date(year, month - 1, 1).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric"
  });
};

export const money = (value) =>
  new Intl.NumberFormat("en-BD", {
    style: "currency",
    currency: "BDT",
    maximumFractionDigits: 0
  }).format(Number(value) || 0);

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** Pro only while the subscription has not ended */
export function isProSeller(user, now = new Date()) {
  if (String(user.plan || "").toLowerCase() !== "pro") return false;

  const end = toDate(user.subscriptionEnd);
  return !end || end > now;
}

export const planLabel = (user) => (isProSeller(user) ? "Pro" : "Free");

export const isBlocked = (user) =>
  user.accountStatus === "blocked" || user.isBlocked === true;

function monthsBetween(startKey, endKey) {
  const keys = [];
  let [year, month] = startKey.split("-").map(Number);
  const [endYear, endMonth] = endKey.split("-").map(Number);

  while (year < endYear || (year === endYear && month <= endMonth)) {
    keys.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }

  return keys;
}

/* ---------- main loader ---------- */

/**
 * @param {Array} [preloadedUsers] seller documents already loaded by the caller
 * @returns {Promise<object>} aggregated report data
 */
export async function loadEarningsData(preloadedUsers) {
  const now = new Date();
  const thisMonth = monthKey(now);

  const [usersResult, paymentsResult, ordersResult] = await Promise.allSettled([
    preloadedUsers
      ? Promise.resolve(preloadedUsers)
      : getDocs(collection(db, "users")).then((snap) =>
          snap.docs.map((item) => ({ id: item.id, ...item.data() }))
        ),
    getDocs(collection(db, "payments")),
    getDocs(collectionGroup(db, "orders"))
  ]);

  if (usersResult.status === "rejected") throw usersResult.reason;

  const users = usersResult.value;
  const warnings = [];

  if (paymentsResult.status === "rejected") {
    warnings.push("Payments could not be loaded, so Pro income is incomplete.");
    console.warn(paymentsResult.reason);
  }

  if (ordersResult.status === "rejected") {
    warnings.push(
      "Sellers' orders could not be loaded. Publish the latest Firestore rules (admin collection-group read on orders)."
    );
    console.warn(ordersResult.reason);
  }

  /* ----- sellers ----- */
  const sellers = users.map((user) => ({
    id: user.id,
    name: user.name || user.fullName || "Unnamed seller",
    email: user.email || "",
    businessName: user.businessName || "",
    phone: user.phone || "",
    joinedAt: toDate(user.createdAt),
    isPro: isProSeller(user, now),
    plan: planLabel(user),
    planEnd: toDate(user.subscriptionEnd),
    billingCycle: user.billingCycle || "",
    blocked: isBlocked(user)
  }));

  const sellerById = new Map(sellers.map((seller) => [seller.id, seller]));

  /* ----- 1) SellersPro income: approved payments ----- */
  const proPayments = [];

  if (paymentsResult.status === "fulfilled") {
    paymentsResult.value.docs.forEach((item) => {
      const data = item.data();

      if (String(data.status || "").toLowerCase() !== "approved") return;

      const date =
        toDate(data.verifiedAt) ||
        toDate(data.subscriptionStart) ||
        toDate(data.submittedAt);

      if (!date) return;

      const seller = sellerById.get(data.sellerUid);

      proPayments.push({
        id: item.id,
        sellerId: data.sellerUid || "",
        sellerName: seller?.name || data.sellerName || "Unknown seller",
        businessName: seller?.businessName || "",
        email: seller?.email || data.sellerEmail || "",
        amount: num(data.amount),
        billingCycle: String(data.billingCycle || "").toLowerCase(),
        method: data.paymentMethod || "",
        transactionId: data.transactionId || "",
        date,
        validUntil: toDate(data.subscriptionEnd),
        month: monthKey(date)
      });
    });
  }

  proPayments.sort((a, b) => b.date - a.date);

  /* ----- 2) Sellers' revenue: delivered orders ----- */
  const deliveredOrders = [];

  if (ordersResult.status === "fulfilled") {
    ordersResult.value.docs.forEach((item) => {
      const data = item.data();

      if (String(data.status || "").trim().toLowerCase() !== "delivered") return;

      const date =
        toDate(data.deliveredAt) ||
        toDate(data.updatedAt) ||
        toDate(data.createdAt);

      if (!date) return;

      const sellerId = item.ref.parent.parent?.id || "";

      deliveredOrders.push({
        sellerId,
        total: num(data.total ?? data.grandTotal ?? data.amount),
        date,
        month: monthKey(date)
      });
    });
  }

  /* ----- month axis (first activity -> current month, no gaps) ----- */
  const allDates = [
    ...proPayments.map((item) => item.date),
    ...deliveredOrders.map((item) => item.date),
    ...sellers.map((item) => item.joinedAt).filter(Boolean)
  ];

  const firstKey = allDates.length
    ? monthKey(new Date(Math.min(...allDates.map((date) => date.getTime()))))
    : thisMonth;

  const months = monthsBetween(firstKey, thisMonth);

  /* ----- income by month ----- */
  const incomeByMonth = months.map((key) => {
    const items = proPayments.filter((payment) => payment.month === key);

    return {
      key,
      label: monthLabel(key),
      count: items.length,
      amount: items.reduce((sum, item) => sum + item.amount, 0),
      items
    };
  });

  /* ----- sellers' revenue by month (+ per seller) ----- */
  const revenueByMonth = months.map((key) => {
    const bySeller = new Map();
    let orders = 0;
    let revenue = 0;

    deliveredOrders.forEach((order) => {
      if (order.month !== key) return;

      const entry = bySeller.get(order.sellerId) || { orders: 0, revenue: 0 };
      entry.orders += 1;
      entry.revenue += order.total;
      bySeller.set(order.sellerId, entry);

      orders += 1;
      revenue += order.total;
    });

    const sellerRows = [...bySeller.entries()]
      .map(([sellerId, entry]) => {
        const seller = sellerById.get(sellerId);

        return {
          sellerId,
          name: seller?.name || "Unknown seller",
          businessName: seller?.businessName || "",
          email: seller?.email || "",
          orders: entry.orders,
          revenue: entry.revenue
        };
      })
      .sort((a, b) => b.revenue - a.revenue);

    return {
      key,
      label: monthLabel(key),
      orders,
      revenue,
      sellerCount: sellerRows.length,
      sellers: sellerRows
    };
  });

  /* ----- seller growth ----- */
  let running = sellers.filter(
    (seller) => !seller.joinedAt || monthKey(seller.joinedAt) < firstKey
  ).length;

  const growthByMonth = months.map((key) => {
    const joined = sellers.filter(
      (seller) => seller.joinedAt && monthKey(seller.joinedAt) === key
    );

    running += joined.length;

    return {
      key,
      label: monthLabel(key),
      newSellers: joined.length,
      totalSellers: running,
      sellers: joined
    };
  });

  /* ----- KPIs ----- */
  const sum = (list, field) => list.reduce((total, item) => total + item[field], 0);

  const incomeThis = incomeByMonth.find((row) => row.key === thisMonth);
  const previousKey = months[months.length - 2];
  const incomePrevious = incomeByMonth.find((row) => row.key === previousKey);

  const revenueThis = revenueByMonth.find((row) => row.key === thisMonth);

  const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const proSellers = sellers
    .filter((seller) => seller.isPro)
    .sort((a, b) => (a.planEnd?.getTime() || Infinity) - (b.planEnd?.getTime() || Infinity));

  const expiringSoon = proSellers.filter(
    (seller) => seller.planEnd && seller.planEnd <= in30Days
  );

  const newThisMonth = growthByMonth[growthByMonth.length - 1]?.newSellers || 0;

  return {
    generatedAt: now,
    thisMonth,
    months,
    warnings,
    sellers,
    proSellers,
    expiringSoon,
    proPayments,
    incomeByMonth,
    revenueByMonth,
    growthByMonth,
    kpi: {
      totalIncome: sum(proPayments, "amount"),
      incomeThisMonth: incomeThis?.amount || 0,
      incomePreviousMonth: incomePrevious?.amount || 0,
      proPurchases: proPayments.length,
      sellerRevenueTotal: sum(deliveredOrders, "total"),
      sellerRevenueThisMonth: revenueThis?.revenue || 0,
      deliveredOrders: deliveredOrders.length,
      totalSellers: sellers.length,
      activePro: proSellers.length,
      freeSellers: sellers.length - proSellers.length,
      blockedSellers: sellers.filter((seller) => seller.blocked).length,
      newThisMonth,
      conversionRate: sellers.length
        ? (proSellers.length / sellers.length) * 100
        : 0,
      expiringSoon: expiringSoon.length
    }
  };
}
