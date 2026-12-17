#!/usr/bin/env bash
# The lint behind the agent hooks. Claude Code calls it from `.claude/settings.json`, Pi from `.pi/extensions/lint.ts`.
#   format <file>      after every edit: formats the file and nothing else, so a half-done edit is left alone;
#                      prints `formatted` when that changed the file
#   changed            before the agent stops: fixes what it can in every file the branch changed, prints what's left, exits 1
#   claude after-edit  Claude's PostToolUse: `format` on the edited file, never blocks
#   claude stop        Claude's Stop: `changed`, failing with exit 2 so Claude reads the report and keeps going; once only
#                      (`stop_hook_active`), so an error the agent can't fix doesn't hold it forever
set -euo pipefail
# A relative path is the caller's, so it's resolved before moving to the repository root.
[ "${1:-}" = format ] && file="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../.."
[ -x node_modules/.bin/vp ] || exit 0 # not installed yet: nothing to run

# A field of the JSON Claude Code sends on stdin.
field() { node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{const v=process.argv[1].split(".").reduce((o,k)=>o?.[k],JSON.parse(s));process.stdout.write(v===undefined?"":String(v))})' "$1"; }

# Where the branch started: its merge base with origin/main, else the last commit, else (no commit yet) the empty tree.
branch_base() {
  git merge-base HEAD origin/main 2>/dev/null || git rev-parse --verify --quiet HEAD || git hash-object -t tree /dev/null
}

case "${1:-} ${2:-}" in
  format\ *)
    before=$(cksum <"$file")
    node_modules/.bin/vp fmt "$file" >/dev/null 2>&1 || true
    [ "$(cksum <"$file")" = "$before" ] || echo formatted
    ;;
  "changed ")
    git rev-parse --git-dir >/dev/null 2>&1 || exit 0 # not a git repository: nothing counts as changed
    base=$(branch_base)
    files=()
    while IFS= read -r changed; do
      [ -f "$changed" ] && files+=("$changed")
    done < <({
      git diff --name-only --diff-filter=d "$base"
      git ls-files --others --exclude-standard
    } | grep -E '\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json|jsonc)$' | sort -u)
    [ ${#files[@]} -eq 0 ] && exit 0
    if ! report=$(node_modules/.bin/effect-tsgo vp check --fix "${files[@]}" 2>&1); then
      # Claude Code cuts hook output at 10,000 characters; the end holds the summary. Timings are dropped, so the same
      # errors give the same report (Pi's extension settles on a repeated one).
      printf 'Format and lint (`effect-tsgo vp check`) of the files this branch changed still fail:\n\n%s\n' \
        "$(printf '%s\n' "$report" | grep -v '^note: You are running' | sed -E 's/ \([0-9.]+m?s(, [0-9]+ threads)?\)//' | tail -c 9000)"
      exit 1
    fi
    ;;
  "claude after-edit")
    edited=$(field tool_input.file_path)
    [ -f "$edited" ] && bash "$here/lint.sh" format "$edited" >/dev/null
    exit 0
    ;;
  "claude stop")
    [ "$(field stop_hook_active)" = "true" ] && exit 0
    bash "$here/lint.sh" changed >&2 || exit 2
    ;;
  *)
    echo "usage: lint.sh format <file> | changed | claude after-edit | claude stop" >&2
    exit 64
    ;;
esac
