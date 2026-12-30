import { Effect, Schema } from "effect"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppRoute } from "../routes.ts"
import { LoginForm } from "./login-form.ts"

/** A full page load, so that nothing an earlier person saw is left in memory. */
export class RestartApp extends Command.Service<RestartApp>()("login/RestartApp", { args: {} }) {}

export const RestartAppLayer = RestartApp.toLayer(
  Effect.map(Router.Router, (router) => () => {
    const { route, url } = router.location()

    return router.load(AppRoute.guards.Login(route) ? AppRoute.Index.href() : url)
  }),
)

const LoginPageMessage = UiSchema.TaggedEnum({ LoggedInLoginForm: {} })

export const LoginPageNoDeps = Html.component({
  name: "LoginPage",
  props: Schema.Struct({ code: Schema.optionalKey(Schema.String) }),
  model: Schema.Null,
  message: LoginPageMessage,
}).make({
  init: () => null,
  update: { LoggedInLoginForm: ($) => $.run(RestartApp.make({}).pipe(Command.asNoop)) },
  head: () => [Head.title("Log in")],
  view: (h) => {
    const { code } = h.props

    return h.section.class("mx-auto flex max-w-sm flex-col gap-6").children(
      h.header
        .class("flex flex-col gap-1")
        .children(
          h.h1("Log in"),
          h.p
            .class("text-muted-foreground")
            .children("Please log in to continue. We'll email you a code, so there is no password."),
        ),
      LoginForm(h, {
        props: code === undefined ? {} : { code },
        onEmit: { LoggedIn: () => LoginPageMessage.LoggedInLoginForm() },
      }),
      code !== undefined &&
        h.p
          .class("text-muted-foreground")
          .children(`Did you ask for the code in another browser? Enter ${code} there.`),
    )
  },
})

export const LoginPage = LoginPageNoDeps.pipe(Component.provide(RestartAppLayer))
