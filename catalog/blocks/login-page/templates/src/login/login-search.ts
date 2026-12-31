import { PagePath } from "@repo/contract/email-login"
import { Schema } from "effect"

/** What the link in the email holds: its code, and the page to load after the login. */
export const loginSearch = {
  code: Schema.optionalKey(Schema.String),
  redirectTo: Schema.optionalKey(PagePath),
}
