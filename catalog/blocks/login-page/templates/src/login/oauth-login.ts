import * as OAuthLogin from "@repo/auth-kit/oauth-login"
import { OAuthLoginFailedError } from "@repo/auth-kit/login-error"
import { LoginService } from "@repo/contract/login-service"
import { TwoFactorRequiredHttpError } from "@repo/contract/two-factor-login"
import { Array, Effect, Layer, Option, Schema } from "effect"
import { HttpApiClient } from "effect/http-api"
import { KeyValueStore } from "effect/persistence"
import { Command, Router } from "effect/ui"
import { getErrorMessage } from "../error-message.ts"
import { AppRoute } from "../routes.ts"
import { PAGE_BEFORE_LOGIN } from "./restart-app.ts"

export const oauthLogins = OAuthLogin.fromFlow(LoginService)

export const LoginRefusal = Schema.Struct({ message: Schema.String, isTwoFactorRequired: Schema.Boolean })

const isTwoFactorRequired = Schema.is(TwoFactorRequiredHttpError)

export const toLoginRefusal = (error: { readonly message: string }) =>
  LoginRefusal.make({ message: getErrorMessage(error), isTwoFactorRequired: isTwoFactorRequired(error) })

const makeClients = Effect.gen(function* () {
  const clients = yield* Effect.forEach(
    oauthLogins,
    ({ slug, group }) =>
      HttpApiClient.fromGroup(group.prefix("/api")).pipe(Effect.map((client) => ({ slug, client }))),
    { concurrency: 1 },
  )

  return (wanted: string) =>
    Array.findFirst(clients, ({ slug }) => slug === wanted).pipe(
      Option.map(({ client }) => client),
      Effect.fromOption,
      Effect.catchTag("NoSuchElementError", () => OAuthLoginFailedError.make({})),
    )
})

/** Leaves for the provider, which sends the browser back to `/login/:slug`. */
export class StartOAuthLogin extends Command.Service<StartOAuthLogin>()("login/StartOAuthLogin", {
  args: { slug: Schema.String },
  error: LoginRefusal,
}) {}

const StartOAuthLoginLayer = StartOAuthLogin.toLayer(
  Effect.gen(function* () {
    const findClient = yield* makeClients
    const router = yield* Router.Router
    const tabStorage = yield* KeyValueStore.KeyValueStore

    return Effect.fnUntraced(function* ({ slug }) {
      const client = yield* findClient(slug)
      const { url } = yield* client.start({ payload: {} })
      const page = router.location()

      // After a refused login this is the way back already.
      yield* AppRoute.guards.OAuthLogin(page.route)
        ? Effect.void
        : tabStorage.set(PAGE_BEFORE_LOGIN, page.url)

      yield* router.load(url)
    }, Effect.mapError(toLoginRefusal))
  }),
)

export class ConfirmOAuthLogin extends Command.Service<ConfirmOAuthLogin>()("login/ConfirmOAuthLogin", {
  args: { slug: Schema.String, code: Schema.String, state: Schema.String },
  error: LoginRefusal,
}) {}

const ConfirmOAuthLoginLayer = ConfirmOAuthLogin.toLayer(
  Effect.map(
    makeClients,
    (findClient) =>
      ({ slug, ...payload }) =>
        findClient(slug).pipe(
          Effect.flatMap((client) => client.confirm({ payload })),
          Effect.mapError(toLoginRefusal),
        ),
  ),
)

export const OAuthLoginLayer = Layer.mergeAll(StartOAuthLoginLayer, ConfirmOAuthLoginLayer)
