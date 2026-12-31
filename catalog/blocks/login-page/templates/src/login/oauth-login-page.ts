import * as OAuthLogin from "@repo/auth-kit/oauth-login"
import { LoginService } from "@repo/contract/login-service"
import { TwoFactorRequiredHttpError } from "@repo/contract/two-factor-login"
import { Array, Effect, Layer, Option, Schema } from "effect"
import { HttpApiClient } from "effect/http-api"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Alert, AlertDescription } from "../components/ui/alert.ts"
import { buttonVariants } from "../components/ui/button.ts"
import { getErrorMessage } from "../error-message.ts"
import { cn } from "../lib/utils.ts"
import { AppRoute } from "../routes.ts"
import { CloseLoginPrompt, CloseLoginPromptLayer } from "./login-dialog.ts"
import { LoginForm } from "./login-form.ts"

const AppNavigation = Router.navigable(AppRoute)

const oauthLogins = OAuthLogin.fromFlow(LoginService)

const findLogin = (slug: string) => Array.findFirst(oauthLogins, (login) => login.slug === slug)

const Refusal = Schema.Struct({ reason: Schema.String, isTwoFactorRequired: Schema.Boolean })

const isTwoFactorRequired = Schema.is(TwoFactorRequiredHttpError)

const toRefusal = (error: { readonly message: string }) =>
  Refusal.make({ reason: getErrorMessage(error), isTwoFactorRequired: isTwoFactorRequired(error) })

class LoginUnknownError extends Schema.TaggedError<LoginUnknownError>()("LoginUnknownError", {
  message: Schema.tag("There is no such login, and nobody was logged in."),
}) {}

const makeClients = Effect.gen(function* () {
  const clients = yield* Effect.forEach(
    oauthLogins,
    ({ slug, group }) =>
      HttpApiClient.fromGroup(group, { baseUrl: "/api" }).pipe(Effect.map((client) => ({ slug, client }))),
    { concurrency: 1 },
  )

  return (wanted: string) =>
    Array.findFirst(clients, ({ slug }) => slug === wanted).pipe(
      Option.map(({ client }) => client),
      Effect.fromOption,
      Effect.catchTag("NoSuchElementError", () => LoginUnknownError.make({})),
    )
})

export class StartOAuthLogin extends Command.Service<StartOAuthLogin>()("login/StartOAuthLogin", {
  args: { slug: Schema.String },
  error: Refusal,
}) {}

const StartOAuthLoginLayer = StartOAuthLogin.toLayer(
  Effect.gen(function* () {
    const findClient = yield* makeClients
    const router = yield* Router.Router

    return ({ slug }) =>
      findClient(slug).pipe(
        Effect.flatMap((client) => client.start({ payload: {} })),
        Effect.flatMap(({ url }) => router.load(url)),
        Effect.mapError(toRefusal),
      )
  }),
)

export class ConfirmOAuthLogin extends Command.Service<ConfirmOAuthLogin>()("login/ConfirmOAuthLogin", {
  args: { slug: Schema.String, code: Schema.String, state: Schema.String },
  error: Refusal,
}) {}

const ConfirmOAuthLoginLayer = ConfirmOAuthLogin.toLayer(
  Effect.map(
    makeClients,
    (findClient) =>
      ({ slug, ...payload }) =>
        findClient(slug).pipe(
          Effect.flatMap((client) => client.confirm({ payload })),
          Effect.mapError(toRefusal),
        ),
  ),
)

const OAuthLoginState = UiSchema.TaggedEnum({
  Waiting: {},
  EnteringTwoFactorCode: {},
  Refused: { reason: Schema.String },
})

const OAuthLoginMessage = UiSchema.TaggedEnum({
  LeftForProvider: {},
  LoggedIn: {},
  CompletedCloseLoginPrompt: {},
  Refused: { refusal: Refusal },
})

const onFailure = (refusal: typeof Refusal.Type) => OAuthLoginMessage.Refused({ refusal })

/** `/login/github` starts the login, and GitHub sends the browser back to it with a `code`. */
export const OAuthLoginPageNoDeps = Html.component({
  name: "OAuthLoginPage",
  props: Schema.Struct({
    slug: Schema.String,
    code: Schema.optionalKey(Schema.String),
    state: Schema.optionalKey(Schema.String),
    error: Schema.optionalKey(Schema.String),
  }),
  model: OAuthLoginState,
  message: OAuthLoginMessage,
}).make({
  init: ($) => {
    const { slug, code, state, error } = $.props

    if (error !== undefined) {
      return OAuthLoginState.Refused({ reason: "The login was cancelled, and nobody was logged in." })
    }

    return $.set(OAuthLoginState.Waiting()).run(
      code === undefined || state === undefined
        ? StartOAuthLogin.make({ slug }).pipe(
            Command.match({ onSuccess: () => OAuthLoginMessage.LeftForProvider(), onFailure }),
          )
        : ConfirmOAuthLogin.make({ slug, code, state }).pipe(
            Command.match({ onSuccess: () => OAuthLoginMessage.LoggedIn(), onFailure }),
          ),
    )
  },
  update: {
    LeftForProvider: ($) => $.model,
    LoggedIn: ($) =>
      $.run(
        CloseLoginPrompt.make({ loggedIn: true }).pipe(
          Command.map(() => OAuthLoginMessage.CompletedCloseLoginPrompt()),
        ),
      ),
    CompletedCloseLoginPrompt: ($) => $.run(AppNavigation.Index.replace().pipe(Command.asNoop)),
    Refused: (_, { refusal }) =>
      refusal.isTwoFactorRequired
        ? OAuthLoginState.EnteringTwoFactorCode()
        : OAuthLoginState.Refused({ reason: refusal.reason }),
  },
  head: () => [Head.title("Log in")],
  view: (h, current) => {
    const { slug } = h.props
    const title = Option.match(findLogin(slug), { onNone: () => slug, onSome: (login) => login.title })

    return h.section.class("mx-auto flex max-w-sm flex-col gap-6").children(
      h.h1(`Log in with ${title}`),
      OAuthLoginState.match(current, {
        Waiting: () => h.p.attr("role", "status").class("text-muted-foreground").children("One moment…"),
        EnteringTwoFactorCode: () =>
          LoginForm(h, {
            props: { firstStep: "TwoFactorCode" },
            onEmit: { LoggedIn: () => OAuthLoginMessage.LoggedIn() },
          }),
        Refused: ({ reason }) =>
          h.div.class("flex flex-col gap-4").children(
            Alert(h, { variant: "destructive" }).children(AlertDescription(h).children(reason)),
            h.a
              .class(cn(buttonVariants({ variant: "outline" })))
              .attr("href", "/login")
              .children("Back to the login"),
          ),
      }),
    )
  },
})

export const OAuthLoginPage = OAuthLoginPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(StartOAuthLoginLayer, ConfirmOAuthLoginLayer, CloseLoginPromptLayer)),
)
