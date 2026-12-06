/**
 * Whether the login page should start Authentik sign-in by itself. Not after signing out
 * (?signedout) or a failed sign-in (?error), and at most once every two minutes per tab, so a
 * person who signs in but still can"t get in (e.g. an inactive account) never loops.
 */
const KEY = "ma:auto-signin-at";
const WINDOW_MS = 2 * 60 * 1000;

export function shouldAutoSignIn(
  search: string,
  now = Date.now(),
  storage: Pick<Storage, "getItem" | "setItem"> | null = safeSession(),
): boolean {
  const params = new URLSearchParams(search);
  if (params.has("signedout") || params.has("error")) return false;
  try {
    const last = Number(storage?.getItem(KEY) ?? 0);
    if (last && now - last < WINDOW_MS) return false;
    storage?.setItem(KEY, String(now));
  } catch {
    // Storage blocked (private mode): still sign in; the server"s own redirects stop a loop.
  }
  return true;
}

function safeSession(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}
