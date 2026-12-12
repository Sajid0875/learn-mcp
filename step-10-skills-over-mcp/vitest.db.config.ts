import { defineConfig } from "vitest/config";
export default defineConfig({ test: { environment: "node", include: ["test-db/**/*.test.ts"], testTimeout: 20000, hookTimeout: 20000 } });
