import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Effect } from "effect"
import { Db } from "./db.ts"
import { migrateDatabase } from "./migrations.ts"

migrateDatabase.pipe(
  Effect.andThen(Effect.log("migrations applied")),
  Effect.provide([Db.layer, NodeServices.layer]),
  NodeRuntime.runMain,
)
