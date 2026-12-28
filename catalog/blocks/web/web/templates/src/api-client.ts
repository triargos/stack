import { Api } from "@repo/contract/api"
import { Context, Layer } from "effect"
import { HttpApiClient } from "effect/http-api"

/** The server's `Api`, called on the page's own origin. */
export class ApiClient extends Context.Service<ApiClient>()("{{stack:packageName}}/api-client/ApiClient", {
  make: HttpApiClient.make(Api),
}) {}

export const ApiClientLayer = Layer.effect(ApiClient, ApiClient.make)
