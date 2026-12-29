import { Api } from "@repo/contract/api"
import { TwoFactorCodeRequiredHttpError } from "@repo/contract/two-factor-http-errors"
import { EmailAddress } from "@repo/domain/email-address"
import { LoginCode } from "@repo/domain/login-attempt"
import { TwoFactorCode } from "@repo/domain/two-factor"
import { Layer, Option, Schema, String } from "effect"
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { ApiClient, ApiClientLayer } from "../api-client.ts"
import { Button } from "../components/ui/button.ts"
import { Field, FieldError, FieldLabel, FieldPrimitive } from "../components/ui/field.ts"
import { Input } from "../components/ui/input.ts"

export class StartLogin extends UiHttpApi.CommandService<StartLogin>()("login/StartLogin", {
  api: Api,
  client: ApiClient,
  group: "login",
  endpoint: "startLogin",
}) {}

export class ConfirmLogin extends UiHttpApi.CommandService<ConfirmLogin>()("login/ConfirmLogin", {
  api: Api,
  client: ApiClient,
  group: "login",
  endpoint: "confirmLogin",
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
  SucceededConfirmLogin: {},
  RequiredTwoFactorCode: {},
  FailedConfirmLogin: { reason: Schema.String },
  ClickedNewCode: {},
})

export const LoginFormEvents = UiSchema.TaggedEnum({ LoggedIn: {} })

const isTwoFactorCodeRequired = Schema.is(TwoFactorCodeRequiredHttpError)

const confirmLogin = (code: LoginCode, twoFactorCode: Option.Option<TwoFactorCode>) =>
  ConfirmLogin.make({
    payload: Option.match(twoFactorCode, {
      onNone: () => ({ code }),
      onSome: (given) => ({ code, twoFactorCode: given }),
    }),
  }).pipe(
    Command.match({
      onSuccess: () => LoginFormMessage.SucceededConfirmLogin(),
      onFailure: (error) =>
        isTwoFactorCodeRequired(error)
          ? LoginFormMessage.RequiredTwoFactorCode()
          : LoginFormMessage.FailedConfirmLogin({ reason: error.message }),
    }),
  )

/** Codes are often pasted with spaces, or in the case the person wrote them down in. */
const cleanCode = (text: string) => String.toUpperCase(String.replace(/[\s-]/g, "")(text))

const EmailInput = Html.ref("EmailInput", "input")

const CodeInput = Html.ref("CodeInput", "input")

/** Each step replaces the form, and the focus would be lost with it. */
const focus = (input: typeof EmailInput) => HtmlCommand.focus(input, () => Component.noop)

/** Email, then the code sent there, then, for who turned it on, a second code. */
export const LoginFormNoDeps = Html.component({
  name: "LoginForm",
  props: Schema.Struct({
    /** The one address to confirm, instead of asking for any. */
    email: Schema.optionalKey(Schema.String),
    /** From the link in the email. */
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
      onSome: (linked) => $.set({ ...model, step: "Code", code }).run(confirmLogin(linked, Option.none())),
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
    SucceededStartLogin: ($) => $.evolve({ step: "Code", code: "" }).run(focus(CodeInput)).viewTransition(),
    FailedStartLogin: ($, { reason }) => $.evolve({ error: reason }),
    UpdatedCode: ($, { code }) => $.evolve({ code: cleanCode(code) }),
    UpdatedTwoFactorCode: ($, { twoFactorCode }) => $.evolve({ twoFactorCode: cleanCode(twoFactorCode) }),
    SubmittedCode: ($) => {
      const code = Schema.decodeOption(LoginCode)($.model.code)
      const twoFactorCode = Schema.decodeOption(TwoFactorCode)($.model.twoFactorCode)

      if (Option.isNone(code)) {
        return $.evolve({ error: "Enter the 8 digits from the email." })
      }

      if ($.model.step === "TwoFactorCode" && Option.isNone(twoFactorCode)) {
        return $.evolve({ error: "Enter the 6 digits from your authenticator app, or a recovery code." })
      }

      return $.evolve({ error: "" }).run(confirmLogin(code.value, twoFactorCode))
    },
    SucceededConfirmLogin: ($) => $.emit(LoginFormEvents.LoggedIn()),
    RequiredTwoFactorCode: ($) =>
      $.evolve({ step: "TwoFactorCode", error: "" }).run(focus(CodeInput)).viewTransition(),
    FailedConfirmLogin: ($, { reason }) => $.evolve({ error: reason }),
    ClickedNewCode: ($) =>
      $.evolve({ step: "Email", twoFactorCode: "", error: "" }).run(focus(EmailInput)).viewTransition(),
  },
  view: (h, { step, email, code, twoFactorCode, error }) => {
    const running = h.isRunning(StartLogin) || h.isRunning(ConfirmLogin)

    if (step === "Email") {
      return h.form
        .key(step)
        .class("flex flex-col gap-4")
        .style({ viewTransitionName: "login-step" })
        .on("submit", LoginFormMessage.SubmittedEmail())
        .children(
          h.props.email === undefined
            ? FieldPrimitive(h, {
                props: { invalid: error !== "" },
                view: (field) =>
                  Field(h, { field }).children(
                    FieldLabel(h, { field }).children("Email"),
                    Input(h, {
                      element: field.control(h.input),
                      props: { value: email },
                      onUpdate: ({ value }) => LoginFormMessage.UpdatedEmail({ email: value }),
                    })
                      .ref(EmailInput)
                      .attrs({ type: "email", autocomplete: "email", placeholder: "you@example.com" }),
                    FieldError(h, { field })?.children(error),
                  ),
              })
            : h.p.class("text-sm").children(`We'll send a code to ${email}.`),
          h.props.email !== undefined && error !== "" && FieldError(h).children(error),
          Button(h, { props: { type: "submit", disabled: running } })
            .attr("aria-busy", running ? "true" : undefined)
            .children("Email me a code"),
        )
    }

    return h.form
      .key(step)
      .class("flex flex-col gap-4")
      .style({ viewTransitionName: "login-step" })
      .on("submit", LoginFormMessage.SubmittedCode())
      .children(
        step === "Code"
          ? FieldPrimitive(h, {
              props: { invalid: error !== "" },
              view: (field) =>
                Field(h, { field }).children(
                  FieldLabel(h, { field }).children("Code from the email"),
                  Input(h, {
                    element: field.control(h.input),
                    class: "text-center font-mono tracking-[0.5em]",
                    props: { value: code },
                    onUpdate: ({ value }) => LoginFormMessage.UpdatedCode({ code: value }),
                  })
                    .ref(CodeInput)
                    .attrs({ autocomplete: "one-time-code", inputmode: "numeric", placeholder: "00000000" }),
                  FieldError(h, { field })?.children(error),
                ),
            })
          : FieldPrimitive(h, {
              props: { invalid: error !== "" },
              view: (field) =>
                Field(h, { field }).children(
                  FieldLabel(h, { field }).children("Code from your authenticator app, or a recovery code"),
                  Input(h, {
                    element: field.control(h.input),
                    props: { value: twoFactorCode },
                    onUpdate: ({ value }) => LoginFormMessage.UpdatedTwoFactorCode({ twoFactorCode: value }),
                  })
                    .ref(CodeInput)
                    .attrs({ autocomplete: "one-time-code" }),
                  FieldError(h, { field })?.children(error),
                ),
            }),
        h.div.class("flex flex-col gap-2").children(
          Button(h, { props: { type: "submit", disabled: running } })
            .attr("aria-busy", running ? "true" : undefined)
            .children("Log in"),
          Button(h, { variant: "ghost", onPress: LoginFormMessage.ClickedNewCode() }).children(
            "Send a new code",
          ),
        ),
      )
  },
})

export const LoginForm = LoginFormNoDeps.pipe(
  Component.provide(Layer.mergeAll(StartLogin.layer, ConfirmLogin.layer).pipe(Layer.provide(ApiClientLayer))),
)
