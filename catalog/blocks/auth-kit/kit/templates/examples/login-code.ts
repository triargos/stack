import { Schema } from "effect"

export const LoginCode = Schema.String.check(Schema.isPattern(/^\d{8}$/)).pipe(Schema.brand("LoginCode"))

export type LoginCode = typeof LoginCode.Type
