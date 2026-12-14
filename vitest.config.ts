import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 30000,
    // Integration tests share one PostgreSQL test database.
    fileParallelism: false,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://studio:studio@localhost:5432/studio_test",
      DEMO_MODE: "1",
      STOREFRONT_SHARED_SECRET: "test-secret",
    },
  },
});
