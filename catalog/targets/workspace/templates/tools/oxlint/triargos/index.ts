import { eslintCompatPlugin } from "@oxlint/plugins"
import { noCommentBanners } from "./no-comment-banners.ts"
import { noIgnoredMapError } from "./no-ignored-map-error.ts"
import { noUnnecessaryFail } from "./no-unnecessary-fail.ts"

/** Rules that hold in any app: they name no package, path or design system. */
export default eslintCompatPlugin({
  meta: { name: "triargos" },
  rules: {
    "no-comment-banners": noCommentBanners,
    "no-ignored-map-error": noIgnoredMapError,
    "no-unnecessary-fail": noUnnecessaryFail,
  },
})
