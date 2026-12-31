import { Array, Effect, HashMap, Layer, Option, Ref, Schema } from "effect"
import { type LoginProcess, LoginProcessRepository, SessionCreated } from "../src/login-process.ts"

const isOver = ({ steps }: LoginProcess) => Array.some(steps, Schema.is(SessionCreated))

export const MemoryLoginProcessRepositoryLayer = Layer.effect(
  LoginProcessRepository,
  Effect.gen(function* () {
    const loginProcesses = yield* Ref.make(HashMap.empty<string, LoginProcess>())

    return LoginProcessRepository.of({
      createLoginProcess: (loginProcess) =>
        Ref.update(loginProcesses, HashMap.set(loginProcess.id, loginProcess)),
      findLoginProcess: (loginProcessId) => Effect.map(Ref.get(loginProcesses), HashMap.get(loginProcessId)),
      appendLoginStep: (loginProcessId, step) =>
        Ref.modify(loginProcesses, (all) => {
          const appended = HashMap.get(all, loginProcessId).pipe(
            Option.filter((loginProcess) => !isOver(loginProcess)),
            Option.map((loginProcess) => ({ ...loginProcess, steps: [...loginProcess.steps, step] })),
          )

          return [
            appended,
            Option.match(appended, {
              onNone: () => all,
              onSome: (loginProcess) => HashMap.set(all, loginProcessId, loginProcess),
            }),
          ]
        }),
    })
  }),
)
