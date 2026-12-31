import { EmailAddress } from "@repo/auth-kit/login"
import * as OAuthLogin from "@repo/auth-kit/oauth-login"
import { Api } from "@repo/contract/api"
import { LoginCode } from "@repo/contract/email-login"
import { LoginService } from "@repo/contract/login-service"
import { TwoFactorRequiredHttpError } from "@repo/contract/two-factor-login"
import { TwoFactorCode } from "@repo/domain/two-factor"
import { Array, Layer, Option, Schema, String } from "effect"
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { ApiClient, ApiClientLayer } from "../api-client.ts"
import { Button, buttonVariants } from "../components/ui/button.ts"
import { Field, FieldError, FieldLabel, FieldPrimitive, FieldSeparator } from "../components/ui/field.ts"
import { Input } from "../components/ui/input.ts"
import { getErrorMessage } from "../error-message.ts"
import { cn } from "../lib/utils.ts"
import { OAuthLogo } from "./oauth-logo.ts"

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

const Step = Schema.Literals(["Email", "Code", "TwoFactorCode"])

const LoginFormModel = Schema.Struct({
  step: Step,
  email: Schema.String,
  code: Schema.String,
  error: Schema.String,
})

const LoginFormMessage = UiSchema.TaggedEnum({
  UpdatedEmail: { email: Schema.String },
  SubmittedEmail: {},
  SucceededStartLogin: {},
  FailedStartLogin: { reason: Schema.String },
  UpdatedCode: { code: Schema.String },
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
          : LoginFormMessage.FailedConfirmLogin({ reason: getErrorMessage(error) }),
    }),
  )

const confirmTwoFactor = (code: TwoFactorCode) =>
  ConfirmTwoFactor.make({ payload: { code } }).pipe(
    Command.match({
      onSuccess: () => LoginFormMessage.SucceededConfirmLogin(),
      onFailure: (error) => LoginFormMessage.FailedConfirmLogin({ reason: getErrorMessage(error) }),
    }),
  )

export const cleanCode = (text: string) => String.toUpperCase(String.replace(/[\s-]/g, "")(text))

const oauthLogins = OAuthLogin.fromFlow(LoginService)

const EmailInput = Html.ref("EmailInput", "input")

const CodeInput = Html.ref("CodeInput", "input")

/** Each step replaces the form, and the focus would be lost with it. */
const focus = (input: typeof EmailInput) => HtmlCommand.focus(input, () => Component.noop)

export const LoginFormNoDeps = Html.component({
  name: "LoginForm",
  props: Schema.Struct({
    email: Schema.optionalKey(Schema.String),
    code: Schema.optionalKey(Schema.String),
    firstStep: Schema.optionalKey(Step),
  }),
  model: LoginFormModel,
  message: LoginFormMessage,
  events: LoginFormEvents,
}).make({
  init: ($) => {
    const { email = "", code = "", firstStep = "Email" } = $.props
    const model = { step: firstStep, email, code: "", error: "" }

    return Option.match(Schema.decodeOption(LoginCode)(code), {
      onNone: () => $.set(model),
      onSome: (linked) => $.set({ ...model, step: "Code", code }).run(confirmLogin(linked)),
    })
  },
  update: {
    UpdatedEmail: ($, { email }) => $.evolve({ email }),
    SubmittedEmail: ($) =>
      Option.match(Schema.decodeOption(EmailAddress)($.model.email), {
        onNone: () =>
          $.evolve({
            error: "This email address is not complete. Please enter one such as ada@example.com.",
          }),
        onSome: (email) =>
          $.evolve({ error: "" }).run(
            StartLogin.make({ payload: { email } }).pipe(
              Command.match({
                onSuccess: () => LoginFormMessage.SucceededStartLogin(),
                onFailure: (error) => LoginFormMessage.FailedStartLogin({ reason: getErrorMessage(error) }),
              }),
            ),
          ),
      }),
    SucceededStartLogin: ($) => $.evolve({ step: "Code", code: "" }).run(focus(CodeInput)).viewTransition(),
    FailedStartLogin: ($, { reason }) => $.evolve({ error: reason }),
    UpdatedCode: ($, { code }) => $.evolve({ code: cleanCode(code) }),
    SubmittedCode: ($) =>
      Option.match(Schema.decodeOption(LoginCode)($.model.code), {
        onNone: () =>
          $.evolve({ error: "This code is not complete. Please enter the 8 digits from the email." }),
        onSome: (code) => $.evolve({ error: "" }).run(confirmLogin(code)),
      }),
    SubmittedTwoFactorCode: ($) =>
      Option.match(Schema.decodeOption(TwoFactorCode)($.model.code), {
        onNone: () =>
          $.evolve({
            error:
              "This code is not complete. Please enter the 6 digits from your authenticator app, or a recovery code.",
          }),
        onSome: (code) => $.evolve({ error: "" }).run(confirmTwoFactor(code)),
      }),
    SucceededConfirmLogin: ($) => $.emit(LoginFormEvents.LoggedIn()),
    RequiredTwoFactorCode: ($) =>
      $.evolve({ step: "TwoFactorCode", code: "", error: "" }).run(focus(CodeInput)).viewTransition(),
    FailedConfirmLogin: ($, { reason }) => $.evolve({ error: reason }),
    ClickedNewCode: ($) => $.evolve({ step: "Email", error: "" }).run(focus(EmailInput)).viewTransition(),
  },
  view: (h, { step, email, code, error }) => {
    const running = h.isRunning(StartLogin) || h.isRunning(ConfirmLogin) || h.isRunning(ConfirmTwoFactor)

    if (step === "Email") {
      const offersOAuth = h.props.email === undefined && Array.isReadonlyArrayNonEmpty(oauthLogins)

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
          offersOAuth && FieldSeparator(h, { content: "or", class: "in-[dialog]:[&>span]:bg-popover" }),
          // In a tab of its own: this one keeps the page, and goes on when the other tab has logged in.
          offersOAuth &&
            Array.map(oauthLogins, ({ slug, title }) =>
              h.a
                .key(slug)
                .class(cn(buttonVariants({ variant: "outline" })))
                .attrs({ href: `/login/${slug}`, target: "_blank" })
                .children(OAuthLogo(h, slug), `Continue with ${title}`),
            ),
        )
    }

    return h.form
      .key(step)
      .class("flex flex-col gap-4")
      .style({ viewTransitionName: "login-step" })
      .on(
        "submit",
        step === "Code" ? LoginFormMessage.SubmittedCode() : LoginFormMessage.SubmittedTwoFactorCode(),
      )
      .children(
        FieldPrimitive(h, {
          props: { invalid: error !== "" },
          view: (field) =>
            Field(h, { field }).children(
              FieldLabel(h, { field }).children(
                step === "Code"
                  ? "Code from the email"
                  : "Code from your authenticator app, or a recovery code",
              ),
              Input(h, {
                element: field.control(h.input),
                class: step === "Code" ? "text-center font-mono tracking-[0.5em]" : "",
                props: { value: code },
                onUpdate: ({ value }) => LoginFormMessage.UpdatedCode({ code: value }),
              })
                .ref(CodeInput)
                .attr("autocomplete", "one-time-code")
                .attr("inputmode", step === "Code" ? "numeric" : undefined)
                .attr("placeholder", step === "Code" ? "00000000" : undefined),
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
  Component.provide(
    Layer.mergeAll(StartLogin.layer, ConfirmLogin.layer, ConfirmTwoFactor.layer).pipe(
      Layer.provide(ApiClientLayer),
    ),
  ),
)
