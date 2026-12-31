import { EmailAddress } from "@repo/auth-kit/login"
import { Api } from "@repo/contract/api"
import { LoginCode } from "@repo/contract/email-login"
import { TwoFactorRequiredHttpError } from "@repo/contract/two-factor-login"
import { TwoFactorCode } from "@repo/domain/two-factor"
import { Effect, Layer, Option, Schema, String } from "effect"
import { Command, Component, Head, Router, UiHttpApi, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { ApiClient, ApiClientLayer } from "../api-client.ts"
import { Button } from "../components/ui/button.ts"
import { Field, FieldError, FieldLabel, FieldPrimitive } from "../components/ui/field.ts"
import { Input } from "../components/ui/input.ts"
import { getErrorMessage } from "../error-message.ts"
import { AppRoute } from "../routes.ts"

class StartLogin extends UiHttpApi.CommandService<StartLogin>()("login/StartLogin", {
  api: Api,
  client: ApiClient,
  group: "Login.Email",
  endpoint: "start",
}) {}

class ConfirmLogin extends UiHttpApi.CommandService<ConfirmLogin>()("login/ConfirmLogin", {
  api: Api,
  client: ApiClient,
  group: "Login.Email",
  endpoint: "confirm",
}) {}

class ConfirmTwoFactor extends UiHttpApi.CommandService<ConfirmTwoFactor>()("login/ConfirmTwoFactor", {
  api: Api,
  client: ApiClient,
  group: "Login.TwoFactor",
  endpoint: "confirm",
}) {}

const LoginPageProps = AppRoute.cases.Login.fields.search

/** Anyone can write a link to `/login`: printing the parsed route always gives a page of this app, never another site. */
const getPageAfterLogin = ({ redirectTo }: typeof LoginPageProps.Type) =>
  Option.fromUndefinedOr(redirectTo).pipe(
    Option.flatMap(AppRoute.parse),
    Option.match({ onNone: () => "/", onSome: AppRoute.print }),
  )

/** A full page load, so that nothing an earlier person saw is left in memory. */
class RestartApp extends Command.Service<RestartApp>()("login/RestartApp", { args: {} }) {}

const RestartAppLayer = RestartApp.toLayer(
  Effect.map(Router.Router, (router) => () => {
    const { route, url } = router.location()

    return router.load(AppRoute.guards.Login(route) ? getPageAfterLogin(route.search) : url)
  }),
)

const LoginStep = Schema.Literals(["Email", "Code", "TwoFactorCode"])

const LoginPageMessage = UiSchema.TaggedEnum({
  UpdatedText: { text: Schema.String },
  SubmittedForm: {},
  ChangedStep: { step: LoginStep },
  FailedCommand: { reason: Schema.String },
  SucceededLogin: {},
})

const isTwoFactorRequired = Schema.is(TwoFactorRequiredHttpError)

const onFailure = (error: { readonly message: string }) =>
  isTwoFactorRequired(error)
    ? LoginPageMessage.ChangedStep({ step: "TwoFactorCode" })
    : LoginPageMessage.FailedCommand({ reason: getErrorMessage(error) })

export const cleanCode = (text: string) => String.toUpperCase(String.replace(/[\s-]/g, "")(text))

type LoginCommand = Command.Issued<
  typeof LoginPageMessage.Type,
  StartLogin | ConfirmLogin | ConfirmTwoFactor,
  void,
  "Effect"
>

const steps = {
  Email: {
    label: "Email",
    button: "Email me a code",
    attributes: { type: "email", autocomplete: "email", placeholder: "you@example.com" },
    incomplete: "This email address is not complete. Please enter one such as ada@example.com.",
    submit: (text: string, { redirectTo }: typeof LoginPageProps.Type): Option.Option<LoginCommand> =>
      Option.map(Schema.decodeOption(EmailAddress)(text), (email) =>
        StartLogin.make({ payload: { email, redirectTo } }).pipe(
          Command.match({ onSuccess: () => LoginPageMessage.ChangedStep({ step: "Code" }), onFailure }),
        ),
      ),
  },
  Code: {
    label: "Code from the email",
    button: "Log in",
    attributes: { autocomplete: "one-time-code", inputmode: "numeric", placeholder: "00000000" },
    incomplete: "This code is not complete. Please enter the 8 digits from the email.",
    submit: (text: string): Option.Option<LoginCommand> =>
      Option.map(Schema.decodeOption(LoginCode)(cleanCode(text)), (code) =>
        ConfirmLogin.make({ payload: { code } }).pipe(
          Command.match({ onSuccess: () => LoginPageMessage.SucceededLogin(), onFailure }),
        ),
      ),
  },
  TwoFactorCode: {
    label: "Code from your authenticator app, or a recovery code",
    button: "Log in",
    attributes: { autocomplete: "one-time-code" },
    incomplete:
      "This code is not complete. Please enter the 6 digits from your authenticator app, or a recovery code.",
    submit: (text: string): Option.Option<LoginCommand> =>
      Option.map(Schema.decodeOption(TwoFactorCode)(cleanCode(text)), (code) =>
        ConfirmTwoFactor.make({ payload: { code } }).pipe(
          Command.match({ onSuccess: () => LoginPageMessage.SucceededLogin(), onFailure }),
        ),
      ),
  },
}

const TextInput = Html.ref("TextInput", "input")

export const LoginPage = Html.component({
  name: "LoginPage",
  props: LoginPageProps,
  model: Schema.Struct({ step: LoginStep, text: Schema.String, error: Schema.String }),
  message: LoginPageMessage,
})
  .make({
    init: ($) => {
      const { code = "" } = $.props

      return Option.match(steps.Code.submit(code), {
        onNone: () => $.set({ step: "Email", text: "", error: "" }),
        onSome: (confirmLogin) => $.set({ step: "Code", text: code, error: "" }).run(confirmLogin),
      })
    },
    update: {
      UpdatedText: ($, { text }) => $.evolve({ text }),
      SubmittedForm: ($) => {
        const { incomplete, submit } = steps[$.model.step]

        return Option.match(submit($.model.text, $.props), {
          onNone: () => $.evolve({ error: incomplete }),
          onSome: (command) => $.evolve({ error: "" }).run(command),
        })
      },
      // Each step replaces the form, and the focus would be lost with it.
      ChangedStep: ($, { step }) =>
        $.set({ step, text: "", error: "" })
          .run(HtmlCommand.focus(TextInput, () => Component.noop))
          .viewTransition(),
      FailedCommand: ($, { reason }) => $.evolve({ error: reason }),
      SucceededLogin: ($) => $.run(RestartApp.make({}).pipe(Command.asNoop)),
    },
    head: () => [Head.title("Log in")],
    view: (h, { step, text, error }) => {
      const { label, button, attributes } = steps[step]
      const { code } = h.props
      const running = h.isRunning(StartLogin) || h.isRunning(ConfirmLogin) || h.isRunning(ConfirmTwoFactor)

      return h.section.class("mx-auto flex max-w-sm flex-col gap-6").children(
        h.header
          .class("flex flex-col gap-1")
          .children(
            h.h1("Log in"),
            h.p
              .class("text-muted-foreground")
              .children("Please log in to continue. We'll email you a code, so there is no password."),
          ),
        h.form
          .key(step)
          .class("flex flex-col gap-4")
          .style({ viewTransitionName: "login-step" })
          .on("submit", LoginPageMessage.SubmittedForm())
          .children(
            FieldPrimitive(h, {
              props: { invalid: error !== "" },
              view: (field) =>
                Field(h, { field }).children(
                  FieldLabel(h, { field }).children(label),
                  Input(h, {
                    element: field.control(h.input),
                    props: { value: text },
                    onUpdate: ({ value }) => LoginPageMessage.UpdatedText({ text: value }),
                  })
                    .ref(TextInput)
                    .attrs(attributes),
                  FieldError(h, { field })?.children(error),
                ),
            }),
            Button(h, { props: { type: "submit", disabled: running } })
              .attr("aria-busy", running ? "true" : undefined)
              .children(button),
            step !== "Email" &&
              Button(h, {
                variant: "ghost",
                onPress: LoginPageMessage.ChangedStep({ step: "Email" }),
              }).children("Send a new code"),
          ),
        code !== undefined &&
          h.p
            .class("text-muted-foreground")
            .children(`Did you ask for the code in another browser? Enter ${code} there.`),
      )
    },
  })
  .pipe(
    Component.provide(
      Layer.mergeAll(StartLogin.layer, ConfirmLogin.layer, ConfirmTwoFactor.layer, RestartAppLayer).pipe(
        Layer.provide(ApiClientLayer),
      ),
    ),
  )
