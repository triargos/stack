import * as Docker from "@alchemy.run/docker"
import * as Namespace from "alchemy/Namespace"
import * as Output from "alchemy/Output"
import * as Random from "alchemy/Random"
import { Effect, Redacted } from "effect"

export const postgresUser = "postgres"

/** The app's database; the image creates it on the volume's first start. */
export const appDatabase = "app"

const image = "postgres:18-alpine@sha256:9ba53c7d41ea093baf5c1ba635ba5434c4f979880527d49bb7d9237d3193085b"

/** Postgres 18 in Docker: its data in a volume, its port a free one on loopback that Docker picks. */
export const postgres = Effect.gen(function* () {
  const password = yield* Random.Random("Password", { bytes: 24 })
  const data = yield* Docker.Volume("Data")

  const container = yield* Docker.Container("Postgres", {
    image,
    environment: { POSTGRES_USER: postgresUser, POSTGRES_PASSWORD: password.text, POSTGRES_DB: appDatabase },
    // Postgres 18's image keeps its cluster in a versioned directory below this.
    volumes: [{ hostPath: data.name, containerPath: "/var/lib/postgresql" }],
    ports: [{ external: "127.0.0.1:", internal: 5432 }],
    // Over TCP: while the image initializes the cluster, its server listens on the socket only.
    healthcheck: {
      cmd: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", postgresUser, "-d", appDatabase],
      interval: "1 second",
      startPeriod: "60 seconds",
      startInterval: "250 millis",
      retries: 30,
    },
    // No restart policy: `pnpm dev` starts it (`container.ts`), and a stopped stage stays stopped.
    start: true,
  })

  const url = Output.all(container.ports, password.text).pipe(
    Output.map(([ports, secret]) =>
      Redacted.make(
        `postgres://${postgresUser}:${Redacted.value(secret)}@127.0.0.1:${ports["5432/tcp"]}/${appDatabase}`,
      ),
    ),
  )

  return { container: container.name, url }
}).pipe(Namespace.push("Postgres"))
