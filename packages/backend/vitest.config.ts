import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Für die Tests der Web-App, deren Dateien sich gegenseitig über "@/" einbinden
  resolve: { alias: [{ find: /^@\//, replacement: fileURLToPath(new URL("../../apps/web/src/", import.meta.url)) }] },
  test: {
    environment: "edge-runtime",
    include: ["tests/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
  },
});
