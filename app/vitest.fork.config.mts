import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/** Integration tests against the LOCAL anvil fork + seeded fixture (npm run test:fork). */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["test/integration/**/*.fork.test.ts"], environment: "node", testTimeout: 60_000, hookTimeout: 30_000, fileParallelism: false },
});
