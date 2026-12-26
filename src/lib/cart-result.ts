/** What the borrow, return and restock endpoints answer: a refusal comes back as `ok: false`, not as an error. */
interface CartResult {
  ok: boolean;
  failures?: unknown;
}

const FALLBACK = "Something went wrong. Refresh the page and try again.";

const describe = (failure: unknown): string => {
  if (typeof failure === "string") {
    // Anything else in a plain string is a database message, not for people.
    return failure.startsWith("Consumables are")
      ? "Consumables are used up, so they aren't returned."
      : FALLBACK;
  }
  if (typeof failure !== "object" || failure === null) return FALLBACK;
  if ("available" in failure && "requested" in failure) {
    return `Only ${Number(failure.available)} left.`;
  }
  const text = "failure" in failure ? String(failure.failure) : "";
  if (text.includes("already loaned out")) return "It's already on loan.";
  if (text.includes("Lab Use")) {
    return "It stays in the lab, so it can't be borrowed.";
  }
  if (text.includes("loaned out")) return "It isn't on loan.";
  return FALLBACK;
};

/**
 * Why the server refused, in plain words, or null when it went through. Check this before
 * confirming anything: these mutations reach `onSuccess` even when nothing was saved.
 */
export const cartFailure = (result: CartResult): string | null => {
  if (result.ok) return null;
  const failures = Array.isArray(result.failures)
    ? result.failures
    : [result.failures];
  return [...new Set(failures.map(describe))].join(" ") || FALLBACK;
};
