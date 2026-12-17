import { defineConfig } from "drizzle-kit"

// Every block adds its table as `src/<module>-table.ts`.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/*-table.ts",
  out: "./drizzle",
})
