import { Api } from "@repo/contract/api"
import { NotLoggedInError } from "@repo/auth-kit/login-error"
import { CurrentUserView } from "@repo/contract/session"
import { Layer, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ApiClient, ApiClientLayer } from "../api-client.ts"
import { App } from "../app.ts"
import { Button } from "../components/ui/button.ts"
import { getErrorMessage } from "../error-message.ts"
import { AppRoute } from "../routes.ts"
import { CurrentUser } from "./current-user.ts"
import { RefusedRequests } from "./login-http-client.ts"
import { LoginPage } from "./login-page.ts"

export class GetCurrentUser extends UiHttpApi.CommandService<GetCurrentUser>()("login/GetCurrentUser", {
  api: Api,
  client: ApiClient,
  group: "session",
  endpoint: "getCurrentUser",
}) {}

const SessionModel = UiSchema.TaggedEnum({
  Checking: {},
  LoggedOut: {},
  LoggedIn: { user: CurrentUserView },
  Unavailable: { reason: Schema.String },
})

const SessionMessage = UiSchema.TaggedEnum({
  SucceededGetCurrentUser: { user: CurrentUserView },
  FailedGetCurrentUser: { reason: Schema.String },
  RefusedRequest: {},
  ClickedTryAgain: {},
})

const isNotLoggedIn = Schema.is(NotLoggedInError)

const getCurrentUser = GetCurrentUser.make({}).pipe(
  Command.match({
    onSuccess: (user) => SessionMessage.SucceededGetCurrentUser({ user }),
    onFailure: (error) =>
      isNotLoggedIn(error)
        ? SessionMessage.RefusedRequest()
        : SessionMessage.FailedGetCurrentUser({ reason: getErrorMessage(error) }),
  }),
)

const refusedRequests = Subscription.make(
  "refusedRequests",
  Stream.unwrap(RefusedRequests.useSync(Stream.fromPubSub)).pipe(
    Stream.map(() => SessionMessage.RefusedRequest()),
  ),
)

const LoggedInApp = Component.provide(
  Html.component({
    name: "LoggedInApp",
    props: Schema.Struct({ route: AppRoute, user: CurrentUserView }),
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => App(h, { props: { route: h.props.route } }),
  }),
  [{ provider: CurrentUser, props: ({ user }) => ({ user }) }],
)

/** The app for who is logged in, and the login page at the same URL for who is not. */
export const SessionNoDeps = Html.component({
  name: "Session",
  props: Schema.Struct({ route: AppRoute }),
  model: SessionModel,
  message: SessionMessage,
}).make({
  init: ($) => $.set(SessionModel.Checking()).run(getCurrentUser),
  update: {
    SucceededGetCurrentUser: (_, { user }) => SessionModel.LoggedIn({ user }),
    FailedGetCurrentUser: (_, { reason }) => SessionModel.Unavailable({ reason }),
    RefusedRequest: () => SessionModel.LoggedOut(),
    ClickedTryAgain: ($) => $.set(SessionModel.Checking()).run(getCurrentUser),
  },
  subscriptions: () => [refusedRequests],
  view: (h, session) => {
    const { route } = h.props

    return SessionModel.match(session, {
      Checking: () => h.main(),
      LoggedOut: () => h.main(LoginPage(h, { props: AppRoute.guards.Login(route) ? route.search : {} })),
      LoggedIn: ({ user }) => LoggedInApp(h, { props: { route, user } }),
      Unavailable: ({ reason }) =>
        h.main(
          h.div
            .class("flex flex-col items-start gap-4")
            .children(
              h.p.attr("role", "alert").children(reason),
              Button(h, { onPress: SessionMessage.ClickedTryAgain() }).children("Try again"),
            ),
        ),
    })
  },
})

export const Session = SessionNoDeps.pipe(
  Component.provide(GetCurrentUser.layer.pipe(Layer.provide(ApiClientLayer))),
)
