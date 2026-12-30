import { afterEach, beforeEach, vi } from "vitest";

export const modules = import.meta.glob("../convex/**/*.ts");

export const SECRET = "test-secret-0123456789-0123456789-abcdef";

// Server-Secret setzen und Timer faken: geplante Pushes (notifications.dispatch.notify) laufen nie, also kein Netzwerk.
export function useConvexTestEnv() {
  beforeEach(() => {
    process.env.INTERNAL_API_SECRET = SECRET;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.INTERNAL_API_SECRET;
  });
}
