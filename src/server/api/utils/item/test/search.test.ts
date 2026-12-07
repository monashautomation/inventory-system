import { describe, expect, it } from "vitest";
import {
  itemSearchWhere,
  searchTerms,
} from "@/server/api/utils/item/item.search";

describe("searchTerms", () => {
  it("splits, lower-cases and de-duplicates words", () => {
    expect(searchTerms("  M3  screws m3 ")).toEqual(["m3", "screws"]);
  });

  it("is empty for nothing", () => {
    expect(searchTerms("")).toEqual([]);
    expect(searchTerms(undefined)).toEqual([]);
    expect(searchTerms("   ")).toEqual([]);
  });

  it("keeps at most 8 words", () => {
    expect(searchTerms("a b c d e f g h i j")).toHaveLength(8);
  });
});

describe("itemSearchWhere", () => {
  it("matches nothing extra for an empty query", () => {
    expect(itemSearchWhere("")).toEqual({});
  });

  it("needs every word to match somewhere", () => {
    const where = itemSearchWhere("m3 drawer") as { AND: { OR: unknown[] }[] };
    expect(where.AND).toHaveLength(2);
    const fields = where.AND[0].OR.map((c) => Object.keys(c as object)[0]);
    expect(fields).toEqual(["name", "serial", "notes", "location", "tags"]);
  });
});
