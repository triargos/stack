import { Context, Layer } from "effect"
import { DrizzleUserRepositoryLayer } from "../infrastructure/drizzle-user-repository.ts"
import { UserRepository } from "./user-repository.ts"

export class UserService extends Context.Service<UserService>()(
  "@repo/modules/user/application/user-service/UserService",
  { make: UserRepository },
) {}

export const UserServiceLayerNoDeps = Layer.effect(UserService, UserService.make)

export const UserServiceLayer = UserServiceLayerNoDeps.pipe(Layer.provide(DrizzleUserRepositoryLayer))
