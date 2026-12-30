import { Api } from "@repo/contract/api"
import { AuthenticatorCode } from "@repo/domain/two-factor"
import { Array, Effect, Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { renderSVG } from "uqr"
import { ApiClient, ApiClientLayer } from "../api-client.ts"
import { Alert, AlertDescription } from "../components/ui/alert.ts"
import { Button } from "../components/ui/button.ts"
import { Field, FieldError, FieldLabel, FieldPrimitive } from "../components/ui/field.ts"
import { Input } from "../components/ui/input.ts"
import { getErrorMessage } from "../error-message.ts"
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

const onFailure = (error: { readonly message: string }) =>
  SecurityPageMessage.FailedCommand({ reason: getErrorMessage(error) })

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
        onNone: () =>
          $.evolve({
            error: "This code is not complete. Please enter the 6 digits from your authenticator app.",
          }),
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
    h.section.class("flex flex-col gap-6").children(
      h.header
        .class("flex flex-col gap-1")
        .children(
          h.h1("Security"),
          h.p.class("text-muted-foreground").children("How you log in, and where."),
        ),
      notice !== "" && Alert(h).attr("role", "status").children(AlertDescription(h).children(notice)),
      error !== "" &&
        setupUri === "" &&
        Alert(h, { variant: "destructive" }).children(AlertDescription(h).children(error)),
      h.div.class("stagger divide-y border-y").children(
        h.section.class("flex items-center justify-between gap-4 py-4").children(
          h.div.class("flex flex-col gap-0.5").children(
            h.h2("Account"),
            AsyncResult.match(h.queries.user, {
              onInitial: () => h.p.class("text-muted-foreground").children("Loading…"),
              onFailure: () =>
                h.p
                  .class("text-muted-foreground")
                  .attr("role", "alert")
                  .children("Your account could not be loaded. Please reload the page and log in."),
              onSuccess: ({ value: user }) =>
                h.p.class("text-muted-foreground").children(`You are logged in as ${user.email}.`),
            }),
          ),
          Button(h, { variant: "outline", onPress: SecurityPageMessage.ClickedLogOut() }).children("Log out"),
        ),
        h.section.class("flex items-center justify-between gap-4 py-4").children(
          h.div
            .class("flex flex-col gap-0.5")
            .children(
              h.h2("Other browsers"),
              h.p.class("text-muted-foreground").children("Log out everywhere except here."),
            ),
          Button(h, {
            variant: "outline",
            onPress: SecurityPageMessage.ClickedLogOutOtherBrowsers(),
          }).children("Log out others"),
        ),
        h.section.class("flex flex-col gap-6 py-4").children(
          h.div.class("flex items-center justify-between gap-4").children(
            h.div.class("flex flex-col gap-0.5").children(
              h.div.class("flex items-center gap-2").children(
                h.h2("Two-factor authentication"),
                AsyncResult.match(h.queries.authenticator, {
                  onInitial: () => null,
                  onFailure: () => null,
                  onSuccess: ({ value: { enabled } }) =>
                    enabled &&
                    h.span
                      .class(
                        "flex items-center gap-1 rounded-md bg-success/8 px-1.5 text-xs/5 font-medium text-success shadow-tile ring-1 ring-success/20 ring-inset",
                      )
                      .children(
                        h.svg
                          .class("draw-in size-3")
                          .attrs({
                            viewBox: "0 0 24 24",
                            fill: "none",
                            stroke: "currentColor",
                            "stroke-width": "3",
                            "stroke-linecap": "round",
                            "stroke-linejoin": "round",
                            "aria-hidden": "true",
                          })
                          .children(h.el("path").attrs({ d: "m5 13 4 4L19 7", pathLength: "1" })),
                        "On",
                      ),
                }),
              ),
              h.p
                .class("text-muted-foreground")
                .children("A second step when you log in: a code from your authenticator app."),
            ),
            AsyncResult.match(h.queries.authenticator, {
              onInitial: () => null,
              onFailure: () => null,
              onSuccess: ({ value: { enabled } }) => {
                if (enabled) {
                  return Button(h, {
                    variant: "destructive",
                    onPress: SecurityPageMessage.ClickedTurnOff(),
                  })
                    .key("DisableAuthenticator")
                    .attr("aria-busy", h.isRunning(DisableAuthenticator) ? "true" : undefined)
                    .children("Turn off")
                }

                return Button(h, {
                  variant: setupUri === "" ? "default" : "outline",
                  onPress: SecurityPageMessage.ClickedTurnOn(),
                })
                  .key("SetUpAuthenticator")
                  .attr("aria-busy", h.isRunning(SetUpAuthenticator) ? "true" : undefined)
                  .children(setupUri === "" ? "Turn on" : "Start again")
              },
            }),
          ),
          setupUri !== "" &&
            h.form
              .class("unfold flex flex-col gap-6 p-1 -m-1 sm:flex-row sm:items-center")
              .on("submit", SecurityPageMessage.SubmittedCode())
              .children(
                h.div
                  .class("size-40 shrink-0 self-start rounded-xl border bg-white p-1 shadow-tile")
                  .children(
                    h.img.class("sweep-in size-full").attrs({
                      alt: "QR code for your authenticator app",
                      src: `data:image/svg+xml,${encodeURIComponent(renderSVG(setupUri))}`,
                    }),
                  ),
                h.div.class("flex w-full flex-col gap-4").children(
                  h.div
                    .class("flex flex-col gap-0.5")
                    .children(
                      h.p("Scan this with your authenticator app, or enter its key by hand."),
                      h.code
                        .class("text-xs text-muted-foreground")
                        .children(new URL(setupUri).searchParams.get("secret") ?? ""),
                    ),
                  FieldPrimitive(h, {
                    props: { invalid: error !== "" },
                    view: (field) =>
                      Field(h, { field }).children(
                        FieldLabel(h, { field }).children("Code from the app"),
                        h.div.class("flex gap-2").children(
                          Input(h, {
                            element: field.control(h.input),
                            props: { value: code },
                            onUpdate: ({ value }) => SecurityPageMessage.UpdatedCode({ code: value }),
                          }).attrs({
                            autocomplete: "one-time-code",
                            inputmode: "numeric",
                          }),
                          Button(h, { props: { type: "submit" } })
                            .attr("aria-busy", h.isRunning(EnableAuthenticator) ? "true" : undefined)
                            .children("Confirm"),
                        ),
                        FieldError(h, { field })?.children(error),
                      ),
                  }),
                ),
              ),
          recoveryCodes.length > 0 &&
            h.section
              .class("flex flex-col gap-4")
              .attr("aria-label", "Recovery codes")
              .children(
                h.p(
                  "Two-factor authentication is on. Keep these codes: each logs you in once without the app.",
                ),
                h.ul
                  .class("stagger grid grid-cols-2 gap-2 font-mono text-xs sm:grid-cols-4")
                  .children(
                    Array.map(recoveryCodes, (recoveryCode) =>
                      h.li
                        .key(recoveryCode)
                        .class("rounded-md border bg-background py-1.5 text-center shadow-tile")
                        .children(recoveryCode),
                    ),
                  ),
              ),
        ),
      ),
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
