import { FetchHttpClient } from "effect/http"

/** How the page sends requests: as they are, until the `login-page` block replaces this file. */
export const HttpClientLayer = FetchHttpClient.layer
