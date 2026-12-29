import { Schema } from "effect"

export class CodeInvalidError extends Schema.TaggedError<
  CodeInvalidError,
  { readonly brand: unique symbol }
>()("CodeInvalidError", {}, { httpApiStatus: 422 }) {}
