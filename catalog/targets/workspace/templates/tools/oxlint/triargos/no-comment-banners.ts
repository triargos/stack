import { defineRule } from "@oxlint/plugins"
import type { Comment, Range } from "@oxlint/plugins"

/** A comment that is nothing but a rule of repeated punctuation: `// =====`. */
const railOnly = /^\s*[=*~#_-]{5,}\s*$/

/** A label fenced by rules on both sides: `// ==== Mock Layers ====`. */
const fencedLabel = /^\s*[=*~#_-]{3,}\s*(.*?)\s*[=*~#_-]{3,}\s*$/

/**
 * Text inside a banner survives when it states something the code cannot: a
 * parenthetical, an em-dash clause, or a full sentence. `// --- Hook ---` is a
 * banner; `// --- Static class names (avoid cn() per item) ---` is a reason.
 */
const carriesReason = (text: string) => /[(—:]/.test(text) || text.trim().split(/\s+/).length > 6

const noCommentBanners = defineRule({
  meta: {
    type: "suggestion" as const,
    fixable: "code" as const,
    messages: {
      banner:
        "Comment banner. `{{label}}` restates what the code below already declares — delete it. If the section needs a name, the file is doing too much; split it.",
      rails:
        "Comment banner rules. Punctuation is decoration, not information — drop the rules, keep the text.",
      rail: "Comment banner. A rule of punctuation is decoration, not information — delete it.",
    },
  },
  createOnce(context) {
    return {
      Program(program) {
        const source = context.sourceCode.text
        const kill = (comments: Array<Comment>, messageId: string, label: string) =>
          context.report({
            node: comments[0]!,
            messageId,
            data: { label },
            fix: (fixer) => comments.map((comment) => fixer.removeRange(lineRange(source, comment))),
          })

        for (const block of groupAdjacent(source, program.comments)) {
          const first = block[0]!
          const last = block[block.length - 1]!

          if (block.length >= 2 && railOnly.test(first.value) && railOnly.test(last.value)) {
            const body = block.slice(1, -1)
            const label = body.map((comment) => comment.value.trim()).join(" ")
            // Rails around prose lose only the rails; rails around a label lose everything.
            if (body.some((comment) => carriesReason(comment.value))) {
              kill([first, last], "rails", label)
            } else {
              kill(block, "banner", label)
            }
            continue
          }

          for (const comment of block) {
            if (railOnly.test(comment.value)) {
              kill([comment], "rail", comment.value.trim())
              continue
            }
            const inline = fencedLabel.exec(comment.value)
            if (inline !== null && !carriesReason(inline[1]!)) {
              kill([comment], "banner", inline[1]!)
            }
          }
        }
      },
    }
  },
})

const groupAdjacent = (source: string, comments: Array<Comment>): Array<Array<Comment>> => {
  const groups: Array<Array<Comment>> = []
  let run: Array<Comment> = []
  for (const comment of comments) {
    if (comment.type !== "Line") {
      if (run.length > 0) groups.push(run)
      run = []
      continue
    }
    const previous = run[run.length - 1]
    const between = previous === undefined ? null : source.slice(previous.range[1], comment.range[0])
    if (between !== null && /^[ \t]*\r?\n[ \t]*$/.test(between)) {
      run.push(comment)
    } else {
      if (run.length > 0) groups.push(run)
      run = [comment]
    }
  }
  if (run.length > 0) groups.push(run)
  return groups
}

/**
 * Widens a comment's range to the whole physical line, so removing it does not
 * leave behind the indentation and a blank line. A trailing comment
 * (`const x = 1; // ---`) keeps its line and loses only the comment.
 */
const lineRange = (source: string, comment: Comment): Range => {
  const [start, end] = comment.range
  let from = start
  while (from > 0 && (source[from - 1] === " " || source[from - 1] === "\t")) from -= 1
  if (from > 0 && source[from - 1] !== "\n") return [start, end]
  let to = end
  if (source[to] === "\r") to += 1
  if (source[to] === "\n") to += 1
  return [from, to]
}

export { noCommentBanners }
