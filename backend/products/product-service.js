// Products: Firestore collection users/{uid}/products.
import {
  collection,
  doc,
  addDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";
import { docsToList } from "../shared/firestore-helpers.js";

const productsRef = (uid) => collection(db, "users", uid, "products");
const productRef = (uid, productId) => doc(db, "users", uid, "products", productId);

/** All products of the seller as [{ id, ...data }] (unsorted). */
export async function listProducts(uid) {
  const snapshot = await getDocs(productsRef(uid));

  return docsToList(snapshot);
}

export async function createProduct(uid, data) {
  await addDoc(productsRef(uid), {
    ...data,
    updatedAt: serverTimestamp(),
    createdAt: serverTimestamp()
  });
}

export async function updateProduct(uid, productId, data) {
  await updateDoc(productRef(uid, productId), {
    ...data,
    updatedAt: serverTimestamp()
  });
}

export async function deleteProduct(uid, productId) {
  await deleteDoc(productRef(uid, productId));
}
