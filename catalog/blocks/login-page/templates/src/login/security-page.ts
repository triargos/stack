import { Api } from "@repo/contract/api"
import { Layer, Schema } from "effect"
import { Command, Component, Head, Router, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ApiClient, ApiClientLayer } from "../api-client.ts"
import { Alert, AlertDescription } from "../components/ui/alert.ts"
import { Button } from "../components/ui/button.ts"
import { getErrorMessage } from "../error-message.ts"
import { AppRoute } from "../routes.ts"
import { CurrentUser } from "./current-user.ts"
import { TwoFactorSettings } from "./two-factor-settings.ts"

class LogOut extends UiHttpApi.CommandService<LogOut>()("login/LogOut", {
  api: Api,
  client: ApiClient,
  group: "session",
  endpoint: "logOut",
}) {}

class LogOutOtherBrowsers extends UiHttpApi.CommandService<LogOutOtherBrowsers>()(
  "login/LogOutOtherBrowsers",
  { api: Api, client: ApiClient, group: "session", endpoint: "logOutOtherBrowsers" },
) {}

const SecurityPageMessage = UiSchema.TaggedEnum({
  ClickedLogOut: {},
  SucceededLogOut: {},
  ClickedLogOutOtherBrowsers: {},
  SucceededLogOutOtherBrowsers: {},
  FailedCommand: { reason: Schema.String },
})

const onFailure = (error: { readonly message: string }) =>
  SecurityPageMessage.FailedCommand({ reason: getErrorMessage(error) })

const initial = { notice: "", error: "" }

export const SecurityPageNoDeps = Html.component({
  name: "SecurityPage",
  model: Schema.Struct({ notice: Schema.String, error: Schema.String }),
  message: SecurityPageMessage,
  reads: { user: CurrentUser },
}).make({
  init: () => initial,
  update: {
    ClickedLogOut: ($) =>
      $.set(initial).run(
        LogOut.make({}).pipe(
          Command.match({ onSuccess: () => SecurityPageMessage.SucceededLogOut(), onFailure }),
        ),
      ),
    // A full load: nothing the person saw stays in the page for whoever logs in next.
    SucceededLogOut: ($) => $.run(Router.Load.make({ href: AppRoute.Index.href() }).pipe(Command.asNoop)),
    ClickedLogOutOtherBrowsers: ($) =>
      $.set(initial).run(
        LogOutOtherBrowsers.make({}).pipe(
          Command.match({ onSuccess: () => SecurityPageMessage.SucceededLogOutOtherBrowsers(), onFailure }),
        ),
      ),
    SucceededLogOutOtherBrowsers: ($) => $.evolve({ notice: "Your other browsers are logged out." }),
    FailedCommand: ($, { reason }) => $.evolve({ error: reason }),
  },
  head: () => [Head.title("Security")],
  view: (h, { notice, error }) =>
    h.section.class("flex flex-col gap-6").children(
      h.header
        .class("flex flex-col gap-1")
        .children(
          h.h1("Security"),
          h.p.class("text-muted-foreground").children("How you log in, and where."),
        ),
      notice !== "" && Alert(h).attr("role", "status").children(AlertDescription(h).children(notice)),
      error !== "" && Alert(h, { variant: "destructive" }).children(AlertDescription(h).children(error)),
      h.div.class("stagger divide-y border-y").children(
        h.section
          .class("flex items-center justify-between gap-4 py-4")
          .children(
            h.div
              .class("flex flex-col gap-0.5")
              .children(
                h.h2("Account"),
                h.p.class("text-muted-foreground").children(`You are logged in as ${h.reads.user.email}.`),
              ),
            Button(h, { variant: "outline", onPress: SecurityPageMessage.ClickedLogOut() }).children(
              "Log out",
            ),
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
        TwoFactorSettings(h, {}),
      ),
    ),
})

export const SecurityPage = SecurityPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(LogOut.layer, LogOutOtherBrowsers.layer).pipe(Layer.provide(ApiClientLayer)),
  ),
)
