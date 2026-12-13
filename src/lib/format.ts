/**
 * Dates, money and loan wording, formatted the same way on every screen (en-AU).
 * Pure, so the tests can pin them down.
 */

const LOCALE = "en-AU";

type DateLike = Date | string | number;

const toDate = (value: DateLike) =>
  value instanceof Date ? value : new Date(value);

/** "13 Dec 2026" */
export function formatDate(value: DateLike): string {
  return toDate(value).toLocaleDateString(LOCALE, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** "13 Dec 2026, 4:45 pm" */
export function formatDateTime(value: DateLike): string {
  return toDate(value).toLocaleString(LOCALE, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * How long ago, in whole days: "today", "yesterday", "5 days ago". Past a month it
 * gives the date instead, which reads better than "47 days ago".
 */
export function formatDaysAgo(
  value: DateLike,
  now: DateLike = new Date(),
): string {
  const then = toDate(value);
  const today = toDate(now);
  const startOf = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(today) - startOf(then)) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 31) return `${days} days ago`;
  return `on ${formatDate(then)}`;
}

/** Whole dollars, as items store them: "$1,240". Cents are shown only when present. */
export function formatMoney(dollars: number): string {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency: "AUD",
    minimumFractionDigits: Number.isInteger(dollars) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(dollars);
}

/** A print's length: "1 h 31 min", "42 min" (never "0 min"). */
export function formatPrintTime(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

/** "1 item", "3 items" */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export type MovementKind = "borrowed" | "returned" | "taken";

/**
 * What a transaction record means, in the app's words: an asset borrowed or returned,
 * or a consumable taken (consumables are used up, never returned).
 */
export function movementKind(record: {
  loaned: boolean;
  item?: { consumable?: unknown } | null;
}): MovementKind {
  if (record.loaned) return "borrowed";
  return record.item?.consumable ? "taken" : "returned";
}

export const MOVEMENT_LABEL: Record<MovementKind, string> = {
  borrowed: "Borrowed",
  returned: "Returned",
  taken: "Taken",
};

/** Status chip tone: borrowing is normal (blue), a return is good (green). */
export const MOVEMENT_TONE: Record<
  MovementKind,
  "info" | "success" | "neutral"
> = {
  borrowed: "info",
  returned: "success",
  taken: "neutral",
};
