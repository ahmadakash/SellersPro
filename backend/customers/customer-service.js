// Customers: Firestore collection users/{uid}/customers.
import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { db } from "../config/firebase.js";
import { docsToList } from "../shared/firestore-helpers.js";

const customersRef = (uid) => collection(db, "users", uid, "customers");
const customerRef = (uid, customerId) => doc(db, "users", uid, "customers", customerId);

/** All customers of the seller as [{ id, ...data }] (unsorted). */
export async function listCustomers(uid) {
  const snapshot = await getDocs(customersRef(uid));

  return docsToList(snapshot);
}

export async function createCustomer(uid, customer) {
  await addDoc(customersRef(uid), {
    ...customer,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
}

export async function updateCustomer(uid, customerId, customer) {
  await updateDoc(
    customerRef(uid, customerId),
    { ...customer, updatedAt: serverTimestamp() }
  );
}

export async function deleteCustomer(uid, customerId) {
  await deleteDoc(customerRef(uid, customerId));
}

/** Does the customer document still exist? */
export async function customerExists(uid, customerId) {
  return (await getDoc(customerRef(uid, customerId))).exists();
}
