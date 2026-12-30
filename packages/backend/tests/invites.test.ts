import { describe, expect, test } from "vitest";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { modules, useConvexTestEnv } from "./helpers";

useConvexTestEnv();

async function seed(opts: { role?: "affiliate" | "creator"; commissionOnRenewals?: boolean; used?: boolean } = {}) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const adminId = await ctx.db.insert("users", { clerkId: "admin", email: "a@x.de", type: "admin", createdAt: 1, updatedAt: 1 });
    await ctx.db.insert("users", { clerkId: "other", email: "o@x.de", type: "creator", createdAt: 1, updatedAt: 1 });
    const inviteId = await ctx.db.insert("user_invites", {
      email: "aff@x.de",
      role: opts.role ?? "affiliate",
      invitedBy: adminId,
      createdAt: 1,
      token: "tok",
      affiliateCode: "AFF1",
      ...(opts.commissionOnRenewals !== undefined ? { commissionOnRenewals: opts.commissionOnRenewals } : {}),
      ...(opts.used ? { usedAt: 5 } : {}),
    });
    return { inviteId };
  });
  return { t, ...ids };
}

async function accept(t: ReturnType<typeof convexTest>, inviteId: any) {
  const userId = await t
    .withIdentity({ subject: "aff-clerk", email: "aff@x.de" })
    .mutation(api.users.mutations.createUserFromInvite, { inviteId });
  return await t.run((ctx) =>
    ctx.db.query("affiliate_profiles").withIndex("by_user", (q) => q.eq("userId", userId)).first(),
  );
}

describe("Einladung mit Provision auf Verlängerungen", () => {
  test("Einladung mit true: Profil bekommt true", async () => {
    const { t, inviteId } = await seed({ commissionOnRenewals: true });
    expect((await accept(t, inviteId))?.commissionOnRenewals).toBe(true);
  });

  test("ohne Angabe: Profil wie bisher (nicht true)", async () => {
    const { t, inviteId } = await seed();
    expect((await accept(t, inviteId))?.commissionOnRenewals ?? false).toBe(false);
  });

  test("offene Einladung nachträglich umgestellt, dann angenommen: Profil true", async () => {
    const { t, inviteId } = await seed();
    await t.withIdentity({ subject: "admin" }).mutation(api.user_invites.mutations.setCommissionOnRenewals, {
      inviteId,
      commissionOnRenewals: true,
    });
    expect((await accept(t, inviteId))?.commissionOnRenewals).toBe(true);
  });

  test("create speichert das Feld", async () => {
    const { t } = await seed();
    const id = await t.withIdentity({ subject: "admin" }).mutation(api.user_invites.mutations.create, {
      email: "n@x.de",
      role: "affiliate",
      affiliateCode: "NEW1",
      commissionOnRenewals: true,
    });
    const inv = await t.run((ctx) => ctx.db.get(id));
    expect(inv?.commissionOnRenewals).toBe(true);
  });

  test("angenommene Einladung: Fehler, nichts geändert", async () => {
    const { t, inviteId } = await seed({ used: true });
    await expect(
      t.withIdentity({ subject: "admin" }).mutation(api.user_invites.mutations.setCommissionOnRenewals, {
        inviteId,
        commissionOnRenewals: true,
      }),
    ).rejects.toMatchObject({ data: "Die Einladung wurde bereits angenommen." });
    expect((await t.run((ctx) => ctx.db.get(inviteId)))?.commissionOnRenewals).toBeUndefined();
  });

  test("andere Rolle: Fehler, nichts geändert", async () => {
    const { t, inviteId } = await seed({ role: "creator" });
    await expect(
      t.withIdentity({ subject: "admin" }).mutation(api.user_invites.mutations.setCommissionOnRenewals, {
        inviteId,
        commissionOnRenewals: true,
      }),
    ).rejects.toMatchObject({ data: "Nur Affiliate-Einladungen haben diese Einstellung." });
    expect((await t.run((ctx) => ctx.db.get(inviteId)))?.commissionOnRenewals).toBeUndefined();
  });

  test("gelöschte Einladung: Fehler", async () => {
    const { t, inviteId } = await seed();
    await t.run((ctx) => ctx.db.delete(inviteId));
    await expect(
      t.withIdentity({ subject: "admin" }).mutation(api.user_invites.mutations.setCommissionOnRenewals, {
        inviteId,
        commissionOnRenewals: true,
      }),
    ).rejects.toMatchObject({ data: "Einladung nicht gefunden." });
  });

  test("ohne Admin oder ohne Login: Fehler, nichts geändert", async () => {
    const { t, inviteId } = await seed();
    const args = { inviteId, commissionOnRenewals: true };
    await expect(t.withIdentity({ subject: "other" }).mutation(api.user_invites.mutations.setCommissionOnRenewals, args)).rejects.toThrow();
    await expect(t.mutation(api.user_invites.mutations.setCommissionOnRenewals, args)).rejects.toThrow();
    expect((await t.run((ctx) => ctx.db.get(inviteId)))?.commissionOnRenewals).toBeUndefined();
  });
});

describe("Kein zweites Affiliate-Profil", () => {
  const profileFor = (t: ReturnType<typeof convexTest>, clerkId: string, email: string) =>
    t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { clerkId, email, name: "Alt", type: "affiliate", createdAt: 1, updatedAt: 1 });
      await ctx.db.insert("affiliate_profiles", {
        userId, affiliateCode: "OLD", commissionType: "percentage", commissionAmount: 20, isActive: true,
      });
      return userId;
    });
  const snapshot = (t: ReturnType<typeof convexTest>) =>
    t.run(async (ctx) => ({
      users: await ctx.db.query("users").collect(),
      invites: await ctx.db.query("user_invites").collect(),
      profiles: await ctx.db.query("affiliate_profiles").collect(),
    }));

  test("Einladung an jemanden mit Profil wird abgelehnt, egal wie die E-Mail geschrieben ist", async () => {
    const { t } = await seed();
    await profileFor(t, "lena", "Lena@X.de");
    const before = await snapshot(t);
    const create = (email: string, role: "affiliate" | "support") =>
      t.withIdentity({ subject: "admin" }).mutation(api.user_invites.mutations.create, { email, role, affiliateCode: role === "affiliate" ? "NEW" : undefined });
    await expect(create("lENA@x.de", "affiliate")).rejects.toMatchObject({
      data: "Diese Person hat schon ein Affiliate-Profil. Bitte dort bearbeiten.",
    });
    expect(await snapshot(t)).toEqual(before);
    // Andere Rolle sowie User ohne Profil gehen weiter
    await create("lena@x.de", "support");
    await create("o@x.de", "affiliate");
  });

  test("Annehmen einer Affiliate-Einladung mit vorhandenem Profil: Fehler, nichts geändert", async () => {
    const { t, inviteId } = await seed();
    await profileFor(t, "aff-clerk", "aff@x.de");
    const before = await snapshot(t);
    await expect(accept(t, inviteId)).rejects.toMatchObject({
      data: "Du hast schon ein Affiliate-Profil. Bitte wende dich an NorthByte Studio.",
    });
    expect(await snapshot(t)).toEqual(before);
  });

  test("andere Rolle annehmen geht mit vorhandenem Profil wie bisher", async () => {
    const { t, inviteId } = await seed({ role: "creator" });
    const userId = await profileFor(t, "aff-clerk", "aff@x.de");
    expect((await accept(t, inviteId))?.affiliateCode).toBe("OLD");
    const after = await snapshot(t);
    expect(after.users.find((u) => u._id === userId)?.type).toBe("creator");
    expect(after.profiles).toHaveLength(1);
  });

  test("User ohne Profil bekommt durch eine Affiliate-Einladung eines", async () => {
    const { t, inviteId } = await seed();
    await t.run((ctx) => ctx.db.insert("users", { clerkId: "aff-clerk", email: "aff@x.de", type: "creator", createdAt: 1, updatedAt: 1 }));
    expect((await accept(t, inviteId))?.affiliateCode).toBe("AFF1");
  });
});
