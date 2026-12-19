import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    globals: true,
    exclude: ["e2e/**", "node_modules/**", ".next/**"],
    // The push gate runs these tests while the backend tests load the machine; component tests that click through a
    // dialog then pass the 5 s default although they pass alone in about a second.
    testTimeout: 15_000,
  },
});
