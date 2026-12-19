import { Console, Context, Effect, Exit, FileSystem, Layer, Path } from "effect"

export class VerifyRun extends Context.Service<
  VerifyRun,
  {
    readonly directory: string
    readonly catalogUrl: string
    readonly logPath: string
    readonly log: (text: string) => Effect.Effect<void>
  }
>()("verify/VerifyRun") {
  /**
   * The run's temp folder, with its generated apps and log. It is removed when the run passes: one run fills
   * gigabytes. A failed or interrupted run keeps it, for the log and the apps.
   */
  static readonly layer = (catalogUrl: string) =>
    Layer.effect(
      VerifyRun,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const directory = yield* Effect.acquireRelease(
          fs.makeTempDirectory({ prefix: "stack-verify-" }),
          (directory, exit) =>
            Exit.isSuccess(exit)
              ? fs.remove(directory, { recursive: true }).pipe(Effect.orDie)
              : Console.log(`kept ${directory}`),
        )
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
