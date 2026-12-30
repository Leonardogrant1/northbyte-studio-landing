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
    // Für eine andere Rolle gilt der allgemeine Text
    await expect(create("lena@x.de", "support")).rejects.toMatchObject({
      data: "Diese Person hat schon einen Zugang als Affiliate. Eine neue Einladung kann sie nicht annehmen.",
    });
    expect(await snapshot(t)).toEqual(before);
  });

  test.each(["admin", "creator", "affiliate", "support"] as const)("wer schon einen Zugang hat, bekommt keine Einladung als %s", async (role) => {
    const { t } = await seed();
    const before = await snapshot(t);
    const create = (email: string) =>
      t.withIdentity({ subject: "admin" }).mutation(api.user_invites.mutations.create, { email, role, affiliateCode: role === "affiliate" ? "NEW" : undefined });
    for (const [email, has] of [[" O@X.de ", "Creator"], ["a@x.de", "Admin"]]) {
      await expect(create(email)).rejects.toMatchObject({
        data: `Diese Person hat schon einen Zugang als ${has}. Eine neue Einladung kann sie nicht annehmen.`,
      });
    }
    expect(await snapshot(t)).toEqual(before);
    // Alle anderen wie bisher
    await create("neu@x.de");
  });

  test("Annehmen einer Affiliate-Einladung mit vorhandenem Profil: Fehler, nichts geändert", async () => {
    const { t, inviteId } = await seed();
    await profileFor(t, "aff-clerk", "aff@x.de");
    const before = await snapshot(t);
    await expect(accept(t, inviteId)).rejects.toMatchObject({
      data: {
        message: "Du hast schon ein Affiliate-Profil. Bitte wende dich an NorthByte Studio.",
        messages: {
          de: "Du hast schon ein Affiliate-Profil. Bitte wende dich an NorthByte Studio.",
          en: "You already have an affiliate profile. Please contact NorthByte Studio.",
        },
        fields: [],
      },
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

describe("Offene Einladung nach dem Anmelden annehmen", () => {
  const claimAs = (t: ReturnType<typeof convexTest>, inviteId: any, identity: Record<string, unknown> = {}, args = {}) =>
    t.withIdentity({ subject: "aff-clerk", email: "aff@x.de", emailVerified: true, ...identity })
      .mutation(api.users.mutations.createUserFromInvite, { inviteId, onlyNew: true, ...args });
  const all = (t: ReturnType<typeof convexTest>) => t.run(async (ctx) => ({
    users: await ctx.db.query("users").collect(), invites: await ctx.db.query("user_invites").collect(),
    profiles: await ctx.db.query("affiliate_profiles").collect(), apps: await ctx.db.query("user_app_assignments").collect(),
  }));

  test.each(["admin", "creator", "affiliate", "support"] as const)("neuer User als %s, Schreibweise der E-Mail egal", async (role) => {
    const { t, inviteId } = await seed();
    await t.run((ctx) => ctx.db.patch(inviteId, { role }));
    const userId = await claimAs(t, inviteId, { email: "AFF@x.de" }, { name: "Lena" });
    const after = await all(t);
    expect(after.users.find((u) => u._id === userId)).toMatchObject({ clerkId: "aff-clerk", type: role, name: "Lena" });
    expect(after.invites[0].usedAt).toBeDefined();
    expect(after.profiles).toHaveLength(role === "affiliate" ? 1 : 0);
  });

  test("fremde, fehlende oder unbestätigte Adresse und ohne Login: nichts geändert", async () => {
    const { t, inviteId } = await seed();
    const before = await all(t);
    for (const identity of [{ email: "fremd@x.de" }, { email: undefined }]) await expect(claimAs(t, inviteId, identity)).rejects.toThrow("not issued to your account");
    await expect(claimAs(t, inviteId, { emailVerified: false })).rejects.toMatchObject({ data: { messages: { en: "Please confirm your email address first." } } });
    await expect(t.mutation(api.users.mutations.createUserFromInvite, { inviteId })).rejects.toThrow("Unauthenticated");
    expect(await all(t)).toEqual(before);
  });

  test("zwei Tabs oder Registrierung und Anmeldung zugleich: ein User, ein Profil, kein Fehler", async () => {
    const { t, inviteId } = await seed();
    const [a, b] = await Promise.all([claimAs(t, inviteId), claimAs(t, inviteId)]);
    const after = await all(t);
    // Die Registrierung schickt kein onlyNew
    const c = await claimAs(t, inviteId, {}, { onlyNew: undefined, name: "Neu" });
    expect(new Set([a, b, c]).size).toBe(1);
    expect(await all(t)).toEqual(after);
    expect(after.users).toHaveLength(3);
    expect(after.profiles).toHaveLength(1);
  });

  test("schon benutzte Einladung: für alle anderen weiter ein Fehler", async () => {
    const { t, inviteId } = await seed({ used: true });
    await expect(claimAs(t, inviteId)).rejects.toThrow("already been used");
    await t.run((ctx) => ctx.db.patch(inviteId, { email: "sonst@x.de" }));
    await expect(claimAs(t, inviteId, { subject: "other", email: "o@x.de" })).rejects.toThrow();
  });

  test("wer schon ein User ist, bleibt mit onlyNew unverändert, die Einladung bleibt offen", async () => {
    const { t, inviteId } = await seed();
    const id = await t.run((ctx) => ctx.db.insert("users", { clerkId: "aff-clerk", email: "aff@x.de", type: "creator", createdAt: 1, updatedAt: 1 }));
    const before = await all(t);
    expect(await claimAs(t, inviteId)).toBe(id);
    expect(await all(t)).toEqual(before);
  });
});

describe("Öffentliche Abfragen der Registrierung geben nur das Nötige heraus", () => {
  async function full() {
    const t = convexTest(schema, modules);
    const inviteId = await t.run(async (ctx) => {
      const invitedBy = await ctx.db.insert("users", { clerkId: "admin", email: "a@x.de", type: "admin", createdAt: 1, updatedAt: 1 });
      const appId = await ctx.db.insert("apps", { name: "App", tagline: "", slug: "app", description: "", status: "live" });
      const invite = {
        role: "affiliate" as const, invitedBy, affiliateCode: "AFF1", commissionType: "percentage" as const, commissionAmount: 25,
        appIds: [appId], aiLabVisible: true, commissionOnRenewals: true, language: "en" as const,
      };
      await ctx.db.insert("user_invites", { ...invite, email: "aff@x.de", createdAt: 1, token: "alt" });
      await ctx.db.insert("user_invites", { ...invite, email: "aff@x.de", createdAt: 9, token: "benutzt", usedAt: 9 });
      return await ctx.db.insert("user_invites", { ...invite, email: "aff@x.de", createdAt: 5, token: "tok" });
    });
    return { t, inviteId };
  }

  // toStrictEqual: Jedes weitere Feld fällt hier auf, auch eines, das erst später ins Schema kommt
  test("per E-Mail: nur ID und Rolle der neuesten offenen Einladung", async () => {
    const { t, inviteId } = await full();
    expect(await t.query(api.user_invites.queries.getOpenInviteByEmail, { email: "AFF@x.de" })).toStrictEqual({ _id: inviteId, role: "affiliate" });
    expect(await t.query(api.user_invites.queries.getOpenInviteByEmail, { email: "niemand@x.de" })).toBeNull();
  });
  test("per Token: dazu die E-Mail für das Formular", async () => {
    const { t, inviteId } = await full();
    expect(await t.query(api.user_invites.queries.getByToken, { token: "tok" })).toStrictEqual({ _id: inviteId, email: "aff@x.de", role: "affiliate" });
    for (const token of ["benutzt", "falsch"]) expect(await t.query(api.user_invites.queries.getByToken, { token })).toBeNull();
  });
  test("mit der gekürzten Antwort lässt sich die Einladung annehmen, alles andere kommt vom Server", async () => {
    const { t } = await full();
    const invite = await t.query(api.user_invites.queries.getOpenInviteByEmail, { email: "aff@x.de" });
    expect(await accept(t, invite!._id)).toMatchObject({ affiliateCode: "AFF1", commissionAmount: 25, commissionOnRenewals: true });
  });
  test("Admins sehen in der Liste weiter alles", async () => {
    const { t, inviteId } = await full();
    const list = await t.withIdentity({ subject: "admin" }).query(api.user_invites.queries.getAll, {});
    expect(list?.find((i) => i._id === inviteId)).toMatchObject({ token: "tok", affiliateCode: "AFF1", commissionAmount: 25, language: "en" });
  });
});
