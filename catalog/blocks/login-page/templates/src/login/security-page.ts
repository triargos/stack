import { Api } from "@repo/contract/api"
import { AuthenticatorCode } from "@repo/domain/two-factor"
import { Array, Effect, Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { renderSVG } from "uqr"
import { ApiClient, ApiClientLayer } from "../api-client.ts"
import { cleanCode } from "./login-form.ts"

export class GetCurrentUser extends UiHttpApi.QueryService<GetCurrentUser>()("login/GetCurrentUser", {
  api: Api,
  client: ApiClient,
  group: "session",
  endpoint: "getCurrentUser",
  staleTime: "1 minute",
}) {}

export class GetAuthenticator extends UiHttpApi.QueryService<GetAuthenticator>()("login/GetAuthenticator", {
  api: Api,
  client: ApiClient,
  group: "authenticator",
  endpoint: "getAuthenticator",
  staleTime: "1 minute",
}) {}

export class LogOut extends UiHttpApi.CommandService<LogOut>()("login/LogOut", {
  api: Api,
  client: ApiClient,
  group: "session",
  endpoint: "logOut",
}) {}

export class LogOutOtherBrowsers extends UiHttpApi.CommandService<LogOutOtherBrowsers>()(
  "login/LogOutOtherBrowsers",
  { api: Api, client: ApiClient, group: "session", endpoint: "logOutOtherBrowsers" },
) {}

export class SetUpAuthenticator extends UiHttpApi.CommandService<SetUpAuthenticator>()(
  "login/SetUpAuthenticator",
  { api: Api, client: ApiClient, group: "authenticator", endpoint: "setUpAuthenticator" },
) {}

export class EnableAuthenticator extends UiHttpApi.CommandService<EnableAuthenticator>()(
  "login/EnableAuthenticator",
  {
    api: Api,
    client: ApiClient,
    group: "authenticator",
    endpoint: "enableAuthenticator",
    invalidates: () => [GetAuthenticator],
  },
) {}

export class DisableAuthenticator extends UiHttpApi.CommandService<DisableAuthenticator>()(
  "login/DisableAuthenticator",
  {
    api: Api,
    client: ApiClient,
    group: "authenticator",
    endpoint: "disableAuthenticator",
    invalidates: () => [GetAuthenticator],
  },
) {}

/** Loads the app anew: nothing the person saw stays in the page for whoever logs in next. */
const RestartApp = Command.make("RestartApp", {}, () => Effect.sync(() => window.location.assign("/")))

const SecurityPageMessage = UiSchema.TaggedEnum({
  ClickedLogOut: {},
  SucceededLogOut: {},
  ClickedLogOutOtherBrowsers: {},
  SucceededLogOutOtherBrowsers: {},
  ClickedTurnOn: {},
  SucceededSetUpAuthenticator: { uri: Schema.String },
  UpdatedCode: { code: Schema.String },
  SubmittedCode: {},
  SucceededEnableAuthenticator: { recoveryCodes: Schema.Array(Schema.String) },
  ClickedTurnOff: {},
  SucceededDisableAuthenticator: {},
  FailedCommand: { reason: Schema.String },
})

const initial = { setupUri: "", code: "", recoveryCodes: Array.empty<string>(), notice: "", error: "" }

const onFailure = ({ message }: { readonly message: string }) =>
  SecurityPageMessage.FailedCommand({ reason: message })

export const SecurityPageNoDeps = Html.component({
  name: "SecurityPage",
  model: Schema.Struct({
    setupUri: Schema.String,
    code: Schema.String,
    recoveryCodes: Schema.Array(Schema.String),
    notice: Schema.String,
    error: Schema.String,
  }),
  message: SecurityPageMessage,
  queries: {
    user: { query: GetCurrentUser, args: () => ({}) },
    authenticator: { query: GetAuthenticator, args: () => ({}) },
  },
}).make({
  init: () => initial,
  update: {
    ClickedLogOut: ($) =>
      $.set(initial).run(
        LogOut.make({}).pipe(
          Command.match({ onSuccess: () => SecurityPageMessage.SucceededLogOut(), onFailure }),
        ),
      ),
    SucceededLogOut: ($) => $.run(RestartApp.make({}).pipe(Command.asNoop)),
    ClickedLogOutOtherBrowsers: ($) =>
      $.set(initial).run(
        LogOutOtherBrowsers.make({}).pipe(
          Command.match({ onSuccess: () => SecurityPageMessage.SucceededLogOutOtherBrowsers(), onFailure }),
        ),
      ),
    SucceededLogOutOtherBrowsers: ($) => $.evolve({ notice: "Your other browsers are logged out." }),
    ClickedTurnOn: ($) =>
      $.set(initial).run(
        SetUpAuthenticator.make({}).pipe(
          Command.match({
            onSuccess: ({ uri }) => SecurityPageMessage.SucceededSetUpAuthenticator({ uri }),
            onFailure,
          }),
        ),
      ),
    SucceededSetUpAuthenticator: ($, { uri }) => $.evolve({ setupUri: uri }),
    UpdatedCode: ($, { code }) => $.evolve({ code: cleanCode(code) }),
    SubmittedCode: ($) =>
      Option.match(Schema.decodeOption(AuthenticatorCode)($.model.code), {
        onNone: () => $.evolve({ error: "Enter the 6 digits from your authenticator app." }),
        onSome: (code) =>
          $.evolve({ error: "" }).run(
            EnableAuthenticator.make({ payload: { code } }).pipe(
              Command.match({
                onSuccess: ({ recoveryCodes }) =>
                  SecurityPageMessage.SucceededEnableAuthenticator({ recoveryCodes }),
                onFailure,
              }),
            ),
          ),
      }),
    SucceededEnableAuthenticator: ($, { recoveryCodes }) => $.set({ ...initial, recoveryCodes }),
    ClickedTurnOff: ($) =>
      $.set(initial).run(
        DisableAuthenticator.make({}).pipe(
          Command.match({ onSuccess: () => SecurityPageMessage.SucceededDisableAuthenticator(), onFailure }),
        ),
      ),
    SucceededDisableAuthenticator: ($) => $.evolve({ notice: "Two-factor authentication is off." }),
    FailedCommand: ($, { reason }) => $.evolve({ error: reason }),
  },
  head: () => [Head.title("Security")],
  view: (h, { setupUri, code, recoveryCodes, notice, error }) =>
    h.section(
      h.h1("Security"),
      AsyncResult.match(h.queries.user, {
        onInitial: () => null,
        onFailure: () => h.p.attr("role", "alert").children("Log in to see this page."),
        onSuccess: ({ value: user }) => h.p(`You are logged in as ${user.email}.`),
      }),
      h.button.on("click", SecurityPageMessage.ClickedLogOut()).children("Log out"),
      h.button
        .on("click", SecurityPageMessage.ClickedLogOutOtherBrowsers())
        .children("Log out other browsers"),
      h.h2("Two-factor authentication"),
      AsyncResult.match(h.queries.authenticator, {
        onInitial: () => null,
        onFailure: () => null,
        onSuccess: ({ value: { enabled } }) => {
          if (enabled) {
            return h.button.on("click", SecurityPageMessage.ClickedTurnOff()).children("Turn off")
          }

          return setupUri === ""
            ? h.button.on("click", SecurityPageMessage.ClickedTurnOn()).children("Turn on")
            : null
        },
      }),
      setupUri !== "" &&
        h.form.on("submit", SecurityPageMessage.SubmittedCode()).children(
          h.p("Scan this with your authenticator app, or enter its key by hand."),
          h.img.attrs({
            alt: "QR code for your authenticator app",
            width: "200",
            src: `data:image/svg+xml,${encodeURIComponent(renderSVG(setupUri))}`,
          }),
          h.code(new URL(setupUri).searchParams.get("secret") ?? ""),
          h.label(
            "Code from the app",
            h.input
              .attrs({ autocomplete: "one-time-code", inputmode: "numeric" })
              .value(code)
              .on("input", ({ value }) => SecurityPageMessage.UpdatedCode({ code: value })),
          ),
          h.button("Confirm"),
        ),
      recoveryCodes.length > 0 &&
        h.section
          .attr("aria-label", "Recovery codes")
          .children(
            h.p("Two-factor authentication is on. Keep these codes: each logs you in once without the app."),
            h.ul(Array.map(recoveryCodes, (recoveryCode) => h.li.key(recoveryCode).children(recoveryCode))),
          ),
      notice !== "" && h.p.attr("role", "status").children(notice),
      error !== "" && h.p.attr("role", "alert").children(error),
    ),
})

export const SecurityPage = SecurityPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetCurrentUser.layer,
      GetAuthenticator.layer,
      LogOut.layer,
      LogOutOtherBrowsers.layer,
      SetUpAuthenticator.layer,
      EnableAuthenticator.layer,
      DisableAuthenticator.layer,
    ).pipe(Layer.provide(ApiClientLayer)),
  ),
)
