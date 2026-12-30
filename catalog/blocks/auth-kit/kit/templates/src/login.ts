import { Array, Context, Effect, Option, Schema, SchemaTransformation } from "effect"

export const EmailAddress = Schema.Trim.pipe(
  Schema.decodeTo(
    Schema.String.check(
      // No dot in a part of the domain: with one, a long wrong address would take minutes to refuse.
      Schema.isPattern(/^[^\s@,;<>"]+@[^\s@,;<>".]+(\.[^\s@,;<>".]+)+$/),
      Schema.isLowercased(),
      Schema.isMaxLength(254),
    ).pipe(Schema.brand("EmailAddress")),
    SchemaTransformation.toLowerCase(),
  ),
)

export type EmailAddress = typeof EmailAddress.Type

export const Authenticated = Schema.TaggedStruct("Authenticated", {
  method: Schema.String,
  email: EmailAddress,
  details: Schema.Json,
  at: Schema.DateTimeUtc,
})

export const Login = Schema.Struct({
  email: EmailAddress,
  authentications: Schema.NonEmptyArray(Authenticated),
})

export type Login = typeof Login.Type

export const hasAuthenticatedWith = (login: Login, method: { readonly name: string }): boolean =>
  Array.some(login.authentications, (authentication) => authentication.method === method.name)

export const findAuthentication = Effect.fn("findAuthentication")(function* <Details extends object>(
  login: Login,
  method: {
    readonly name: string
    readonly confirm: { readonly details: Schema.Codec<Details, unknown> }
  },
) {
  const authentication = Array.findFirst(login.authentications, ({ method: name }) => name === method.name)

  return yield* authentication.pipe(
    Option.map(({ at, details }) =>
      Schema.decodeEffect(Schema.toCodecJson(method.confirm.details))(details).pipe(
        Effect.map((found) => ({ ...found, at })),
      ),
    ),
    Effect.transposeOption,
  )
}, Effect.orDie)

export class CurrentLogin extends Context.Service<CurrentLogin, Login>()(
  "@repo/auth-kit/login/CurrentLogin",
) {}
