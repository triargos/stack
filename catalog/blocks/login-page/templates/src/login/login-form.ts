import { EmailAddress } from "@repo/auth-kit/login"
import { Api } from "@repo/contract/api"
import { LoginCode } from "@repo/contract/email-login"
import { TwoFactorRequiredHttpError } from "@repo/contract/two-factor-login"
import { TwoFactorCode } from "@repo/domain/two-factor"
import { Layer, Option, Schema, String } from "effect"
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ApiClient, ApiClientLayer } from "../api-client.ts"

export class StartLogin extends UiHttpApi.CommandService<StartLogin>()("login/StartLogin", {
  api: Api,
  client: ApiClient,
  group: "Login.Email",
  endpoint: "start",
}) {}

export class ConfirmLogin extends UiHttpApi.CommandService<ConfirmLogin>()("login/ConfirmLogin", {
  api: Api,
  client: ApiClient,
  group: "Login.Email",
  endpoint: "confirm",
}) {}

export class ConfirmTwoFactor extends UiHttpApi.CommandService<ConfirmTwoFactor>()("login/ConfirmTwoFactor", {
  api: Api,
  client: ApiClient,
  group: "Login.TwoFactor",
  endpoint: "confirm",
}) {}

const LoginFormModel = Schema.Struct({
  step: Schema.Literals(["Email", "Code", "TwoFactorCode"]),
  email: Schema.String,
  code: Schema.String,
  twoFactorCode: Schema.String,
  error: Schema.String,
})

const LoginFormMessage = UiSchema.TaggedEnum({
  UpdatedEmail: { email: Schema.String },
  SubmittedEmail: {},
  SucceededStartLogin: {},
  FailedStartLogin: { reason: Schema.String },
  UpdatedCode: { code: Schema.String },
  UpdatedTwoFactorCode: { twoFactorCode: Schema.String },
  SubmittedCode: {},
  SubmittedTwoFactorCode: {},
  SucceededConfirmLogin: {},
  RequiredTwoFactorCode: {},
  FailedConfirmLogin: { reason: Schema.String },
  ClickedNewCode: {},
})

export const LoginFormEvents = UiSchema.TaggedEnum({ LoggedIn: {} })

const isTwoFactorRequired = Schema.is(TwoFactorRequiredHttpError)

const confirmLogin = (code: LoginCode) =>
  ConfirmLogin.make({ payload: { code } }).pipe(
    Command.match({
      onSuccess: () => LoginFormMessage.SucceededConfirmLogin(),
      onFailure: (error) =>
        isTwoFactorRequired(error)
          ? LoginFormMessage.RequiredTwoFactorCode()
          : LoginFormMessage.FailedConfirmLogin({ reason: error.message }),
    }),
  )

const confirmTwoFactor = (code: TwoFactorCode) =>
  ConfirmTwoFactor.make({ payload: { code } }).pipe(
    Command.match({
      onSuccess: () => LoginFormMessage.SucceededConfirmLogin(),
      onFailure: ({ message }) => LoginFormMessage.FailedConfirmLogin({ reason: message }),
    }),
  )

export const cleanCode = (text: string) => String.toUpperCase(String.replace(/[\s-]/g, "")(text))

export const LoginFormNoDeps = Html.component({
  name: "LoginForm",
  props: Schema.Struct({
    email: Schema.optionalKey(Schema.String),
    code: Schema.optionalKey(Schema.String),
  }),
  model: LoginFormModel,
  message: LoginFormMessage,
  events: LoginFormEvents,
}).make({
  init: ($) => {
    const { email = "", code = "" } = $.props
    const model = { step: "Email" as const, email, code: "", twoFactorCode: "", error: "" }

    return Option.match(Schema.decodeOption(LoginCode)(code), {
      onNone: () => $.set(model),
      onSome: (linked) => $.set({ ...model, step: "Code", code }).run(confirmLogin(linked)),
    })
  },
  update: {
    UpdatedEmail: ($, { email }) => $.evolve({ email }),
    SubmittedEmail: ($) =>
      Option.match(Schema.decodeOption(EmailAddress)($.model.email), {
        onNone: () => $.evolve({ error: "Enter your email address." }),
        onSome: (email) =>
          $.evolve({ error: "" }).run(
            StartLogin.make({ payload: { email } }).pipe(
              Command.match({
                onSuccess: () => LoginFormMessage.SucceededStartLogin(),
                onFailure: ({ message }) => LoginFormMessage.FailedStartLogin({ reason: message }),
              }),
            ),
          ),
      }),
    SucceededStartLogin: ($) => $.evolve({ step: "Code", code: "" }),
    FailedStartLogin: ($, { reason }) => $.evolve({ error: reason }),
    UpdatedCode: ($, { code }) => $.evolve({ code: cleanCode(code) }),
    UpdatedTwoFactorCode: ($, { twoFactorCode }) => $.evolve({ twoFactorCode: cleanCode(twoFactorCode) }),
    SubmittedCode: ($) =>
      Option.match(Schema.decodeOption(LoginCode)($.model.code), {
        onNone: () => $.evolve({ error: "Enter the 8 digits from the email." }),
        onSome: (code) => $.evolve({ error: "" }).run(confirmLogin(code)),
      }),
    SubmittedTwoFactorCode: ($) =>
      Option.match(Schema.decodeOption(TwoFactorCode)($.model.twoFactorCode), {
        onNone: () =>
          $.evolve({ error: "Enter the 6 digits from your authenticator app, or a recovery code." }),
        onSome: (code) => $.evolve({ error: "" }).run(confirmTwoFactor(code)),
      }),
    SucceededConfirmLogin: ($) => $.emit(LoginFormEvents.LoggedIn()),
    RequiredTwoFactorCode: ($) => $.evolve({ step: "TwoFactorCode", error: "" }),
    FailedConfirmLogin: ($, { reason }) => $.evolve({ error: reason }),
    ClickedNewCode: ($) => $.evolve({ step: "Email", twoFactorCode: "", error: "" }),
  },
  view: (h, { step, email, code, twoFactorCode, error }) => {
    const running = h.isRunning(StartLogin) || h.isRunning(ConfirmLogin) || h.isRunning(ConfirmTwoFactor)
    const alert = error !== "" && h.p.attr("role", "alert").children(error)

    if (step === "Email") {
      return h.form
        .key(step)
        .on("submit", LoginFormMessage.SubmittedEmail())
        .children(
          h.props.email === undefined
            ? h.label(
                "Email",
                h.input
                  .attrs({ type: "email", autocomplete: "email" })
                  .value(email)
                  .on("input", ({ value }) => LoginFormMessage.UpdatedEmail({ email: value })),
              )
            : h.p(`We'll send a code to ${email}.`),
          h.button.disabled(running).children("Email me a code"),
          alert,
        )
    }

    return h.form
      .key(step)
      .on(
        "submit",
        step === "Code" ? LoginFormMessage.SubmittedCode() : LoginFormMessage.SubmittedTwoFactorCode(),
      )
      .children(
        step === "Code"
          ? h.label(
              "Code from the email",
              h.input
                .attrs({ autocomplete: "one-time-code", inputmode: "numeric" })
                .value(code)
                .on("input", ({ value }) => LoginFormMessage.UpdatedCode({ code: value })),
            )
          : h.label(
              "Code from your authenticator app, or a recovery code",
              h.input
                .attrs({ autocomplete: "one-time-code" })
                .value(twoFactorCode)
                .on("input", ({ value }) => LoginFormMessage.UpdatedTwoFactorCode({ twoFactorCode: value })),
            ),
        h.button.disabled(running).children("Log in"),
        h.button
          .attr("type", "button")
          .on("click", LoginFormMessage.ClickedNewCode())
          .children("Send a new code"),
        alert,
      )
  },
})

export const LoginForm = LoginFormNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(StartLogin.layer, ConfirmLogin.layer, ConfirmTwoFactor.layer).pipe(
      Layer.provide(ApiClientLayer),
    ),
  ),
)
