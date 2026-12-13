import { describe, it, expect, beforeEach } from "vitest";
import { createCallerFactory } from "@/server/trpc";
import { itemRecordRouter } from "../itemRecord";
import prismaMock from "@/server/lib/__mocks__/prisma";

// prisma is globally mocked in vitest.setup.ts

const ctx = {
  prisma: prismaMock as never,
  user: {
    id: "user-1",
    name: "Test User",
    email: "test@example.com",
    role: "user",
  },
  apiToken: null,
  req: new Request("http://localhost"),
  res: {} as Response,
};

const lastFindManyArgs = () => {
  const calls = prismaMock.itemRecord.findMany.mock.calls;
  return calls[calls.length - 1]?.[0];
};

const lastCountArgs = () => {
  const calls = prismaMock.itemRecord.count.mock.calls;
  return calls[calls.length - 1]?.[0];
};

const caller = createCallerFactory(itemRecordRouter)(ctx as never);

describe("itemRecord.list filters", () => {
  beforeEach(() => {
    prismaMock.itemRecord.findMany.mockResolvedValue([] as never);
    prismaMock.itemRecord.count.mockResolvedValue(0 as never);
  });

  it("lists everything when no filter is given", async () => {
    await caller.list({ page: 0, pageSize: 10 });
    const args = lastFindManyArgs();
    expect(args?.where).toEqual({});
    expect(lastCountArgs()).toEqual({ where: {} });
  });

  it("narrows to one item, and counts the same set", async () => {
    const itemId = "6aa5edb5-e72b-429f-b47a-1ef6db3c3fa4";
    await caller.list({ itemId, page: 0, pageSize: 10 });
    const args = lastFindManyArgs();
    expect(args?.where).toEqual({ itemId });
    expect(lastCountArgs()).toEqual({ where: { itemId } });
  });

  it("narrows to one person's records", async () => {
    await caller.list({ userId: "user-1", page: 1, pageSize: 20 });
    const args = lastFindManyArgs();
    expect(args?.where).toEqual({ actionByUserId: "user-1" });
    expect(args?.skip).toBe(20);
    expect(args?.take).toBe(20);
  });
});
