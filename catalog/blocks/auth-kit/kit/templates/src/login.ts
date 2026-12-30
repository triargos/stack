import { Array, Context, type DateTime, Option, Schema, SchemaTransformation } from "effect"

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

/** A method has found out who the person is, and with `details` what else it learned. */
export const Authenticated = Schema.TaggedStruct("Authenticated", {
  method: Schema.String,
  email: EmailAddress,
  details: Schema.Json,
  at: Schema.DateTimeUtcFromString,
})

/** Who logs in, and every method that says so. */
export const Login = Schema.Struct({
  email: EmailAddress,
  authentications: Schema.NonEmptyArray(Authenticated),
})

export type Login = typeof Login.Type

export const hasAuthenticatedWith = (login: Login, method: { readonly name: string }): boolean =>
  Array.some(login.authentications, (authentication) => authentication.method === method.name)

/** When the method authenticated the person, and the details that it declares. */
export const findAuthentication = <Details extends object>(
  login: Login,
  {
    name,
    confirm,
  }: {
    readonly name: string
    readonly confirm: { readonly details: Schema.ConstraintCodec<Details, Schema.Json> }
  },
): Option.Option<Details & { readonly at: DateTime.Utc }> =>
  Array.findFirst(login.authentications, ({ method }) => method === name).pipe(
    Option.map(({ at, details }) => ({
      // oxlint-disable-next-line effecttsgo/schema-sync -- throws for details that no longer fit: None would tell a policy that the method was not used.
      ...Schema.decodeUnknownSync(Schema.toType(confirm.details))(details),
      at,
    })),
  )

export class CurrentLogin extends Context.Service<CurrentLogin, Login>()(
  "@repo/auth-kit/login/CurrentLogin",
) {}
