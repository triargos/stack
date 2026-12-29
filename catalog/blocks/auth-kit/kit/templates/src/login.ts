import { Array, Context, type DateTime, Option, Schema, SchemaTransformation } from "effect"

export const EmailAddress = Schema.Trim.pipe(
  Schema.decodeTo(
    Schema.String.check(
      Schema.isPattern(/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/),
      Schema.isLowercased(),
      Schema.isMaxLength(254),
    ).pipe(Schema.brand("EmailAddress")),
    SchemaTransformation.toLowerCase(),
  ),
)

export type EmailAddress = typeof EmailAddress.Type

/** Who logs in: what every first step of a login finds out. */
export const LoginIdentity = Schema.Struct({ email: EmailAddress })

export type LoginIdentity = typeof LoginIdentity.Type

/** A method that has confirmed the identity, and what it found out besides. */
export const Confirmation = Schema.Struct({
  method: Schema.String,
  at: Schema.DateTimeUtc,
  details: Schema.Json,
})

export class Login extends Schema.Class<Login, { readonly brand: unique symbol }>("Login")({
  ...LoginIdentity.fields,
  confirmations: Schema.Array(Confirmation),
}) {
  has(method: { readonly name: string }): boolean {
    return Array.some(this.confirmations, (confirmation) => confirmation.method === method.name)
  }

  get<A extends object>({
    name,
    confirm,
  }: {
    readonly name: string
    readonly confirm: { readonly confirmation: Schema.ConstraintCodec<A, unknown> }
  }): Option.Option<A & { readonly at: DateTime.Utc }> {
    return Array.findFirst(this.confirmations, ({ method }) => method === name).pipe(
      Option.map(({ at, details }) => ({
        // oxlint-disable-next-line effecttsgo/schema-sync -- throws for details that no longer fit: None would tell a policy that the method was not used.
        ...Schema.decodeSync(Schema.toCodecJson(confirm.confirmation))(details),
        at,
      })),
    )
  }
}

export class CurrentLogin extends Context.Service<CurrentLogin, Login>()(
  "@repo/auth-kit/login/CurrentLogin",
) {}
