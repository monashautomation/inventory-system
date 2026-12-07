import { describe, expect, it } from "vitest";
import {
  buildLocationTree,
  locationPath,
  type FlatLocation,
} from "@/lib/location-tree";

const loc = (
  id: string,
  parentId: string | null,
  assets = 0,
  consumables = 0,
): FlatLocation => ({
  id,
  name: id.toUpperCase(),
  parentId,
  assets,
  consumables,
});

const LOCS = [
  loc("room", null, 1),
  loc("shelf", "room", 2, 5),
  loc("bin", "shelf", 0, 3),
  loc("empty", null),
  loc("shed", null, 0, 1),
];

describe("buildLocationTree", () => {
  it("counts items here and inside, and hides empty places", () => {
    const tree = buildLocationTree(LOCS, "assets");
    expect(tree.map((n) => [n.id, n.count])).toEqual([["room", 3]]);
    expect(tree[0]?.children.map((n) => n.id)).toEqual(["shelf"]);
  });

  it("counts the kind being browsed", () => {
    const tree = buildLocationTree(LOCS, "consumables");
    expect(tree.map((n) => [n.id, n.count])).toEqual([
      ["room", 8],
      ["shed", 1],
    ]);
  });

  it("keeps the place being browsed even when empty", () => {
    expect(buildLocationTree(LOCS, "assets", "empty").map((n) => n.id)).toEqual(
      ["empty", "room"],
    );
  });

  it("survives a cycle in bad data", () => {
    const tree = buildLocationTree(
      [loc("a", "b", 1), loc("b", "a", 1), loc("c", null, 1)],
      "assets",
    );
    expect(tree.map((n) => n.id)).toEqual(["c"]);
  });
});

describe("locationPath", () => {
  it("walks up to the top", () => {
    expect(locationPath(LOCS, "bin")).toEqual(["room", "shelf", "bin"]);
    expect(locationPath(LOCS, "missing")).toEqual([]);
  });
});
