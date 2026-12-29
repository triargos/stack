import { Effect, Option, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { LoginForm } from "./login-form.ts"
import { LoginPrompt } from "./login-prompt.ts"

const LoginRequest = Schema.Struct({ email: Schema.Option(Schema.String) })

const LoginDialogMessage = UiSchema.TaggedEnum({
  ChangedLoginRequest: { request: Schema.Option(LoginRequest) },
  LoggedInLoginForm: {},
  CancelledDialog: {},
})

export class CloseLoginPrompt extends Command.Service<CloseLoginPrompt>()("login/CloseLoginPrompt", {
  args: { loggedIn: Schema.Boolean },
}) {}

export const CloseLoginPromptLayer = CloseLoginPrompt.toLayer(
  Effect.map(LoginPrompt, (loginPrompt) => loginPrompt.close),
)

const loginRequests = Subscription.make(
  "loginRequests",
  Stream.unwrap(LoginPrompt.useSync((prompt) => prompt.changes)).pipe(
    Stream.map((request) => LoginDialogMessage.ChangedLoginRequest({ request })),
  ),
)

/** What `LoginPrompt` asks, over whatever page is open: nothing typed there is lost. */
export const LoginDialogNoDeps = Html.component({
  name: "LoginDialog",
  model: Schema.Struct({ request: Schema.Option(LoginRequest) }),
  message: LoginDialogMessage,
}).make({
  init: () => ({ request: Option.none() }),
  update: {
    ChangedLoginRequest: (_, { request }) => ({ request }),
    LoggedInLoginForm: ($) => $.run(CloseLoginPrompt.make({ loggedIn: true })),
    CancelledDialog: ($) => $.run(CloseLoginPrompt.make({ loggedIn: false })),
  },
  subscriptions: () => [loginRequests],
  view: (h, { request }) =>
    h.dialog
      .attr("aria-labelledby", "login-dialog-title")
      .modal(Option.isSome(request))
      .on("cancel", LoginDialogMessage.CancelledDialog())
      .children(
        Option.isSome(request) && [
          h.h2
            .id("login-dialog-title")
            .children(Option.isSome(request.value.email) ? "Confirm that it's you" : "Log in to continue"),
          LoginForm(h, {
            props: Option.match(request.value.email, {
              onNone: () => ({}),
              onSome: (email) => ({ email }),
            }),
            onEmit: { LoggedIn: () => LoginDialogMessage.LoggedInLoginForm() },
          }),
          h.button
            .attr("type", "button")
            .on("click", LoginDialogMessage.CancelledDialog())
            .children("Cancel"),
        ],
      ),
})

export const LoginDialog = LoginDialogNoDeps.pipe(Component.provide(CloseLoginPromptLayer))
