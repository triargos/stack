import { Api } from "@repo/contract/api"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"

export const HealthControllerLayer = HttpApiBuilder.group(Api, "health", (handlers) =>
  handlers.handle("getHealth", () => Effect.succeed({ status: "ok" as const })),
)
