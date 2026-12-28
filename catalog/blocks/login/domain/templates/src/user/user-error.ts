import { Schema } from "effect"

export class EmailDomainNotAllowedError extends Schema.TaggedError<
  EmailDomainNotAllowedError,
  { readonly brand: unique symbol }
>()("EmailDomainNotAllowedError", {}) {}

export class RegistrationClosedError extends Schema.TaggedError<
  RegistrationClosedError,
  { readonly brand: unique symbol }
>()("RegistrationClosedError", {}) {}
