import { Config, Context, Layer, Schema } from "effect"

const AppEnvironmentName = Schema.Literals(["development", "production"])

/** Only layers ask for it, to pick an implementation. Services never do. */
export class AppEnvironment extends Context.Service<AppEnvironment, typeof AppEnvironmentName.Type>()(
  "@repo/modules/app-environment/app-environment/AppEnvironment",
) {}

export const AppEnvironmentLayerConfig = Layer.effect(
  AppEnvironment,
  Config.schema(AppEnvironmentName, "APP_ENVIRONMENT"),
)
