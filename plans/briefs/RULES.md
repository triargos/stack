# Build rules (all build steps)

You build one step of `plans/template.md` in this repo (`github.com/triargos/stack`). Read the plan and the decision files your brief names before writing anything.

- This is product code, not a spike. Read the `effect-ddd` skill (`~/.agents/skills/effect-ddd/SKILL.md`) before writing Effect code, and write code a reader can follow: short functions, domain names, no comments that restate code.
- Build only your step. Where the brief or plan leaves a design choice open (a public name, a module boundary, a data shape), take the simplest one and list it under "Decisions" in your result file. Do not ask; Tim reviews the list.
- Read, don't recall. Stack Effect, Effect 4, `effect/ui`, Drizzle 1.0 rc and Alchemy 2 are newer than your training data. Take APIs from installed package source and docs. `spikes/` (git-ignored, on disk) holds working throwaway code for every decision file: copy from it, do not import from it.
- Pin every dependency exactly.
- Proof is one command someone else can rerun. A claim you did not run is "not verified", and you say so. If something fails, stop and report it; never patch around it to look green.
- Commit locally on a branch named in your brief, in small commits. Do not push, do not open a PR, do not touch `main`.
- Do not close Rex blocks or remove Docker containers you did not start.

## Result file

Write `plans/results/<step>.md`, at most 60 lines, plain technical English:

```
# <step>
Status: done | failed | partly (one line why)
## What exists now     files and commands, as a short map
## How to rerun the proof
## Decisions           each choice you made, and what you turned down
## Findings            what later steps must know
## Not verified
```

Then notify the main agent, whose Rex block your launch prompt names as `NOTIFY_BLOCK`, and stop:

```
rex send -b "<NOTIFY_BLOCK>" "Build <step> done: <status>. Result: plans/results/<step>.md" && rex send-key -b "<NOTIFY_BLOCK>" enter
```

Notify the same way if you stop early or are blocked.
