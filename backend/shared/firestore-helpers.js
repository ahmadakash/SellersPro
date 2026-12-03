// Small helpers shared by the backend services.

/** Firestore query snapshot -> [{ id, ...data }] */
export function docsToList(snapshot) {
  return snapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));
}
