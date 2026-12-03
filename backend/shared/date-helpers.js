// Date helpers shared by the backend services.

/** Firestore Timestamp / Date / string -> Date, or null when empty or invalid. */
export function getDateValue(value) {
  if (!value) return null;
  const date = typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Date -> "YYYY-MM" */
export function monthKeyOf(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}
