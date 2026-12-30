import { describe, expect, test } from "vitest";
import { ConvexError } from "convex/values";
// Die Web-App hat keinen eigenen Test-Runner, deshalb liegt der Test hier
import { convexErrorText } from "../../../apps/web/src/lib/convex/error-text";

describe("convexErrorText", () => {
  test("liest reinen Text und { message, fields }", () => {
    expect(convexErrorText(new ConvexError("Schon vergeben."))).toBe("Schon vergeben.");
    expect(convexErrorText(new ConvexError({ message: "IBAN ungültig.", fields: [] }))).toBe("IBAN ungültig.");
  });

  test("alles andere: null, damit der Aufrufer seinen bisherigen Text zeigt", () => {
    for (const err of [new Error("x"), "x", null, undefined, new ConvexError(""), new ConvexError(5), new ConvexError(null), new ConvexError({ fields: [] })]) {
      expect(convexErrorText(err)).toBeNull();
    }
  });
});
