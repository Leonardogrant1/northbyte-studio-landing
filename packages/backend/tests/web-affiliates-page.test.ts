// @vitest-environment node
import { afterEach, expect, test, vi } from "vitest";
import { createElement } from "../../../apps/web/node_modules/react";
import { renderToString } from "../../../apps/web/node_modules/react-dom/server";
import AffiliatesAdminPage from "../../../apps/web/src/app/admin/(dashboard)/affiliates/page";

vi.mock("convex/react", () => ({
  useConvexAuth: () => ({ isAuthenticated: false, isLoading: true }), useQuery: () => undefined, useMutation: () => async () => {}, useAction: () => async () => {},
}));
afterEach(() => { vi.useRealTimers(); });

test("Affiliates: Das HTML vom Server hängt nicht von seiner Uhr und Zeitzone ab", () => {
  const htmlAt = (iso: string) => {
    vi.useFakeTimers({ now: new Date(iso) });
    return renderToString(createElement(AffiliatesAdminPage));
  };
  const html = htmlAt("2027-03-05T12:00Z");
  expect(html).toContain("Performance im Überblick");
  expect(htmlAt("2027-03-06T12:00Z")).toBe(html);
});
