import { NodeSocketServer } from "@effect/platform-node"
import * as Provider from "alchemy/Provider"
import { Resource } from "alchemy/Resource"
import { Effect, Random, Schema } from "effect"

/** A loopback port drawn free once and kept by the stage, so the app's URL stays the same across starts. */
export interface HostPort extends Resource<
  "Dev.HostPort",
  Record<string, never>,
  { readonly port: number }
> {}

export const HostPort = Resource<HostPort>("Dev.HostPort")

class PortTakenError extends Schema.TaggedError<PortTakenError, { readonly brand: unique symbol }>()(
  "PortTakenError",
  { port: Schema.Int },
) {}

class NoFreePortError extends Schema.TaggedError<NoFreePortError, { readonly brand: unique symbol }>()(
  "NoFreePortError",
  { cause: PortTakenError },
) {
  override get message() {
    return "No free port in 20000-32767 after 50 draws."
  }
}

// Both hosts, one after the other: macOS lets a loopback and a wildcard listener share a port, Linux does not.
const isFree = (port: number) =>
  Effect.forEach(
    ["127.0.0.1", "0.0.0.0"],
    (host) => NodeSocketServer.make({ host, port, exclusive: true }).pipe(Effect.scoped),
    { concurrency: 1, discard: true },
  ).pipe(
    Effect.as(true),
    Effect.catchTag("SocketServerError", () => Effect.succeed(false)),
  )

// Below both ephemeral ranges (Linux 32768+, macOS 49152+), where Docker publishes its random ports.
const drawFreePort = Effect.gen(function* () {
  const port = yield* Random.nextIntBetween(20_000, 32_767)

  if (!(yield* isFree(port))) {
    return yield* PortTakenError.make({ port })
  }

  return port
}).pipe(
  Effect.retry({ times: 49 }),
  Effect.mapError((cause) => NoFreePortError.make({ cause })),
)

export const hostPortProvider = Provider.succeed(HostPort, {
  reconcile: ({ output }) =>
    output === undefined ? Effect.map(drawFreePort, (port) => ({ port })) : Effect.succeed(output),
  read: ({ output }) => Effect.succeed(output),
  delete: () => Effect.void,
})
