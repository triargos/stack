import * as Docker from "@alchemy.run/docker"
import { isResolved } from "alchemy/Diff"
import * as Provider from "alchemy/Provider"
import { Data, Effect, Layer, Match, Option, Schedule, Schema } from "effect"

class ContainerDownError extends Schema.TaggedError<ContainerDownError, { readonly brand: unique symbol }>()(
  "ContainerDownError",
  {
    container: Schema.String,
    status: Schema.String,
  },
) {
  override get message() {
    return `${this.container} is ${this.status}: docker logs ${this.container}`
  }
}

class ContainerStartTimeoutError extends Schema.TaggedError<
  ContainerStartTimeoutError,
  { readonly brand: unique symbol }
>()("ContainerStartTimeoutError", { container: Schema.String }) {
  override get message() {
    return `${this.container} is not healthy after 60 s: docker inspect ${this.container}`
  }
}

type DockerContextName = ReturnType<typeof Docker.dockerContextName>

/** What a container is, as far as its dependents care. Up: running and, with a health check, healthy. */
type Liveness = Data.TaggedEnum<{
  Up: {}
  Starting: {}
  Down: { readonly status: string }
}>

const Liveness = Data.taggedEnum<Liveness>()

const livenessOf = (state: Docker.Docker.Container["State"]): Liveness =>
  Match.value(state).pipe(
    Match.when({ Status: (status) => status !== "running" }, ({ Status }) =>
      Liveness.Down({ status: Status }),
    ),
    Match.when({ Health: { Status: "unhealthy" } }, () => Liveness.Down({ status: "unhealthy" })),
    Match.when({ Health: { Status: "starting" } }, () => Liveness.Starting()),
    Match.orElse(() => Liveness.Up()),
  )

/**
 * `Docker.Container` as `docker compose up --wait` runs a service: every `pnpm dev` starts a stopped container, and
 * its outputs resolve only once it is healthy, so whatever reads them waits for it. Alchemy's own provider leaves a
 * stopped container alone (its diff notices only a missing one) and does not wait for the health check.
 */
const containerProvider = Provider.effect(
  Docker.Container,
  Effect.gen(function* () {
    const upstream = yield* Docker.Container.Provider
    const docker = yield* Docker.Docker

    const liveness = (container: string, context: DockerContextName) =>
      Effect.map(docker.container.inspect(container, context), ({ State }) => livenessOf(State))

    const awaitUp = (container: string, context: DockerContextName) =>
      liveness(container, context).pipe(
        Effect.flatMap(
          Liveness.$match({
            Up: () => Effect.succeed(true),
            Starting: () => Effect.succeed(false),
            Down: ({ status }) => Effect.fail(ContainerDownError.make({ container, status })),
          }),
        ),
        Effect.repeat({ until: (up) => up, schedule: Schedule.spaced("250 millis") }),
        Effect.timeoutOrElse({
          duration: "60 seconds",
          orElse: () => Effect.fail(ContainerStartTimeoutError.make({ container })),
        }),
      )

    return {
      ...upstream,
      diff: (args) =>
        Effect.gen(function* () {
          const plan = upstream.diff === undefined ? undefined : yield* upstream.diff(args)
          const { news, output } = args

          if (plan !== undefined || output === undefined || !isResolved(news) || news.start !== true) {
            return plan
          }

          // A failed inspect is no reason to update: upstream's diff inspected the same container a moment ago.
          const live = yield* liveness(output.name, Docker.dockerContextName(news.context)).pipe(
            Effect.option,
          )

          return Option.exists(live, (state) => !Liveness.$is("Up")(state))
            ? { action: "update" as const }
            : undefined
        }),
      reconcile: (args) =>
        Effect.tap(upstream.reconcile(args), (container) =>
          args.news.start === true
            ? awaitUp(container.name, Docker.dockerContextName(args.news.context))
            : Effect.void,
        ),
    }
  }),
).pipe(Layer.provide(Docker.ContainerProvider()))

/** Every Docker provider Alchemy ships, with `Docker.Container` replaced by `containerProvider`. */
export const dockerProviders = containerProvider.pipe(Layer.provideMerge(Docker.providers()))
