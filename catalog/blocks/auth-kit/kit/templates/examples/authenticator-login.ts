import { Context, Effect, Schema } from "effect"
import * as AuthMethod from "../src/auth-method.ts"
import { CurrentLogin, type EmailAddress } from "../src/login.ts"
import { CodeInvalidError } from "./code-invalid-error.ts"

export const AuthenticatorCode = Schema.String.check(Schema.isPattern(/^\d{6}$/)).pipe(
  Schema.brand("AuthenticatorCode"),
)

export type AuthenticatorCode = typeof AuthenticatorCode.Type

export const AuthenticatorLogin = AuthMethod.make("Authenticator", {
  secondFactor: true,
  confirm: {
    payload: Schema.Struct({ code: AuthenticatorCode }),
    error: [CodeInvalidError],
  },
})

export class AuthenticatorService extends Context.Service<
  AuthenticatorService,
  {
    isEnabled(email: EmailAddress): Effect.Effect<boolean>
    /** Accepts a code once: someone may have looked over the shoulder. */
    acceptsCode(email: EmailAddress, code: AuthenticatorCode): Effect.Effect<boolean>
  }
>()("@repo/auth-kit/examples/authenticator-login/AuthenticatorService") {}

export const AuthenticatorLoginLayer = AuthMethod.layer(AuthenticatorLogin, {
  confirm: Effect.fnUntraced(function* ({ code }) {
    const { email } = yield* CurrentLogin
    const authenticators = yield* AuthenticatorService
    const isValid = yield* authenticators.acceptsCode(email, code)

    return yield* isValid ? Effect.void : CodeInvalidError.make({})
  }),
})
