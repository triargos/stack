import * as AuthFlow from "@repo/auth-kit/auth-flow"
import { Api } from "@repo/contract/api"
import { LoginService } from "@repo/contract/login-service"
import { LoginServiceLayer } from "@repo/modules/login-service-layer"
import { Layer } from "effect"

export const LoginControllerLayer = AuthFlow.layerHttpApi(LoginService, Api).pipe(
  Layer.provide(LoginServiceLayer),
)
