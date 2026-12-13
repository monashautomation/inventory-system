import { describe, expect, it } from "vitest";
import {
  activityWhere,
  visibleItemRecords,
  withVisibleRecords,
} from "@/server/lib/recordPrivacy";

const member = { id: "me", role: "user" };
const admin = { id: "boss", role: "admin" };

const rec = (
  id: string,
  who: string,
  loaned: boolean,
  day: number,
  extra: Record<string, unknown> = {},
) => ({
  id,
  actionByUserId: who,
  loaned,
  createdAt: new Date(2026, 11, day),
  actionBy: { id: who, name: `Name ${who}`, email: `${who}@example.test` },
  performedByUserId: null as string | null,
  notes: null as string | null,
  ...extra,
});

describe("visibleItemRecords", () => {
  const history = [
    rec("a", "other", true, 1),
    rec("b", "other", false, 2),
    rec("c", "me", true, 3),
    rec("d", "me", false, 4),
    rec("e", "third", true, 5, {
      notes: "for the robot build",
      performedByUserId: "boss",
    }),
  ];

  it("gives admins every record, newest first", () => {
    expect(visibleItemRecords(history, admin).map((r) => r.id)).toEqual([
      "e",
      "d",
      "c",
      "b",
      "a",
    ]);
  });

  it("gives members their own records and the current holder only", () => {
    const seen = visibleItemRecords(history, member);
    expect(seen.map((r) => r.id)).toEqual(["e", "d", "c"]);
    expect(seen.some((r) => r.actionByUserId === "other")).toBe(false);
  });

  it("shows who has it now, but not the admin's note", () => {
    const [holder] = visibleItemRecords(history, member);
    expect(holder?.actionBy.name).toBe("Name third");
    expect(holder?.loaned).toBe(true);
    expect(holder?.notes).toBeNull();
  });

  it("keeps the item's state when someone else returned it last, without saying who", () => {
    const seen = visibleItemRecords(
      [rec("a", "other", true, 1), rec("b", "other", false, 2)],
      member,
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]?.loaned).toBe(false);
    expect(seen[0]?.actionByUserId).toBe("");
    expect(seen[0]?.actionBy.name).toBe("A member");
    expect(JSON.stringify(seen)).not.toContain("other");
  });

  it("handles an item nobody has borrowed", () => {
    expect(visibleItemRecords([], member)).toEqual([]);
  });
});

describe("withVisibleRecords", () => {
  it("trims each item's records for members and leaves admins alone", () => {
    const items = [{ id: "i1", ItemRecords: [rec("a", "other", false, 1)] }];
    expect(withVisibleRecords(items, admin)).toBe(items);
    expect(
      withVisibleRecords(items, member)[0]?.ItemRecords[0]?.actionByUserId,
    ).toBe("");
  });
});

describe("activityWhere", () => {
  it("lets admins see everyone, or filter by person or item", () => {
    expect(activityWhere(admin, {})).toEqual({});
    expect(activityWhere(admin, { userId: "x" })).toEqual({
      actionByUserId: "x",
    });
    expect(activityWhere(admin, { itemId: "i" })).toEqual({ itemId: "i" });
  });

  it("always limits members to their own records", () => {
    expect(activityWhere(member, {})).toEqual({ actionByUserId: "me" });
    expect(activityWhere(member, { userId: "someone-else" })).toEqual({
      actionByUserId: "me",
    });
    expect(activityWhere(member, { itemId: "i" })).toEqual({
      itemId: "i",
      actionByUserId: "me",
    });
  });
});
