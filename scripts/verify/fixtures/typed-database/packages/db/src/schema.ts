import { defineRelations } from "drizzle-orm"
import { authorTable } from "./author-table.ts"
import { noteTable } from "./note-table.ts"
import { postTable } from "./post-table.ts"

export const relations = defineRelations({ note: noteTable, author: authorTable, post: postTable }, (r) => ({
  author: { posts: r.many.post({ from: r.author.id, to: r.post.authorId }) },
}))
