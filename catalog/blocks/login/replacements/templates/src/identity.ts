import { Layer } from "effect"
import { ResponseCookiesLayer } from "./session/response-cookies.ts"
import { SessionIdentityLayer } from "./session/session-identity.ts"

export const Identity = Layer.merge(SessionIdentityLayer, ResponseCookiesLayer)
