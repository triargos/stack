import { Api } from "@repo/contract/api"
import { Context, Layer } from "effect"
import { HttpApiClient } from "effect/http-api"

export class ApiClient extends Context.Service<ApiClient>()("{{stack:packageName}}/api-client/ApiClient", {
  make: HttpApiClient.make(Api),
}) {}

export const ApiClientLayer = Layer.effect(ApiClient, ApiClient.make)
