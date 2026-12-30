import { Context, Effect, Scope } from "effect"

/** Gives handlers the services that their layer was built with, and leaves `Request` to whoever runs it. */
export function getLayerServices<Request, R>(): Effect.Effect<
  <A, E>(handler: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Request>,
  never,
  Exclude<R, Request>
>
// TypeScript cannot reduce Exclude<R, Exclude<R, Request>> to Request.
export function getLayerServices() {
  return Effect.context().pipe(
    Effect.map(Context.omit(Scope.Scope)),
    Effect.map((built) => Effect.provideContext(built)),
  )
}
