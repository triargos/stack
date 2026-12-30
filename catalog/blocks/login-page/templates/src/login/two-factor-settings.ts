import { Api } from "@repo/contract/api"
import { AuthenticatorCode } from "@repo/domain/two-factor"
import { Array, Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { renderSVG } from "uqr"
import { ApiClient, ApiClientLayer } from "../api-client.ts"
import { Button } from "../components/ui/button.ts"
import { Field, FieldError, FieldLabel, FieldPrimitive } from "../components/ui/field.ts"
import { Input } from "../components/ui/input.ts"
import { getErrorMessage } from "../error-message.ts"
import { cleanCode } from "./login-page.ts"

class GetAuthenticator extends UiHttpApi.QueryService<GetAuthenticator>()("login/GetAuthenticator", {
  api: Api,
  client: ApiClient,
  group: "authenticator",
  endpoint: "getAuthenticator",
  staleTime: "1 minute",
}) {}

class SetUpAuthenticator extends UiHttpApi.CommandService<SetUpAuthenticator>()("login/SetUpAuthenticator", {
  api: Api,
  client: ApiClient,
  group: "authenticator",
  endpoint: "setUpAuthenticator",
}) {}

class EnableAuthenticator extends UiHttpApi.CommandService<EnableAuthenticator>()(
  "login/EnableAuthenticator",
  {
    api: Api,
    client: ApiClient,
    group: "authenticator",
    endpoint: "enableAuthenticator",
    invalidates: () => [GetAuthenticator],
  },
) {}

class DisableAuthenticator extends UiHttpApi.CommandService<DisableAuthenticator>()(
  "login/DisableAuthenticator",
  {
    api: Api,
    client: ApiClient,
    group: "authenticator",
    endpoint: "disableAuthenticator",
    invalidates: () => [GetAuthenticator],
  },
) {}

const Setup = UiSchema.TaggedEnum({
  NotStarted: {},
  Started: { uri: Schema.String },
  Finished: { recoveryCodes: Schema.Array(Schema.String) },
})

const TwoFactorSettingsMessage = UiSchema.TaggedEnum({
  ClickedTurnOn: {},
  ClickedTurnOff: {},
  UpdatedCode: { code: Schema.String },
  SubmittedCode: {},
  ChangedSetup: { setup: Setup },
  FailedCommand: { reason: Schema.String },
})

const changeSetup = (setup: typeof Setup.Type) => TwoFactorSettingsMessage.ChangedSetup({ setup })

const onFailure = (error: { readonly message: string }) =>
  TwoFactorSettingsMessage.FailedCommand({ reason: getErrorMessage(error) })

const viewOnBadge = <Message>(h: Html.H<Message>) =>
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
    )

const viewQrCode = <Message>(h: Html.H<Message>, uri: string) =>
  h.div.class("size-40 shrink-0 self-start rounded-xl border bg-white p-1 shadow-tile").children(
    h.img.class("sweep-in size-full").attrs({
      alt: "QR code for your authenticator app",
      src: `data:image/svg+xml,${encodeURIComponent(renderSVG(uri))}`,
    }),
  )

const viewRecoveryCodes = <Message>(h: Html.H<Message>, recoveryCodes: ReadonlyArray<string>) =>
  h.section
    .class("flex flex-col gap-4")
    .attr("aria-label", "Recovery codes")
    .children(
      h.p("Two-factor authentication is on. Keep these codes: each logs you in once without the app."),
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
    )

const TwoFactorSettingsNoDeps = Html.component({
  name: "TwoFactorSettings",
  model: Schema.Struct({ setup: Setup, code: Schema.String, error: Schema.String }),
  message: TwoFactorSettingsMessage,
  queries: { authenticator: { query: GetAuthenticator, args: () => ({}) } },
}).make({
  init: () => ({ setup: Setup.NotStarted(), code: "", error: "" }),
  update: {
    ClickedTurnOn: ($) =>
      $.evolve({ error: "" }).run(
        SetUpAuthenticator.make({}).pipe(
          Command.match({ onSuccess: ({ uri }) => changeSetup(Setup.Started({ uri })), onFailure }),
        ),
      ),
    ClickedTurnOff: ($) =>
      $.evolve({ error: "" }).run(
        DisableAuthenticator.make({}).pipe(
          Command.match({ onSuccess: () => changeSetup(Setup.NotStarted()), onFailure }),
        ),
      ),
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
                onSuccess: ({ recoveryCodes }) => changeSetup(Setup.Finished({ recoveryCodes })),
                onFailure,
              }),
            ),
          ),
      }),
    ChangedSetup: ($, { setup }) => $.set({ setup, code: "", error: "" }),
    FailedCommand: ($, { reason }) => $.evolve({ error: reason }),
  },
  view: (h, { setup, code, error }) => {
    const authenticator = AsyncResult.value(h.queries.authenticator)
    const isEnabled = Option.exists(authenticator, ({ enabled }) => enabled)
    const isStarted = Setup.guards.Started(setup)
    const isChanging = h.isRunning(SetUpAuthenticator) || h.isRunning(DisableAuthenticator)

    return h.section.class("flex flex-col gap-6 py-4").children(
      h.div.class("flex items-center justify-between gap-4").children(
        h.div
          .class("flex flex-col gap-0.5")
          .children(
            h.div
              .class("flex items-center gap-2")
              .children(h.h2("Two-factor authentication"), isEnabled && viewOnBadge(h)),
            h.p
              .class("text-muted-foreground")
              .children("A second step when you log in: a code from your authenticator app."),
          ),
        Option.isSome(authenticator) &&
          (isEnabled
            ? Button(h, { variant: "destructive", onPress: TwoFactorSettingsMessage.ClickedTurnOff() })
            : Button(h, {
                variant: isStarted ? "outline" : "default",
                onPress: TwoFactorSettingsMessage.ClickedTurnOn(),
              })
          )
            .attr("aria-busy", isChanging ? "true" : undefined)
            .children(isEnabled ? "Turn off" : isStarted ? "Start again" : "Turn on"),
      ),
      !isStarted && error !== "" && h.p.attr("role", "alert").class("text-destructive").children(error),
      Setup.match(setup, {
        NotStarted: () => null,
        Started: ({ uri }) =>
          h.form
            .class("unfold flex flex-col gap-6 p-1 -m-1 sm:flex-row sm:items-center")
            .on("submit", TwoFactorSettingsMessage.SubmittedCode())
            .children(
              viewQrCode(h, uri),
              h.div.class("flex w-full flex-col gap-4").children(
                h.div
                  .class("flex flex-col gap-0.5")
                  .children(
                    h.p("Scan this with your authenticator app, or enter its key by hand."),
                    h.code
                      .class("text-xs text-muted-foreground")
                      .children(new URL(uri).searchParams.get("secret") ?? ""),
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
                          onUpdate: ({ value }) => TwoFactorSettingsMessage.UpdatedCode({ code: value }),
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
        Finished: ({ recoveryCodes }) => viewRecoveryCodes(h, recoveryCodes),
      }),
    )
  },
})

export const TwoFactorSettings = TwoFactorSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetAuthenticator.layer,
      SetUpAuthenticator.layer,
      EnableAuthenticator.layer,
      DisableAuthenticator.layer,
    ).pipe(Layer.provide(ApiClientLayer)),
  ),
)
