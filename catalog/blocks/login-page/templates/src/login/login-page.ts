import { Option, Schema } from "effect"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppRoute } from "../routes.ts"
import { LoginForm } from "./login-form.ts"

const LoginPageMessage = UiSchema.TaggedEnum({ LoggedInLoginForm: {} })

/** Anyone can write a link to the login page. A printed route is always a path of this app. */
export const getReturnPath = (returnTo: string) =>
  AppRoute.parse(returnTo).pipe(
    Option.map(AppRoute.print),
    Option.getOrElse(() => AppRoute.Index.href()),
  )

export const LoginPage = Html.component({
  name: "LoginPage",
  props: Schema.Struct({
    code: Schema.optionalKey(Schema.String),
    returnTo: Schema.optionalKey(Schema.String),
  }),
  model: Schema.Null,
  message: LoginPageMessage,
}).make({
  init: () => null,
  update: {
    LoggedInLoginForm: ($) => {
      const { returnTo = "/" } = $.props

      return $.run(Router.Load.make({ href: getReturnPath(returnTo) }).pipe(Command.asNoop))
    },
  },
  head: () => [Head.title("Log in")],
  view: (h) => {
    const { code, returnTo } = h.props

    return h.section.class("mx-auto flex max-w-sm flex-col gap-6").children(
      h.header
        .class("flex flex-col gap-1")
        .children(
          h.h1("Log in"),
          h.p
            .class("text-muted-foreground")
            .children(
              returnTo === undefined
                ? "We'll email you a code, so there is no password."
                : "Please log in to continue. We'll email you a code, so there is no password.",
            ),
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
