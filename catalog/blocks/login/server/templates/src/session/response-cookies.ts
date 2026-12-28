import { ResponseCookies } from "@repo/modules/response-cookies"
import { Effect, Ref } from "effect"
import { Cookies, HttpRouter, HttpServerResponse } from "effect/http"

export const ResponseCookiesLayer = HttpRouter.middleware<{ provides: ResponseCookies }>()((httpEffect) =>
  Effect.gen(function* () {
    const collected = yield* Ref.make(Cookies.empty)

    const responseCookies = ResponseCookies.of({
      set: (cookies) => Ref.update(collected, Cookies.merge(cookies)),
    })

    const response = yield* httpEffect.pipe(Effect.provideService(ResponseCookies, responseCookies))
    const cookies = yield* Ref.get(collected)

    return response.pipe(HttpServerResponse.mergeCookies(cookies))
  }),
).layer
