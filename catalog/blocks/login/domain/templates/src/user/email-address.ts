import { Schema, SchemaTransformation } from "effect"

const Address = Schema.String.check(
  Schema.isPattern(/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/, { message: "Enter one email address." }),
  Schema.isMaxLength(254, { message: "Enter one email address." }),
).pipe(Schema.brand("EmailAddress"))

export const EmailAddress = Schema.Trim.pipe(Schema.decodeTo(Address, SchemaTransformation.toLowerCase()))

export type EmailAddress = typeof EmailAddress.Type
