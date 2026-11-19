import { defineConfig } from "prisma/config";

// Only used by the Prisma CLI (generate, migrate). The app opens its database itself: see src/infrastructure/persistence/database.ts.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL ?? "file:../data/posts.db" },
});
