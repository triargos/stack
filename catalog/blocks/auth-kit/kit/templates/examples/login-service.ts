import { Array, Effect, Layer, Schema } from "effect"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import * as AuthFlow from "../src/auth-flow.ts"
import { CurrentLogin } from "../src/login.ts"
import { SessionService, SessionServiceLayer, CurrentUser, User, UserService } from "./session-service.ts"
import { AuthenticatorLogin, AuthenticatorLoginLayer } from "./authenticator-login.ts"
import { EmailLogin, EmailLoginLayer } from "./email-login.ts"
import { LinearLogin, LinearLoginLayer } from "./linear-login.ts"
import {
  AllowedDomainsPolicy,
  AllowedDomainsPolicyLayer,
  RecentLoginPolicy,
  RecentLoginPolicyLayer,
  TwoFactorPolicy,
  TwoFactorPolicyLayer,
} from "./policies.ts"

// They run in this order: refuse who may never log in before asking for a second factor.
export class LoginService extends AuthFlow.Service<LoginService>()("LoginService", {
  methods: [EmailLogin, LinearLogin, AuthenticatorLogin],
  policies: [AllowedDomainsPolicy, TwoFactorPolicy],
}) {}

export class AccountApi extends HttpApiGroup.make("account")
  .add(
    HttpApiEndpoint.get("me", "/me", {
      success: Schema.Struct({ user: User, confirmedBy: Schema.Array(Schema.String) }),
    }),
    HttpApiEndpoint.post("deleteAccount", "/me/delete").middleware(RecentLoginPolicy.Require),
    HttpApiEndpoint.post("logOut", "/log-out"),
    HttpApiEndpoint.post("logOutOthers", "/log-out-others"),
  )
  .middleware(SessionService.RequireLogin) {}

export const Api = HttpApi.make("api")
  .add(AccountApi)
  .add(...LoginService.groups)

export const LoginServiceLayer = AuthFlow.layer(LoginService, {
  onSuccess: Effect.fnUntraced(function* (login) {
    const users = yield* UserService
    const sessions = yield* SessionService
    const user = yield* users.findOrCreate(login.email)
    yield* sessions.create({ userId: user.id, login })
  }),
})

export const AccountHandlersLayer = HttpApiBuilder.group(
  Api,
  "account",
  Effect.fnUntraced(function* (handlers) {
    const sessions = yield* SessionService

    return handlers.handleAll({
      me: Effect.fnUntraced(function* () {
        const user = yield* CurrentUser
        const { confirmations } = yield* CurrentLogin

        return { user, confirmedBy: Array.map(confirmations, ({ method }) => method) }
      }),
      deleteAccount: () => Effect.void,
      logOut: () => sessions.end,
      logOutOthers: () => sessions.endOthers,
    })
  }),
)

export const AuthLayer = Layer.mergeAll(
  LoginServiceLayer,
  EmailLoginLayer,
  LinearLoginLayer,
  AuthenticatorLoginLayer,
  AllowedDomainsPolicyLayer,
  TwoFactorPolicyLayer,
  RecentLoginPolicyLayer,
).pipe(Layer.provideMerge(SessionServiceLayer))

export const RoutesLayer = HttpApiBuilder.layer(Api).pipe(
  Layer.provide([AuthFlow.layerHttpApi(LoginService, Api), AccountHandlersLayer]),
  Layer.provide(AuthLayer),
)
