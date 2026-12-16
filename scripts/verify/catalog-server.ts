import { NodeHttpServer } from "@effect/platform-node"
import { Effect, FileSystem } from "effect"
import { HttpServer, HttpServerResponse } from "effect/http"
import { createServer } from "node:http"

/**
 * Serves the catalog document on a free loopback port until the scope closes.
 * The CLI loads catalogs only from https or loopback http URLs, never from a file.
 */
export const serveCatalog = Effect.fn("serveCatalog")(function* (documentPath: string) {
  const fs = yield* FileSystem.FileSystem
  const document = yield* fs.readFileString(documentPath)
  const server = yield* NodeHttpServer.make(createServer, { port: 0, host: "127.0.0.1" })
  yield* server.serve(Effect.succeed(HttpServerResponse.text(document, { contentType: "application/json" })))
  return `${HttpServer.formatAddress(server.address)}/catalog.json`
})
