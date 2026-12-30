import { assert, it } from "@effect/vitest"
import { ConfigProvider, Effect, Exit, Layer } from "effect"
import { AppEnvironmentLayerConfig } from "../src/app-environment/app-environment.ts"
import { EmailServiceLayer } from "../src/email/infrastructure/email-service-layer.ts"

const startWith = (settings: Record<string, string>) =>
  EmailServiceLayer.pipe(
    Layer.provide(AppEnvironmentLayerConfig),
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(settings))),
    Layer.build,
    Effect.exit,
    Effect.map(Exit.isSuccess),
  )

it.effect("needs Resend's settings in production alone, and a known environment", () =>
  Effect.gen(function* () {
    const started = yield* Effect.forEach(
      [
        { APP_ENVIRONMENT: "development" },
        { APP_ENVIRONMENT: "production", RESEND_API_KEY: "re_test", EMAIL_FROM: "app@app.test" },
        { APP_ENVIRONMENT: "production" },
        { APP_ENVIRONMENT: "staging" },
        {},
      ],
      startWith,
      { concurrency: 1 },
    )

    assert.deepStrictEqual(started, [true, true, false, false, false])
  }),
)
