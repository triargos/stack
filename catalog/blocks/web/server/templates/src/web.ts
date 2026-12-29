import { HttpStaticServer } from "effect/http"

/** The web app, as `pnpm build` left it: a page's URL answers `index.html`, and the page's router takes it from there. */
export const WebLayer = HttpStaticServer.layer({
  root: `${import.meta.dirname}/../../web/dist`,
  spa: true,
  // Browsers ask again each time (304 when unchanged), so a deploy never leaves an old `index.html` behind.
  cacheControl: "no-cache",
})
