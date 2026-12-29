import type { UserId } from "@repo/domain/user"
import { Context, Schema } from "effect"
import { HttpApiMiddleware } from "effect/http-api"
import { errorMessage } from "./error-message.ts"

export type User = { readonly id: UserId; readonly email: string; readonly name: string }

export class CurrentUser extends Context.Service<CurrentUser, User>()(
  "@repo/contract/identity/CurrentUser",
) {}

export class UnauthenticatedHttpError extends Schema.TaggedError<
  UnauthenticatedHttpError,
  { readonly brand: unique symbol }
>()("UnauthenticatedHttpError", { message: errorMessage("Log in to continue.") }, { httpApiStatus: 401 }) {}

export class IdentityMiddleware extends HttpApiMiddleware.Service<
  IdentityMiddleware,
  { provides: CurrentUser }
>()("IdentityMiddleware", { error: UnauthenticatedHttpError }) {}
