# Migrations

`pnpm db:generate` writes one folder per migration here from the tables in `src/**/*-table.ts`.
`pnpm db:migrate` applies the ones the database has not seen.
