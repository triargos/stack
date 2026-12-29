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

export class GetCurrentUser extends UiHttpApi.QueryService<GetCurrentUser>()("login/GetCurrentUser", {
  api: Api,
  client: ApiClient,
  group: "session",
  endpoint: "getCurrentUser",
  staleTime: "1 minute",
}) {}

export class GetTwoFactor extends UiHttpApi.QueryService<GetTwoFactor>()("login/GetTwoFactor", {
  api: Api,
  client: ApiClient,
  group: "twoFactor",
  endpoint: "getTwoFactor",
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

export class StartTwoFactorSetup extends UiHttpApi.CommandService<StartTwoFactorSetup>()(
  "login/StartTwoFactorSetup",
  { api: Api, client: ApiClient, group: "twoFactor", endpoint: "startTwoFactorSetup" },
) {}

export class EnableTwoFactor extends UiHttpApi.CommandService<EnableTwoFactor>()("login/EnableTwoFactor", {
  api: Api,
  client: ApiClient,
  group: "twoFactor",
  endpoint: "enableTwoFactor",
  invalidates: () => [GetTwoFactor],
}) {}

export class DisableTwoFactor extends UiHttpApi.CommandService<DisableTwoFactor>()("login/DisableTwoFactor", {
  api: Api,
  client: ApiClient,
  group: "twoFactor",
  endpoint: "disableTwoFactor",
  invalidates: () => [GetTwoFactor],
}) {}

/** Loads the app anew: nothing the person saw stays in the page for whoever logs in next. */
const RestartApp = Command.make("RestartApp", {}, () => Effect.sync(() => window.location.assign("/")))

const SecurityPageMessage = UiSchema.TaggedEnum({
  ClickedLogOut: {},
  SucceededLogOut: {},
  ClickedLogOutOtherBrowsers: {},
  SucceededLogOutOtherBrowsers: {},
  ClickedTurnOn: {},
  SucceededStartTwoFactorSetup: { uri: Schema.String },
  UpdatedCode: { code: Schema.String },
  SubmittedCode: {},
  SucceededEnableTwoFactor: { recoveryCodes: Schema.Array(Schema.String) },
  ClickedTurnOff: {},
  SucceededDisableTwoFactor: {},
  FailedCommand: { reason: Schema.String },
})

const initial = { setupUri: "", code: "", recoveryCodes: Array.empty<string>(), notice: "", error: "" }

const onFailure = ({ message }: { readonly message: string }) =>
  SecurityPageMessage.FailedCommand({ reason: message })

/**
 * Who is logged in, and their two-factor authentication. Changing it needs a recent login, and nothing here knows:
 * the request waits while the person confirms that it's them.
 */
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
    twoFactor: { query: GetTwoFactor, args: () => ({}) },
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
        StartTwoFactorSetup.make({}).pipe(
          Command.match({
            onSuccess: ({ uri }) => SecurityPageMessage.SucceededStartTwoFactorSetup({ uri }),
            onFailure,
          }),
        ),
      ),
    SucceededStartTwoFactorSetup: ($, { uri }) => $.evolve({ setupUri: uri }),
    UpdatedCode: ($, { code }) => $.evolve({ code }),
    SubmittedCode: ($) =>
      Option.match(Schema.decodeOption(AuthenticatorCode)($.model.code), {
        onNone: () => $.evolve({ error: "Enter the 6 digits from your authenticator app." }),
        onSome: (code) =>
          $.evolve({ error: "" }).run(
            EnableTwoFactor.make({ payload: { code } }).pipe(
              Command.match({
                onSuccess: ({ recoveryCodes }) =>
                  SecurityPageMessage.SucceededEnableTwoFactor({ recoveryCodes }),
                onFailure,
              }),
            ),
          ),
      }),
    SucceededEnableTwoFactor: ($, { recoveryCodes }) => $.set({ ...initial, recoveryCodes }),
    ClickedTurnOff: ($) =>
      $.set(initial).run(
        DisableTwoFactor.make({}).pipe(
          Command.match({ onSuccess: () => SecurityPageMessage.SucceededDisableTwoFactor(), onFailure }),
        ),
      ),
    SucceededDisableTwoFactor: ($) => $.evolve({ notice: "Two-factor authentication is off." }),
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
                h.p.class("text-muted-foreground").attr("role", "alert").children("Log in to see this page."),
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
                AsyncResult.match(h.queries.twoFactor, {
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
            AsyncResult.match(h.queries.twoFactor, {
              onInitial: () => null,
              onFailure: () => null,
              onSuccess: ({ value: { enabled } }) => {
                if (enabled) {
                  return Button(h, {
                    variant: "destructive",
                    onPress: SecurityPageMessage.ClickedTurnOff(),
                  })
                    .key("DisableTwoFactor")
                    .attr("aria-busy", h.isRunning(DisableTwoFactor) ? "true" : undefined)
                    .children("Turn off")
                }

                return setupUri === ""
                  ? Button(h, { onPress: SecurityPageMessage.ClickedTurnOn() })
                      .key("StartTwoFactorSetup")
                      .attr("aria-busy", h.isRunning(StartTwoFactorSetup) ? "true" : undefined)
                      .children("Turn on")
                  : null
              },
            }),
          ),
          setupUri !== "" &&
            h.form
              .class("unfold flex flex-col gap-6 p-1 -m-1 sm:flex-row sm:items-center")
              .on("submit", SecurityPageMessage.SubmittedCode())
              .children(
                h.div
                  .class("size-40 shrink-0 self-start rounded-xl border bg-background p-1 shadow-tile")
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
                            .attr("aria-busy", h.isRunning(EnableTwoFactor) ? "true" : undefined)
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
      GetTwoFactor.layer,
      LogOut.layer,
      LogOutOtherBrowsers.layer,
      StartTwoFactorSetup.layer,
      EnableTwoFactor.layer,
      DisableTwoFactor.layer,
    ).pipe(Layer.provide(ApiClientLayer)),
  ),
)
