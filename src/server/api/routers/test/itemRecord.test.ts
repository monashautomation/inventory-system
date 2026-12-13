import { describe, it, expect, beforeEach } from "vitest";
import { createCallerFactory } from "@/server/trpc";
import { itemRecordRouter } from "../itemRecord";
import { itemRouter } from "../item";
import prismaMock from "@/server/lib/__mocks__/prisma";

// prisma is globally mocked in vitest.setup.ts

const ctxFor = (id: string, role: "user" | "admin") =>
  ({
    prisma: prismaMock as never,
    user: { id, name: `Test ${id}`, email: `${id}@example.test`, role },
    apiToken: null,
    req: new Request("http://localhost"),
    res: {} as Response,
  }) as never;

const member = createCallerFactory(itemRecordRouter)(
  ctxFor("member-1", "user"),
);
const admin = createCallerFactory(itemRecordRouter)(ctxFor("admin-1", "admin"));

const last = <T>(calls: T[][]) => calls[calls.length - 1]?.[0];
const findManyWhere = () =>
  (last(prismaMock.itemRecord.findMany.mock.calls) as { where?: unknown })
    ?.where;
const countWhere = () =>
  (last(prismaMock.itemRecord.count.mock.calls) as { where?: unknown })?.where;

const ITEM = "6aa5edb5-e72b-429f-b47a-1ef6db3c3fa4";
const RECORD = "0d386ea5-d398-441e-a96e-b9f0446db9b4";

describe("itemRecord.list privacy", () => {
  beforeEach(() => {
    prismaMock.itemRecord.findMany.mockResolvedValue([] as never);
    prismaMock.itemRecord.count.mockResolvedValue(0 as never);
  });

  it("gives a member only their own records when no filter is given", async () => {
    await member.list({ page: 0, pageSize: 10 });
    expect(findManyWhere()).toEqual({ actionByUserId: "member-1" });
    expect(countWhere()).toEqual({ actionByUserId: "member-1" });
  });

  it("ignores a member's userId filter for someone else", async () => {
    await member.list({ userId: "someone-else", page: 0, pageSize: 10 });
    expect(findManyWhere()).toEqual({ actionByUserId: "member-1" });
  });

  it("limits a member's item filter to their own records of that item", async () => {
    await member.list({ itemId: ITEM, page: 0, pageSize: 10 });
    expect(findManyWhere()).toEqual({
      itemId: ITEM,
      actionByUserId: "member-1",
    });
  });

  it("lets an admin list everyone, one person, or one item", async () => {
    await admin.list({ page: 0, pageSize: 10 });
    expect(findManyWhere()).toEqual({});
    await admin.list({ userId: "someone-else", page: 1, pageSize: 20 });
    expect(findManyWhere()).toEqual({ actionByUserId: "someone-else" });
    const args = last(prismaMock.itemRecord.findMany.mock.calls) as {
      skip: number;
      take: number;
    };
    expect(args.skip).toBe(20);
    expect(args.take).toBe(20);
    await admin.list({ itemId: ITEM, page: 0, pageSize: 10 });
    expect(findManyWhere()).toEqual({ itemId: ITEM });
    expect(countWhere()).toEqual({ itemId: ITEM });
  });
});

describe("itemRecord.get privacy", () => {
  const record = (who: string) => ({
    id: RECORD,
    actionByUserId: who,
    actionBy: { id: who, image: null, name: "x" },
    performedBy: null,
  });

  it("refuses a member someone else's record", async () => {
    prismaMock.itemRecord.findUnique.mockResolvedValue(
      record("someone-else") as never,
    );
    await expect(member.get({ id: RECORD })).rejects.toThrow(/No such record/);
  });

  it("gives a member their own record", async () => {
    prismaMock.itemRecord.findUnique.mockResolvedValue(
      record("member-1") as never,
    );
    await expect(member.get({ id: RECORD })).resolves.toMatchObject({
      id: RECORD,
    });
  });

  it("gives an admin anyone's record", async () => {
    prismaMock.itemRecord.findUnique.mockResolvedValue(
      record("someone-else") as never,
    );
    await expect(admin.get({ id: RECORD })).resolves.toMatchObject({
      id: RECORD,
    });
  });
});

describe("item history privacy", () => {
  const history = [
    {
      id: "r1",
      actionByUserId: "someone-else",
      loaned: true,
      createdAt: new Date(2026, 11, 1),
      actionBy: { id: "someone-else", name: "Someone Else", email: "e" },
      notes: null,
    },
    {
      id: "r2",
      actionByUserId: "someone-else",
      loaned: false,
      createdAt: new Date(2026, 11, 2),
      actionBy: { id: "someone-else", name: "Someone Else", email: "e" },
      notes: null,
    },
  ];

  beforeEach(() => {
    prismaMock.itemRecord.findMany.mockResolvedValue(history as never);
    prismaMock.item.findUnique.mockResolvedValue({
      id: ITEM,
      ItemRecords: history,
    } as never);
  });

  it("does not give members another person's trail", async () => {
    const trail = await member.getAuditTrail({ itemId: ITEM });
    expect(JSON.stringify(trail)).not.toContain("Someone Else");
    expect(trail).toHaveLength(1);
  });

  it("gives admins the full trail", async () => {
    expect(await admin.getAuditTrail({ itemId: ITEM })).toHaveLength(2);
  });

  it("item.get hides past borrowers from members but not admins", async () => {
    const asMember = await createCallerFactory(itemRouter)(
      ctxFor("member-1", "user"),
    ).get({ id: ITEM });
    expect(JSON.stringify(asMember)).not.toContain("Someone Else");
    const asAdmin = await createCallerFactory(itemRouter)(
      ctxFor("admin-1", "admin"),
    ).get({ id: ITEM });
    expect(asAdmin?.ItemRecords).toHaveLength(2);
  });
});
