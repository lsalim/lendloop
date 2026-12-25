/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

// "Today" for every test, so date rules don't depend on when tests run.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-01T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

function setup() {
  const t = convexTest(schema, modules);
  /** A signed-in person whose users row has been created, as the app does after sign-in. */
  async function signIn(name: string) {
    const id = name.toLowerCase();
    const as = t.withIdentity({
      issuer: "https://test.local",
      subject: id,
      tokenIdentifier: `https://test.local|${id}`,
      email: `${id}@test.local`,
      givenName: name,
    });
    await as.mutation(api.users.store, {});
    return as;
  }
  return { t, signIn };
}

const drill = {
  name: "Cordless drill",
  description: "18V",
  category: "power_tools",
  condition: "good",
} as const;

describe("access rules", () => {
  test("sign-in creates one user, always with role user", async () => {
    const { t, signIn } = setup();
    const ann = await signIn("Ann");
    await ann.mutation(api.users.store, {}); // signing in again

    const users = await t.run((ctx) => ctx.db.query("users").collect());
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ firstName: "Ann", email: "ann@test.local", role: "user" });

    // Admin is set only from the CLI, and a later sign-in keeps it.
    await t.mutation(internal.users.setRole, { email: "ann@test.local", role: "admin" });
    await ann.mutation(api.users.store, {});
    expect(await ann.query(api.users.me, {})).toMatchObject({ role: "admin" });
  });

  test("signed-out callers are refused", async () => {
    const { t } = setup();
    await expect(t.query(api.tools.list, { today: "2027-01-01" })).rejects.toThrow("You must be signed in.");
    await expect(t.mutation(api.tools.create, drill)).rejects.toThrow("You must be signed in.");
  });

  test("signed out, the public list sends only name and category", async () => {
    const { t, signIn } = setup();
    const ann = await signIn("Ann");
    const ben = await signIn("Ben");
    await ann.mutation(api.tools.create, drill);
    const tentId = await ann.mutation(api.tools.create, {
      ...drill,
      name: "Tent",
      category: "camping",
    });
    const loanId = await ben.mutation(api.loans.request, {
      toolId: tentId,
      startDate: "2027-01-01",
      endDate: "2027-01-03",
    });
    await ann.mutation(api.loans.approve, { loanId });

    // Exactly these keys and values: no ids, owners, descriptions or dates.
    // The tent is out on loan today, so it isn't listed.
    expect(await t.query(api.tools.listPublic, { today: "2027-01-01" })).toStrictEqual([
      { name: "Cordless drill", category: "power_tools" },
    ]);
    // Once it's marked returned, it's listed again.
    await ann.mutation(api.loans.markReturned, { loanId });
    expect(await t.query(api.tools.listPublic, { today: "2027-01-01" })).toHaveLength(2);
  });

  test("only the owner can edit or delete a tool", async () => {
    const { signIn } = setup();
    const ann = await signIn("Ann");
    const ben = await signIn("Ben");
    const toolId = await ann.mutation(api.tools.create, drill);

    await expect(
      ben.mutation(api.tools.update, { toolId, ...drill, name: "Mine now" }),
    ).rejects.toThrow("You can only change your own tools.");
    await expect(ben.mutation(api.tools.remove, { toolId })).rejects.toThrow(
      "You can only change your own tools.",
    );

    await ann.mutation(api.tools.update, { toolId, ...drill, name: "Drill" });
    const [tool] = await ben.query(api.tools.list, { today: "2027-01-01" });
    expect(tool).toMatchObject({ name: "Drill", ownerFirstName: "Ann", isMine: false });
  });

  test("only the tool's owner can approve, decline or mark returned", async () => {
    const { signIn } = setup();
    const ann = await signIn("Ann");
    const ben = await signIn("Ben");
    const toolId = await ann.mutation(api.tools.create, drill);
    const loanId = await ben.mutation(api.loans.request, {
      toolId,
      startDate: "2027-01-08",
      endDate: "2027-01-10",
    });

    for (const fn of [api.loans.approve, api.loans.decline, api.loans.markReturned]) {
      await expect(ben.mutation(fn, { loanId })).rejects.toThrow(
        "Only the tool's owner can do this.",
      );
    }
    await expect(
      ben.mutation(api.loans.request, { toolId, startDate: "2027-01-20", endDate: "2027-01-21" }),
    ).rejects.toThrow("You already have a pending request for this tool.");
    await expect(
      ann.mutation(api.loans.request, { toolId, startDate: "2027-01-20", endDate: "2027-01-21" }),
    ).rejects.toThrow("You can't borrow your own tool.");

    await ann.mutation(api.loans.approve, { loanId });
    await ann.mutation(api.loans.markReturned, { loanId });
    expect(await ben.query(api.loans.myRequests, {})).toMatchObject([{ status: "returned" }]);
  });

  test("overlapping dates can't be approved; the next day can", async () => {
    const { signIn } = setup();
    const ann = await signIn("Ann");
    const ben = await signIn("Ben");
    const cat = await signIn("Cat");
    const toolId = await ann.mutation(api.tools.create, drill);

    // Both pending at once, so approve is the check that has to catch it.
    const bens = await ben.mutation(api.loans.request, {
      toolId,
      startDate: "2027-01-08",
      endDate: "2027-01-10",
    });
    const cats = await cat.mutation(api.loans.request, {
      toolId,
      startDate: "2027-01-10", // shares Ben's last day
      endDate: "2027-01-12",
    });

    await ann.mutation(api.loans.approve, { loanId: bens });
    await expect(ann.mutation(api.loans.approve, { loanId: cats })).rejects.toThrow(
      "These dates overlap an approved loan.",
    );

    await ann.mutation(api.loans.decline, { loanId: cats });
    const catsNext = await cat.mutation(api.loans.request, {
      toolId,
      startDate: "2027-01-11",
      endDate: "2027-01-12",
    });
    await ann.mutation(api.loans.approve, { loanId: catsNext });

    const statuses = (await ann.query(api.loans.incoming, {})).map((l) => l.status).sort();
    expect(statuses).toEqual(["approved", "approved", "declined"]);
  });

  test("a late tool blocks new approvals until it is returned", async () => {
    const { signIn } = setup();
    const ann = await signIn("Ann");
    const ben = await signIn("Ben");
    const cat = await signIn("Cat");
    const toolId = await ann.mutation(api.tools.create, drill);

    const bens = await ben.mutation(api.loans.request, {
      toolId,
      startDate: "2027-01-02",
      endDate: "2027-01-03",
    });
    await ann.mutation(api.loans.approve, { loanId: bens });
    const cats = await cat.mutation(api.loans.request, {
      toolId,
      startDate: "2027-01-20",
      endDate: "2027-01-21",
    });

    // Ben's loan ended on the 3rd and was never returned.
    vi.setSystemTime(new Date("2027-01-10T12:00:00Z"));
    await expect(ann.mutation(api.loans.approve, { loanId: cats })).rejects.toThrow(
      "This tool is overdue and must be returned first.",
    );
    await expect(ann.mutation(api.tools.remove, { toolId })).rejects.toThrow(
      "This tool has an approved loan. Mark it returned before deleting.",
    );

    await ann.mutation(api.loans.markReturned, { loanId: bens });
    await ann.mutation(api.loans.approve, { loanId: cats });
  });
  test("admin functions refuse normal users", async () => {
    const { t, signIn } = setup();
    const ann = await signIn("Ann");
    const ben = await signIn("Ben");
    const toolId = await ann.mutation(api.tools.create, drill);
    const annId = (await ann.query(api.users.me, {}))!._id;

    // Ben is a normal user: every admin function refuses him.
    await expect(ben.query(api.admin.listTools, {})).rejects.toThrow("Admins only.");
    await expect(ben.query(api.admin.listLoans, {})).rejects.toThrow("Admins only.");
    await expect(ben.mutation(api.admin.removeTool, { toolId })).rejects.toThrow("Admins only.");
    await expect(
      ben.mutation(api.admin.setTrusted, { userId: annId, trusted: true }),
    ).rejects.toThrow("Admins only.");
    // Signed out: refused too.
    await expect(t.query(api.admin.listLoans, {})).rejects.toThrow("You must be signed in.");

    // Made admin from the CLI, Ben can use them.
    await t.mutation(internal.users.setRole, { email: "ben@test.local", role: "admin" });
    await ben.mutation(api.admin.setTrusted, { userId: annId, trusted: true });
    expect(await ann.query(api.tools.list, { today: "2027-01-01" })).toMatchObject([
      { name: "Cordless drill", ownerTrusted: true },
    ]);
    await ben.mutation(api.admin.removeTool, { toolId });
    expect(await ben.query(api.admin.listTools, {})).toEqual([]);
  });
});
