import { HttpApi } from "effect/http-api"
import { HealthApi } from "./health-api.ts"

/** Every endpoint is under `/api`; any other path is free for a page. */
export const Api = HttpApi.make("api").add(HealthApi).prefix("/api")
