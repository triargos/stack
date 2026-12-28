import { Api } from "@repo/contract/api"
import { CurrentUser } from "@repo/contract/identity"
import {
  TwoFactorAlreadyEnabledHttpError,
  TwoFactorCodeInvalidHttpError,
  TwoFactorSetupNotStartedHttpError,
} from "@repo/contract/two-factor-http-errors"
import { TwoFactorService, TwoFactorServiceLayer } from "@repo/modules/two-factor-service"
import { Effect, Layer } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Email } from "../email.ts"

const refuseAlreadyEnabled = () => Effect.fail(TwoFactorAlreadyEnabledHttpError.make({}))

const refuseCodeInvalid = () => Effect.fail(TwoFactorCodeInvalidHttpError.make({}))

const refuseSetupNotStarted = () => Effect.fail(TwoFactorSetupNotStartedHttpError.make({}))

export const TwoFactorControllerLayerNoDeps = HttpApiBuilder.group(
  Api,
  "twoFactor",
  Effect.fn(function* (handlers) {
    const twoFactorService = yield* TwoFactorService

    return handlers.handleAll({
      getTwoFactor: Effect.fn("TwoFactorController.getTwoFactor")(function* () {
        const { userId } = yield* CurrentUser

        return { enabled: yield* twoFactorService.hasEnabledTwoFactor(userId) }
      }),
      startTwoFactorSetup: Effect.fn("TwoFactorController.startTwoFactorSetup")(
        function* () {
          return { uri: yield* twoFactorService.startTwoFactorSetup }
        },
        Effect.catchTags({ TwoFactorAlreadyEnabledError: refuseAlreadyEnabled }),
      ),
      enableTwoFactor: Effect.fn("TwoFactorController.enableTwoFactor")(
        function* ({ payload }) {
          return { recoveryCodes: yield* twoFactorService.enableTwoFactor(payload.code) }
        },
        Effect.catchTags({
          TwoFactorCodeInvalidError: refuseCodeInvalid,
          TwoFactorSetupNotStartedError: refuseSetupNotStarted,
        }),
      ),
      disableTwoFactor: () => twoFactorService.disableTwoFactor,
    })
  }),
)

export const TwoFactorControllerLayer = TwoFactorControllerLayerNoDeps.pipe(
  Layer.provide(TwoFactorServiceLayer),
  Layer.provide(Email),
)
