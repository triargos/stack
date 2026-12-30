import { HttpStaticServer } from "effect/http"

export const WebLayer = HttpStaticServer.layer({
  root: `${import.meta.dirname}/../../web/dist`,
  spa: true,
  // Browsers ask again each time (304 when unchanged), so a deploy never leaves an old `index.html` behind.
  cacheControl: "no-cache",
})
