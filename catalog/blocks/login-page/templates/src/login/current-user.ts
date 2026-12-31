import { CurrentUserView } from "@repo/contract/session"
import { Schema } from "effect"
import { Component } from "effect/ui"

/** Who is logged in, for every page: `reads: { user: CurrentUser }`. */
export const CurrentUser = Component.define({
  name: "CurrentUser",
  props: Schema.Struct({ user: CurrentUserView }),
  model: Schema.Null,
  message: Schema.Never,
  shares: ({ props }) => props.user,
}).make({ init: () => null, update: ($) => $.model })
