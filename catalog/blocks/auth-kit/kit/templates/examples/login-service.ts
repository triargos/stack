import { Array, Effect, Layer, Schema } from "effect"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import * as AuthFlow from "../src/auth-flow.ts"
import { CurrentLogin } from "../src/login.ts"
import {
  CurrentUser,
  RequireLogin,
  RequireLoginLayer,
  SessionService,
  User,
  UserService,
} from "./session-service.ts"
import { AuthenticatorLogin, AuthenticatorLoginLayer } from "./authenticator-login.ts"
import { EmailLogin, EmailLoginLayer } from "./email-login.ts"
import { GithubLogin, GithubLoginLayer } from "./github-login.ts"
import {
  LinearLogin,
  LinearLoginLayer,
  LinearWorkspacePolicy,
  LinearWorkspacePolicyLayer,
} from "./linear-login.ts"
import {
  AllowedDomainPolicy,
  AllowedDomainPolicyLayer,
  RecentLoginPolicy,
  RecentLoginPolicyLayer,
  TwoFactorPolicy,
  TwoFactorPolicyLayer,
} from "./policies.ts"

// They run in this order: refuse who may never log in before asking for a second factor.
export class LoginService extends AuthFlow.Service<LoginService>()("LoginService", {
  methods: [EmailLogin, GithubLogin, LinearLogin, AuthenticatorLogin],
  policies: [AllowedDomainPolicy, LinearWorkspacePolicy, TwoFactorPolicy],
}) {}

export class AccountApi extends HttpApiGroup.make("account")
  .add(
    HttpApiEndpoint.get("me", "/me", {
      success: Schema.Struct({ user: User, authenticatedWith: Schema.Array(Schema.String) }),
    }),
    HttpApiEndpoint.post("deleteAccount", "/me/delete").middleware(RecentLoginPolicy.Require),
    HttpApiEndpoint.post("logOut", "/log-out"),
    HttpApiEndpoint.post("logOutOthers", "/log-out-others"),
  )
  .middleware(RequireLogin) {}

export const Api = HttpApi.make("api")
  .add(AccountApi)
  .add(...LoginService.groups)

export const LoginServiceLayer = Layer.effect(
  LoginService,
  Effect.gen(function* () {
    const users = yield* UserService
    const sessions = yield* SessionService

    return {
      onSuccess: Effect.fnUntraced(function* (login) {
        const user = yield* users.findOrCreate(login.email)
        yield* sessions.create({ userId: user.id, login })
      }),
    }
  }),
)

export const AccountHandlersLayer = HttpApiBuilder.group(
  Api,
  "account",
  Effect.fnUntraced(function* (handlers) {
    const sessions = yield* SessionService

    return handlers.handleAll({
      me: Effect.fnUntraced(function* () {
        const user = yield* CurrentUser
        const { authentications } = yield* CurrentLogin

        return { user, authenticatedWith: Array.map(authentications, ({ method }) => method) }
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
  GithubLoginLayer,
  LinearLoginLayer,
  LinearWorkspacePolicyLayer,
  AuthenticatorLoginLayer,
  AllowedDomainPolicyLayer,
  TwoFactorPolicyLayer,
  RecentLoginPolicyLayer,
  RequireLoginLayer,
)

export const RoutesLayer = HttpApiBuilder.layer(Api).pipe(
  Layer.provide([AuthFlow.layerHttpApi(LoginService, Api), AccountHandlersLayer]),
  Layer.provide(AuthLayer),
)
