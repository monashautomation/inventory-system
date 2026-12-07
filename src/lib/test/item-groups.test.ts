import { describe, expect, it } from "vitest";
import {
  availabilityText,
  firstAvailable,
  groupItems,
  locationText,
  type GroupableItem,
} from "@/lib/item-groups";

const item = (over: Partial<GroupableItem> = {}): GroupableItem => ({
  id: "1",
  name: "Drill",
  serial: "S1",
  image: null,
  stored: true,
  location: { id: "l1", name: "Control Room" },
  tags: [],
  consumable: null,
  ItemRecords: [],
  ...over,
});

const loan = (userId: string) => [
  { loaned: true, createdAt: "2026-12-01", actionByUserId: userId },
];

describe("groupItems", () => {
  it("makes one group per name, in the order given", () => {
    const groups = groupItems([
      item({ id: "1", name: "Drill" }),
      item({ id: "2", name: "Drill", location: { id: "l2", name: "Shed" } }),
      item({ id: "3", name: "Saw" }),
    ]);
    expect(groups.map((g) => [g.name, g.units.length])).toEqual([
      ["Drill", 2],
      ["Saw", 1],
    ]);
    expect(groups[0]?.locations).toEqual(["Control Room", "Shed"]);
  });

  it("counts available units and your loans", () => {
    const [g] = groupItems(
      [
        item({ id: "1" }),
        item({ id: "2", ItemRecords: loan("me") }),
        item({ id: "3", stored: false }),
      ],
      "me",
    );
    expect(g).toMatchObject({ available: 1, total: 3, heldByMe: 1 });
    expect(availabilityText(g)).toBe("1 of 3 available");
  });

  it("adds up consumable stock and flags low stock", () => {
    const [g] = groupItems([
      item({
        name: "M3 screws",
        consumable: { available: 4, total: 100, minStock: 10 },
      }),
    ]);
    expect(g).toMatchObject({
      consumable: true,
      available: 4,
      total: 100,
      lowStock: true,
    });
    expect(availabilityText(g)).toBe("4 of 100 in stock");
  });

  it("uses the first unit with a photo, and merges tags", () => {
    const tag = { id: "t", name: "Power", type: "tool", colour: "#000" };
    const [g] = groupItems([
      item({ id: "1", tags: [tag] }),
      item({ id: "2", image: "x.jpg", tags: [tag] }),
    ]);
    expect(g?.imageItemId).toBe("2");
    expect(g?.tags).toHaveLength(1);
  });
});

describe("texts and actions", () => {
  it("describes a single unit plainly", () => {
    expect(availabilityText(groupItems([item()])[0])).toBe("Available");
    expect(
      availabilityText(
        groupItems([item({ ItemRecords: loan("me") })], "me")[0],
      ),
    ).toBe("On loan to you");
  });

  it("names one place or counts several", () => {
    expect(locationText(groupItems([item()])[0])).toBe("Control Room");
    expect(
      locationText(
        groupItems([
          item({ id: "1" }),
          item({ id: "2", location: { id: "x", name: "Shed" } }),
        ])[0],
      ),
    ).toBe("2 places");
  });

  it("picks the first unit that can go in the cart", () => {
    const [g] = groupItems([
      item({ id: "1", ItemRecords: loan("x") }),
      item({ id: "2" }),
      item({ id: "3" }),
    ]);
    expect(firstAvailable(g, (id) => id === "2")?.id).toBe("3");
    expect(firstAvailable(g, () => true)).toBeNull();
  });
});
