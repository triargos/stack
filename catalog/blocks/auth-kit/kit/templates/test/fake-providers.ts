import { Effect, Layer, Match, String } from "effect"
import { FetchHttpClient } from "effect/http"
import { vi } from "vitest"

const answer = (url: string, body: string, token: string) => {
  const code = new URLSearchParams(body).get("code") ?? ""

  return Match.value(url).pipe(
    Match.when("https://github.com/login/oauth/access_token", () =>
      Response.json(
        code === "refused"
          ? { error: "bad_verification_code" }
          : { access_token: code, token_type: "bearer" },
      ),
    ),
    Match.when("https://api.github.com/user", () => Response.json({ id: 1, login: "bob", email: null })),
    Match.when("https://api.github.com/user/emails", () =>
      Response.json([{ email: "Bob@Example.com", primary: true, verified: token === "bob" }]),
    ),
    Match.when("https://api.linear.app/oauth/token", () =>
      String.startsWith("anna")(code)
        ? Response.json({ access_token: code, token_type: "Bearer" })
        : Response.json({ error: "invalid_grant" }, { status: 400 }),
    ),
    Match.when("https://api.linear.app/graphql", () =>
      Response.json({
        data: {
          viewer: { id: "1", name: "Anna", email: "anna@example.com" },
          organization: { id: token === "anna-elsewhere" ? "other-workspace" : "our-workspace" },
        },
      }),
    ),
    Match.orElse(() => new Response(`No fake for ${url}`, { status: 500 })),
  )
}

/** GitHub and Linear. The code of a login is its access token too, so it says who logs in. */
export const fakeProvidersLayer = (onRequest: () => void) => {
  const fake: typeof fetch = (input, init) => {
    const request = new Request(input, init)
    const token = String.replace(request.headers.get("authorization") ?? "", "Bearer ", "")
    onRequest()

    return request.text().then((body) => answer(request.url, body, token))
  }

  // Better Auth's providers call the global `fetch`.
  const GlobalFetch = Effect.acquireRelease(
    Effect.sync(() => vi.stubGlobal("fetch", fake)),
    () => Effect.sync(() => vi.unstubAllGlobals()),
  )

  return Layer.effectDiscard(GlobalFetch).pipe(
    Layer.provideMerge(FetchHttpClient.layer),
    Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fake)),
  )
}
