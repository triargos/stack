import { defineConfig } from "drizzle-kit"

// Every block adds its tables as `src/<module>/<module>-table.ts`.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/**/*-table.ts",
  out: "./drizzle",
})
