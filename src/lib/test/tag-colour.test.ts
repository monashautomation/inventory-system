import { describe, expect, it } from "vitest";
import { tagDotColour } from "@/lib/tag-colour";

describe("tagDotColour", () => {
  it("accepts short, long and alpha hex colours", () => {
    expect(tagDotColour("#1393FF")).toBe("#1393FF");
    expect(tagDotColour("#abc")).toBe("#abc");
    expect(tagDotColour(" #11223344 ")).toBe("#11223344");
  });

  it("rejects anything that is not a plain hex colour", () => {
    expect(tagDotColour("red")).toBeNull();
    expect(tagDotColour("#12345")).toBeNull();
    expect(tagDotColour("url(javascript:alert(1))")).toBeNull();
    expect(tagDotColour("#fff; background:url(x)")).toBeNull();
    expect(tagDotColour(null)).toBeNull();
    expect(tagDotColour("")).toBeNull();
  });
});
