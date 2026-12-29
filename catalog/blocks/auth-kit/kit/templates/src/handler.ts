import { Context, Effect, Scope } from "effect"

/** Gives a handler what its layer was built with, and leaves `Request` to whoever runs it. */
export function capture<Request, R>(): Effect.Effect<
  <A, E>(handler: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Request>,
  never,
  Exclude<R, Request>
>
// TypeScript cannot reduce Exclude<R, Exclude<R, Request>> to Request.
export function capture() {
  return Effect.context().pipe(
    Effect.map(Context.omit(Scope.Scope)),
    Effect.map((built) => Effect.provideContext(built)),
  )
}
