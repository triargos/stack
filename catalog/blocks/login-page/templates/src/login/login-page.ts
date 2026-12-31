import { EmailAddress } from "@repo/auth-kit/login"
import { Api } from "@repo/contract/api"
import { LoginCode } from "@repo/contract/email-login"
import { TwoFactorCode } from "@repo/domain/two-factor"
import { Array, Effect, Layer, Option, Schema, String } from "effect"
import { Command, Component, Head, Router, UiHttpApi, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { ApiClient, ApiClientLayer } from "../api-client.ts"
import { Alert, AlertDescription } from "../components/ui/alert.ts"
import { Button } from "../components/ui/button.ts"
import { Field, FieldError, FieldLabel, FieldPrimitive, FieldSeparator } from "../components/ui/field.ts"
import { Input } from "../components/ui/input.ts"
import {
  ConfirmOAuthLogin,
  LoginRefusal,
  OAuthLoginLayer,
  oauthLogins,
  StartOAuthLogin,
  toLoginRefusal,
} from "./oauth-login.ts"
import { AppRoute } from "../routes.ts"
import { OAuthLogo } from "./oauth-logo.ts"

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

class LogOut extends UiHttpApi.CommandService<LogOut>()("login/LogOutToLogin", {
  api: Api,
  client: ApiClient,
  group: "session",
  endpoint: "logOut",
}) {}

/** A full page load, so that nothing an earlier user saw is left in memory. */
class RestartApp extends Command.Service<RestartApp>()("login/RestartApp", {
  args: { redirectTo: Schema.optional(Schema.String) },
}) {}

/** Anyone can write a link to `/login`: printing the parsed route always gives a page of this app, never another site. */
const RestartAppLayer = RestartApp.toLayer(
  Effect.map(
    Router.Router,
    (router) =>
      ({ redirectTo }) =>
        Option.fromUndefinedOr(redirectTo).pipe(
          Option.flatMap(AppRoute.parse),
          Option.match({ onNone: () => "/", onSome: AppRoute.print }),
          router.load,
        ),
  ),
)

const OAuthCallback = Schema.Struct({
  slug: Schema.String,
  code: Schema.optionalKey(Schema.String),
  state: Schema.optionalKey(Schema.String),
  error: Schema.optionalKey(Schema.String),
})

const LoginPageProps = Schema.Struct({
  code: Schema.optional(Schema.String),
  /** The page to load after the login. */
  redirectTo: Schema.optional(Schema.String),
  /** Who is logged in, when they are asked to confirm that it is them. */
  email: Schema.optional(Schema.String),
  callback: Schema.optional(OAuthCallback),
})

const FormStep = Schema.Literals(["Email", "Code", "TwoFactorCode"])

const LoginPageMessage = UiSchema.TaggedEnum({
  UpdatedText: { text: Schema.String },
  SubmittedForm: {},
  ChangedStep: { step: FormStep },
  ChoseOAuthLogin: { slug: Schema.String },
  LeftForProvider: {},
  FailedCommand: { refusal: LoginRefusal },
  SucceededLogin: {},
  ClickedNotNow: {},
  ClickedOtherUser: {},
  LoggedOut: {},
})

const onRefusal = (refusal: typeof LoginRefusal.Type) => LoginPageMessage.FailedCommand({ refusal })

const onFailure = (error: { readonly message: string }) => onRefusal(toLoginRefusal(error))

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
    back: "",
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
    back: "Send a new code",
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
    back: "Start again",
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

const confirmOAuthLogin = ({ slug, code, state }: typeof OAuthCallback.Type) =>
  code === undefined || state === undefined
    ? Option.none()
    : Option.some(
        ConfirmOAuthLogin.make({ slug, code, state }).pipe(
          Command.match({ onSuccess: () => LoginPageMessage.SucceededLogin(), onFailure: onRefusal }),
        ),
      )

type LoginPageHtml = Html.H<typeof LoginPageMessage.Type>

const viewHeader = (h: LoginPageHtml, title: string, hint: string) =>
  h.header
    .class("flex flex-col gap-1")
    .children(h.h1(title), h.p.class("text-muted-foreground").children(hint))

const viewOAuthLogins = (h: LoginPageHtml, disabled: boolean) =>
  Array.isReadonlyArrayNonEmpty(oauthLogins) &&
  h.div.class("flex flex-col gap-4").children(
    FieldSeparator(h, { content: "or" }),
    Array.map(oauthLogins, ({ slug, title }) =>
      Button(h, {
        variant: "outline",
        props: { disabled },
        onPress: LoginPageMessage.ChoseOAuthLogin({ slug }),
      })
        .key(slug)
        .children(OAuthLogo(h, slug), `Continue with ${title}`),
    ),
  )

const viewWaysOut = (h: LoginPageHtml) =>
  h.div
    .class("flex flex-col")
    .children(
      Button(h, { variant: "ghost", onPress: LoginPageMessage.ClickedNotNow() }).children("Not now"),
      Button(h, { variant: "ghost", onPress: LoginPageMessage.ClickedOtherUser() }).children(
        "Log in as someone else",
      ),
    )

export const LoginPage = Html.component({
  name: "LoginPage",
  props: LoginPageProps,
  model: Schema.Struct({
    step: Schema.Union([FormStep, Schema.Literal("Callback")]),
    text: Schema.String,
    error: Schema.String,
  }),
  message: LoginPageMessage,
})
  .make({
    init: ($) => {
      const { code = "", email: text = "", callback } = $.props

      if (callback !== undefined) {
        return Option.match(confirmOAuthLogin(callback), {
          onNone: () =>
            $.set({ step: "Email", text, error: "The login was cancelled, and nobody was logged in." }),
          onSome: (confirmLogin) => $.set({ step: "Callback", text, error: "" }).run(confirmLogin),
        })
      }

      return Option.match(steps.Code.submit(code), {
        onNone: () => $.set({ step: "Email", text, error: "" }),
        onSome: (confirmLogin) => $.set({ step: "Code", text: code, error: "" }).run(confirmLogin),
      })
    },
    update: {
      UpdatedText: ($, { text }) => $.evolve({ text }),
      SubmittedForm: ($) => {
        const { step } = $.model

        if (step === "Callback") {
          return $.model
        }

        const { incomplete, submit } = steps[step]

        return Option.match(submit($.model.text, $.props), {
          onNone: () => $.evolve({ error: incomplete }),
          onSome: (command) => $.evolve({ error: "" }).run(command),
        })
      },
      // Each step replaces the form, and the focus would be lost with it.
      ChangedStep: ($, { step }) =>
        $.set({ step, text: step === "Email" ? ($.props.email ?? "") : "", error: "" })
          .run(HtmlCommand.focus(TextInput, () => Component.noop))
          .viewTransition(),
      ChoseOAuthLogin: ($, { slug }) =>
        $.evolve({ error: "" }).run(
          StartOAuthLogin.make({ slug, redirectTo: $.props.redirectTo }).pipe(
            Command.match({ onSuccess: () => LoginPageMessage.LeftForProvider(), onFailure: onRefusal }),
          ),
        ),
      LeftForProvider: ($) => $.model,
      FailedCommand: ($, { refusal }) =>
        refusal.isTwoFactorRequired
          ? $.set({ step: "TwoFactorCode", text: "", error: "" })
              .run(HtmlCommand.focus(TextInput, () => Component.noop))
              .viewTransition()
          : $.evolve({
              step: $.model.step === "Callback" ? "Email" : $.model.step,
              error: refusal.message,
            }),
      SucceededLogin: ($) => $.run(RestartApp.make({ redirectTo: $.props.redirectTo }).pipe(Command.asNoop)),
      ClickedNotNow: ($) => $.run(RestartApp.make({ redirectTo: $.props.redirectTo }).pipe(Command.asNoop)),
      // The session may be over already, and then the log-out is refused.
      ClickedOtherUser: ($) =>
        $.run(
          LogOut.make({}).pipe(
            Command.match({
              onSuccess: () => LoginPageMessage.LoggedOut(),
              onFailure: () => LoginPageMessage.LoggedOut(),
            }),
          ),
        ),
      LoggedOut: ($) => $.run(RestartApp.make({ redirectTo: $.props.redirectTo }).pipe(Command.asNoop)),
    },
    head: () => [Head.title("Log in")],
    view: (h, { step, text, error }) => {
      const { code, email, callback } = h.props
      const isConfirming = email !== undefined

      if (step === "Callback") {
        return h.section
          .class("mx-auto flex max-w-sm flex-col gap-6")
          .children(h.h1("Logging you in…").attr("role", "status"))
      }

      const { label, button, back, attributes } = steps[step]

      // What a provider refused has nothing to do with the email field.
      const isRefusedCallback = callback !== undefined && step === "Email" && error !== ""

      const running =
        h.isRunning(StartLogin) ||
        h.isRunning(ConfirmLogin) ||
        h.isRunning(ConfirmTwoFactor) ||
        h.isRunning(StartOAuthLogin)

      return h.section.class("mx-auto flex max-w-sm flex-col gap-6").children(
        isConfirming
          ? viewHeader(h, "Confirm that it's you", `Please log in again as ${email} to continue.`)
          : viewHeader(
              h,
              "Log in",
              "Please log in to continue. We'll email you a code, so there is no password.",
            ),
        isRefusedCallback &&
          Alert(h, { variant: "destructive" }).children(AlertDescription(h).children(error)),
        h.form
          .key(step)
          .class("flex flex-col gap-4")
          .style({ viewTransitionName: "login-step" })
          .on("submit", LoginPageMessage.SubmittedForm())
          .children(
            FieldPrimitive(h, {
              props: { invalid: error !== "" && !isRefusedCallback },
              view: (field) =>
                Field(h, { field }).children(
                  FieldLabel(h, { field }).children(label),
                  Input(h, {
                    element: field.control(h.input),
                    props: { value: text },
                    onUpdate: ({ value }) => LoginPageMessage.UpdatedText({ text: value }),
                  })
                    .ref(TextInput)
                    .attrs(attributes)
                    .attr("readonly", isConfirming && step === "Email" ? "" : undefined),
                  FieldError(h, { field })?.children(error),
                ),
            }),
            Button(h, { props: { type: "submit", disabled: running } })
              .attr("aria-busy", running ? "true" : undefined)
              .children(button),
            back !== "" &&
              Button(h, {
                variant: "ghost",
                onPress: LoginPageMessage.ChangedStep({ step: "Email" }),
              }).children(back),
          ),
        step === "Email" && viewOAuthLogins(h, running),
        isConfirming && viewWaysOut(h),
        code !== undefined &&
          h.p
            .class("text-muted-foreground")
            .children(`Did you ask for the code in another browser? Enter ${code} there.`),
      )
    },
  })
  .pipe(
    Component.provide(
      Layer.mergeAll(
        StartLogin.layer,
        ConfirmLogin.layer,
        ConfirmTwoFactor.layer,
        LogOut.layer,
        OAuthLoginLayer,
        RestartAppLayer,
      ).pipe(Layer.provide(ApiClientLayer)),
    ),
  )
