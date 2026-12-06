import { describe, expect, it } from "vitest";
import { shouldAutoSignIn } from "./autoSignIn";

const store = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
};

describe("shouldAutoSignIn", () => {
  it("signs in once, then not again for two minutes", () => {
    const s = store();
    expect(shouldAutoSignIn("", 1_000_000, s)).toBe(true);
    expect(shouldAutoSignIn("", 1_060_000, s)).toBe(false);
    expect(shouldAutoSignIn("", 1_000_000 + 121_000, s)).toBe(true);
  });
  it("never after signing out or a failed sign-in", () => {
    expect(shouldAutoSignIn("?signedout", 0, store())).toBe(false);
    expect(shouldAutoSignIn("?error=signin", 0, store())).toBe(false);
  });
});
