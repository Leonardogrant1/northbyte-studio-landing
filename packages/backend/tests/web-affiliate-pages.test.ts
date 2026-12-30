import { describe, expect, test } from "vitest";
// Die Web-App hat keinen eigenen Test-Runner, deshalb liegt der Test hier
import { loginPath, redirectFor, safeTarget, signupPath } from "../../../apps/web/src/lib/admin-routes";
import { affiliateStatus } from "../../../apps/web/src/lib/affiliate-status";
import { afterSaveText } from "../../../apps/web/src/lib/statements";

describe("Zugriff auf die Seiten", () => {
  const PAGES = ["/admin/affiliate", "/admin/affiliate/documents", "/admin/affiliate/settings"];
  const blocked = (type: string, path: string, aiLabVisible?: boolean) => redirectFor(path, { type, aiLabVisible });

  test("Affiliate-Seiten für Affiliates und Admins, sonst zurück zur eigenen Startseite", () => {
    for (const page of PAGES) {
      expect(blocked("affiliate", page)).toBeNull();
      expect(blocked("admin", page)).toBeNull();
      expect(blocked("support", page)).toBe("/admin/support");
      expect(blocked("creator", page)).toBe("/admin/creator-dashboard");
    }
  });
  test("/admin/affiliates gehört nicht dazu, sondern nur Admins", () => {
    expect(blocked("admin", "/admin/affiliates")).toBeNull();
    expect(blocked("affiliate", "/admin/affiliates")).toBe("/admin/affiliate");
    expect(blocked("creator", "/admin/affiliates")).toBe("/admin/creator-dashboard");
    expect(blocked("support", "/admin/affiliates")).toBe("/admin/support");
  });
  test("bisherige Regeln", () => {
    for (const page of ["/admin", "/admin/payments", "/admin/payments/x", "/admin/users", "/admin/support"]) {
      expect(blocked("creator", page)).toBe("/admin/creator-dashboard");
      expect(blocked("affiliate", page)).toBe("/admin/affiliate");
      expect(blocked("admin", page)).toBeNull();
    }
    for (const page of ["/admin/media", "/admin/creator-dashboard", "/admin/contents"]) expect(blocked("creator", page)).toBeNull();
    expect(blocked("creator", "/admin/ai-lab")).toBe("/admin/creator-dashboard");
    expect(blocked("creator", "/admin/ai-lab", true)).toBeNull();
    expect(blocked("support", "/admin/support/1")).toBeNull();
  });
});

describe("Ziel nach dem Anmelden", () => {
  test("interne Seiten unter /admin/, auch mit Parametern", () => {
    for (const target of ["/admin/affiliate/documents", "/admin/affiliate/settings", "/admin/bugs?app=a%20b&x=1"]) {
      expect(safeTarget(target)).toBe(target);
      const login = new URL(loginPath(target), "https://example.org");
      expect(login.pathname).toBe("/admin/login");
      expect(safeTarget(login.searchParams.get("next"))).toBe(target);
      // Hin zum Registrieren und wieder zurück
      const signup = new URL(signupPath(login.searchParams.get("next")), "https://example.org");
      expect(signup.pathname).toBe("/admin/signup");
      expect(loginPath(signup.searchParams.get("next"))).toBe(loginPath(target));
    }
  });
  test("höchstens 1.000 Zeichen", () => {
    const longest = `/admin/${"x".repeat(993)}`;
    expect(safeTarget(longest)).toBe(longest);
    expect(safeTarget(`${longest}x`)).toBeNull();
  });
  test("alles andere fällt weg", () => {
    const bad = [
      null, "", "/", "/admin", "/admin/", "/creators", "/administrator/x", "admin/affiliate", " /admin/x",
      "https://evil.example/admin/x", "//evil.example/admin/x", "/admin//evil.example", "/\\evil.example/admin/", "/admin/\\evil.example", "\\/admin/x",
      "javascript:alert(1)", "/admin/javascript:alert(1)", "/admin/%6aavascript:alert(1)",
      "%2F%2Fevil.example", "/admin/%2F%2Fevil.example", "/admin/%5Cevil.example", "/admin/%255Cevil.example", "/admin/%252F%252Fevil.example",
      "/admin/../creators", "/admin/..", "/admin/%2e%2e/creators", "/admin/%252e%252e/creators", "/admin/./x/../../..//evil.example",
      "/admin/x\n", "/admin/\t/evil.example", "/admin/%0d%0aSet-Cookie:x", "/admin/%", "/admin/%E0%A4%A",
      "/admin/login", "/admin/login/", "/admin/login?next=/admin/x", "/admin/signup", "/admin/signup?token=1", "/admin/%6Cogin", "/admin/LOGIN", "/admin/x/../login", "/admin/login#x",
      "/admin/.. ", "/admin/..%20", "/admin/x ", "/admin/x%20", "/admin/x\u00a0", "/admin/login ", "/admin/login%20", "/admin/signup%20%20", "/admin/login%2520/", "/admin/login%C2%A0", `/admin/${"x".repeat(1000)}`,
    ];
    for (const target of bad) {
      expect([target, safeTarget(target)]).toEqual([target, null]);
      expect(loginPath(target)).toBe("/admin/login");
      expect(signupPath(target)).toBe("/admin/signup");
    }
  });
});

describe("Zähler und Hinweise", () => {
  type Input = Parameters<typeof affiliateStatus>[0];
  const of = (type: string, billing: object | null, complete: boolean, documents: object[] = [], preparing: object[] = []) =>
    ({ profile: { commissionType: type }, mine: { billing, meta: { complete } }, statements: { documents, preparing } }) as unknown as Input;
  const failed = new Error("x");

  test("ungeöffnete Dokumente und fehlende Daten", () => {
    expect(affiliateStatus(of("percentage", null, false, [{}, { openedAt: 1 }, {}]))).toEqual({ newDocuments: 2, dataMissing: true, flatOnly: false });
    expect(affiliateStatus(of("percentage", {}, true))).toEqual({ newDocuments: 0, dataMissing: false, flatOnly: false });
    expect(affiliateStatus(of("percentage", {}, false)).dataMissing).toBe(true);
  });
  test("reine Pauschale ohne Dokumente: keine Erinnerung; mit früheren Dokumenten schon", () => {
    expect(affiliateStatus(of("flat", null, false))).toEqual({ newDocuments: 0, dataMissing: false, flatOnly: true });
    expect(affiliateStatus(of("flat", null, false, [{ openedAt: 1 }]))).toEqual({ newDocuments: 0, dataMissing: true, flatOnly: false });
    expect(affiliateStatus(of("flat", null, false, [], [{}]))).toMatchObject({ dataMissing: true, flatOnly: false });
    expect(affiliateStatus(of("flat", {}, true))).toMatchObject({ dataMissing: false, flatOnly: false });
  });
  test("beim Laden, ohne Profil und bei Fehlern keine Behauptung; der Rest zählt weiter", () => {
    const nothing = { newDocuments: 0, dataMissing: false, flatOnly: false };
    expect(affiliateStatus({ profile: undefined, mine: undefined, statements: undefined })).toEqual(nothing);
    expect(affiliateStatus({ profile: null, mine: null, statements: null })).toEqual(nothing);
    expect(affiliateStatus({ profile: failed, mine: failed, statements: failed })).toEqual(nothing);
    expect(affiliateStatus({ ...of("percentage", null, false, [{}]), mine: failed })).toEqual({ ...nothing, newDocuments: 1 });
    expect(affiliateStatus({ ...of("percentage", null, false), statements: failed })).toEqual({ ...nothing, dataMissing: true });
    expect(affiliateStatus({ ...of("flat", null, false), statements: failed })).toEqual(nothing);
  });
});

test("nach dem ersten vollständigen Speichern steht, wie es weitergeht", () => {
  const may = Date.UTC(2027, 4, 5);
  expect(afterSaveText({ drafts: 1, noVatId: false }, may)).toBe("Deine offene Abrechnung erstellen wir jetzt automatisch. Du findest sie in Kürze unter „Dokumente“.");
  expect(afterSaveText({ drafts: 2, noVatId: false }, may)).toContain("Deine offenen Abrechnungen erstellen wir jetzt automatisch.");
  expect(afterSaveText({ drafts: 0, noVatId: false }, may)).toMatch(/^Wir rechnen jeden Monatsanfang/);
  // Ohne USt-IdNr. bleibt der Entwurf liegen, bis der Fall geklärt ist
  expect(afterSaveText({ drafts: 1, noVatId: true }, may)).not.toContain("automatisch");
  expect(afterSaveText({ drafts: 1, noVatId: false }, may, "en")).toContain("“Documents”");
});
