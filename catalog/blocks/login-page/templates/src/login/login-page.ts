import { Schema } from "effect"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppRoute } from "../routes.ts"
import { CloseLoginPrompt, CloseLoginPromptLayer } from "./login-dialog.ts"
import { LoginForm } from "./login-form.ts"

const AppNavigation = Router.navigable(AppRoute)

const LoginPageMessage = UiSchema.TaggedEnum({ LoggedInLoginForm: {}, CompletedCloseLoginPrompt: {} })

/** Where the link in the email leads. Pages need no link here: a request that wants a login asks for one. */
export const LoginPageNoDeps = Html.component({
  name: "LoginPage",
  props: Schema.Struct({ code: Schema.optionalKey(Schema.String) }),
  model: Schema.Null,
  message: LoginPageMessage,
}).make({
  init: () => null,
  update: {
    LoggedInLoginForm: ($) =>
      $.run(
        CloseLoginPrompt.make({ loggedIn: true }).pipe(
          Command.map(() => LoginPageMessage.CompletedCloseLoginPrompt()),
        ),
      ),
    CompletedCloseLoginPrompt: ($) => $.run(AppNavigation.Index.replace().pipe(Command.asNoop)),
  },
  head: () => [Head.title("Log in")],
  view: (h) => {
    const { code } = h.props

    return h.section.class("mx-auto flex max-w-sm flex-col gap-6").children(
      h.header
        .class("flex flex-col gap-1")
        .children(
          h.h1("Log in"),
          h.p.class("text-muted-foreground").children("We'll email you a code, so there is no password."),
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

export const LoginPage = LoginPageNoDeps.pipe(Component.provide(CloseLoginPromptLayer))
