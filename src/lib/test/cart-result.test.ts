import { describe, expect, it } from "vitest";
import { cartFailure } from "@/lib/cart-result";

describe("cartFailure", () => {
  it("is null only when the server saved it", () => {
    expect(cartFailure({ ok: true })).toBeNull();
    expect(cartFailure({ ok: false })).not.toBeNull();
    expect(cartFailure({ ok: false, failures: [] })).not.toBeNull();
  });

  it("explains each refusal in plain words, without ids", () => {
    const reason = cartFailure({
      ok: false,
      failures: [
        { ok: false, failure: "Item 1f2e is already loaned out" },
        { ok: false, failure: "Item 9a8b is already loaned out" },
        { ok: false, uuid: "77", requested: 5, available: 2 },
      ],
    });
    expect(reason).toBe("It's already on loan. Only 2 left.");
  });

  it("tells an item that isn't on loan from one that is", () => {
    for (const failure of [
      "Item x is not loaned out",
      "Item x has never been loaned out",
    ]) {
      expect(cartFailure({ ok: false, failures: [{ failure }] })).toBe(
        "It isn't on loan.",
      );
    }
  });

  it("never shows a database message", () => {
    expect(
      cartFailure({ ok: false, failures: "Invalid `prisma.item.update()`" }),
    ).toBe("Something went wrong. Refresh the page and try again.");
  });
});
