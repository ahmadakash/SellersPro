// Analytics: reads the seller's orders and products.
import {
  collection,
  getDocs
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";
import { docsToList } from "../shared/firestore-helpers.js";

/** { orders, products } of the seller, each as [{ id, ...data }]. */
export async function loadAnalyticsData(userId) {
  const ordersRef = collection(db, "users", userId, "orders");
  const productsRef = collection(db, "users", userId, "products");

  const [ordersSnapshot, productsSnapshot] = await Promise.all([
    getDocs(ordersRef),
    getDocs(productsRef)
  ]);

  return {
    orders: docsToList(ordersSnapshot),
    products: docsToList(productsSnapshot)
  };
}
