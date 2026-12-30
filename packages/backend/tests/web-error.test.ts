import { describe, expect, test } from "vitest";
import { ConvexError } from "convex/values";
// Die Web-App hat keinen eigenen Test-Runner, deshalb liegt der Test hier
import { convexErrorText } from "../../../apps/web/src/lib/convex/error-text";

describe("convexErrorText", () => {
  test("liest reinen Text und { message, fields }", () => {
    expect(convexErrorText(new ConvexError("Schon vergeben."))).toBe("Schon vergeben.");
    expect(convexErrorText(new ConvexError({ message: "IBAN ungültig.", fields: [] }))).toBe("IBAN ungültig.");
  });

  test("Englisch: eigene Fassung oder die der Felder, nie der deutsche Text", () => {
    const both = { message: "Geändert.", messages: { de: "Geändert.", en: "Changed." }, fields: [] };
    expect(convexErrorText(new ConvexError(both), "en")).toBe("Changed.");
    expect(convexErrorText(new ConvexError(both), "de")).toBe("Geändert.");
    const fields = [{ field: "iban", message: { de: "Falsch.", en: "Wrong." } }, { field: "bic", message: { de: "Auch.", en: "Too." } }];
    expect(convexErrorText(new ConvexError({ message: "Falsch. Auch.", fields }), "en")).toBe("Wrong. Too.");
    for (const data of ["Profil fehlt.", { message: "Nur deutsch.", fields: [] }, { message: "Nur deutsch.", fields: [{ field: "a", message: { de: "x" } }, null] }]) {
      expect(convexErrorText(new ConvexError(data), "en")).toBeNull();
    }
  });

  test("alles andere: null, damit der Aufrufer seinen bisherigen Text zeigt", () => {
    for (const err of [new Error("x"), "x", null, undefined, new ConvexError(""), new ConvexError(5), new ConvexError(null), new ConvexError({ fields: [] })]) {
      expect(convexErrorText(err)).toBeNull();
    }
  });
});
