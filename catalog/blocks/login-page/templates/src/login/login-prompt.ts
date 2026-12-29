import { Context, Deferred, Effect, Layer, Option, Stream, SubscriptionRef } from "effect"

type OpenPrompt = {
  /** Whose login it is, when the app knows. */
  readonly email: Option.Option<string>
  readonly loggedIn: Deferred.Deferred<boolean>
}

/** Asks the person to log in, from anywhere in the app: `LoginDialog` shows what is asked here. */
export class LoginPrompt extends Context.Service<LoginPrompt>()(
  "{{stack:packageName}}/login/login-prompt/LoginPrompt",
  {
    make: Effect.gen(function* () {
      const current = yield* SubscriptionRef.make(Option.none<OpenPrompt>())

      const channel = yield* Effect.acquireRelease(
        Effect.sync(() => new BroadcastChannel("login")),
        (open) => Effect.sync(() => open.close()),
      )

      const answer = Effect.fnUntraced(function* (loggedIn: boolean) {
        const prompt = yield* SubscriptionRef.getAndSet(current, Option.none())

        if (Option.isSome(prompt)) {
          yield* Deferred.succeed(prompt.value.loggedIn, loggedIn)
        }
      })

      // A login is the whole browser's: one in another tab, as from the link in the email, is this tab's too.
      yield* Stream.fromEventListener(channel, "message").pipe(
        Stream.runForEach(() => answer(true)),
        Effect.forkScoped,
      )

      return {
        /** What is asked right now. */
        changes: SubscriptionRef.changes(current).pipe(Stream.map(Option.map(({ email }) => ({ email })))),

        /** Waits for the person to log in, together with whoever asks meanwhile. `false`: they would rather not. */
        requestLogin: Effect.fn("LoginPrompt.requestLogin")(function* (email: Option.Option<string>) {
          const loggedIn = yield* Deferred.make<boolean>()

          const prompt = yield* SubscriptionRef.updateAndGet(
            current,
            Option.orElseSome((): OpenPrompt => ({ email, loggedIn })),
          )

          return yield* Option.match(prompt, {
            onNone: () => Effect.succeed(false),
            onSome: (open) => Deferred.await(open.loggedIn),
          })
        }),

        /** Answers everyone who waits: with a login in every tab, and with a cancel in this one. */
        close: Effect.fn("LoginPrompt.close")(function* ({ loggedIn }: { readonly loggedIn: boolean }) {
          yield* answer(loggedIn)

          if (loggedIn) {
            // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel has no target: it reaches its own origin alone.
            channel.postMessage(null)
          }
        }),
      }
    }),
  },
) {}

export const LoginPromptLayer = Layer.effect(LoginPrompt, LoginPrompt.make)
