import { HttpApi } from "effect/http-api"
import { HealthApi } from "./health-api.ts"

export const Api = HttpApi.make("api").add(HealthApi).prefix("/api")
