import { afterEach, describe, expect, it, vi } from "vitest";
import { reachServer } from "@/lib/reach-server";

afterEach(() => vi.unstubAllGlobals());

describe("reachServer", () => {
  it("says a dropped connection in plain words", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    await expect(reachServer("/api/x")).rejects.toThrow(
      "Could not reach the server.",
    );
  });

  it("leaves a cancelled request and any answer alone", async () => {
    const aborted = new DOMException("Aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(aborted));
    await expect(reachServer("/api/x")).rejects.toBe(aborted);

    const answer = new Response(null, { status: 500 });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(answer));
    await expect(reachServer("/api/x")).resolves.toBe(answer);
  });
});
