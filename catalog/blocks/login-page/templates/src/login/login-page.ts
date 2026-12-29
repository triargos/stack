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

    return h.section.class("mx-auto flex max-w-sm flex-col gap-6 px-4 py-12").children(
      h.h1.class("text-2xl font-semibold").children("Log in"),
      LoginForm(h, {
        props: code === undefined ? {} : { code },
        onEmit: { LoggedIn: () => LoginPageMessage.LoggedInLoginForm() },
      }),
      code !== undefined &&
        h.p
          .class("text-sm text-muted-foreground")
          .children(`Did you ask for the code in another browser? Enter ${code} there.`),
    )
  },
})

export const LoginPage = LoginPageNoDeps.pipe(Component.provide(CloseLoginPromptLayer))
