import { HttpApi } from "effect/http-api"
import { HealthApi } from "./health-api.ts"

export class Api extends HttpApi.make("api").add(HealthApi) {}
