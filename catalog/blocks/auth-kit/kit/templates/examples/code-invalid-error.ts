import { Schema } from "effect"

export class CodeInvalidError extends Schema.TaggedError<CodeInvalidError>()(
  "CodeInvalidError",
  {},
  { httpApiStatus: 422 },
) {}
