import { Context, Effect, FileSystem, Layer, Path } from "effect"

/** One verify run: a fresh temp directory that holds every generated app and the command log. */
export class VerifyRun extends Context.Service<
  VerifyRun,
  {
    readonly directory: string
    readonly catalogUrl: string
    readonly logPath: string
    readonly log: (text: string) => Effect.Effect<void>
  }
>()("verify/VerifyRun") {
  static readonly layer = (catalogUrl: string) =>
    Layer.effect(
      VerifyRun,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const directory = yield* fs.makeTempDirectory({ prefix: "stack-verify-" })
        const logPath = path.join(directory, "verify.log")
        return VerifyRun.of({
          directory,
          catalogUrl,
          logPath,
          log: (text) => fs.writeFileString(logPath, text, { flag: "a" }).pipe(Effect.orDie),
        })
      }),
    )
}
