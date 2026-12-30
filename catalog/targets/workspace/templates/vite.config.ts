import { presets as effectPresets } from "@effect/tsgo/oxlint-presets"
import { defineConfig } from "vite-plus"

// Every Effect language-service rule is an error; `rules` below turns one off only with a reason.
const everyEffectRuleAsError = Object.fromEntries(
  Object.values(effectPresets)
    .flatMap((preset) => Object.keys(preset.rules ?? {}))
    .map((rule) => [rule, "error" as const]),
)

// What the shadcn CLI writes stays as it wrote it, so that `shadcn add --diff` shows only real changes.
const shadcnFiles = ["apps/web/src/components/ui/**", "apps/web/src/lib/{icon,icons,utils}.ts"]

export default defineConfig({
  lint: {
    // The preset loads the `effecttsgo` plugin, which only `effect-tsgo vp` provides; its rules are re-set below.
    extends: [effectPresets.strict],
    options: {
      typeAware: true,
      // Type errors come from `pnpm typecheck` (`effect-tsgo tsrs -b` in every package).
      typeCheck: false,
      denyWarnings: true,
    },
    categories: {
      correctness: "error",
      suspicious: "error",
    },
    ignorePatterns: [".agents/**", ".claude/**", ".pi/**", "tools/oxlint/**", ...shadcnFiles],
    jsPlugins: [
      { name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
      { name: "anti-slop-effect", specifier: "./tools/oxlint/anti-slop/effect/index.ts" },
      { name: "anti-slop-martinfowler", specifier: "./tools/oxlint/anti-slop/martinfowler/index.ts" },
      { name: "landmines", specifier: "./tools/oxlint/anti-slop/plugins/landmines.ts" },
      { name: "ai-guard", specifier: "./tools/oxlint/anti-slop/plugins/ai-guard.ts" },
      { name: "enfect", specifier: "./tools/oxlint/anti-slop/plugins/enfect.ts" },
      { name: "effect", specifier: "./tools/oxlint/anti-slop/plugins/effect.ts" },
      { name: "boundaries", specifier: "./tools/oxlint/boundaries/index.ts" },
      { name: "triargos", specifier: "./tools/oxlint/triargos/index.ts" },
    ],
    rules: {
      ...everyEffectRuleAsError,
      // For library authors: the contract package exports HttpApi groups, which Effect marks unstable.
      "effecttsgo/api-stability-leak": "off",
      // Most of Effect 4 is marked unstable or experimental; the exact version in package.json is what keeps it stable.
      "effecttsgo/unstable-api-usage": "off",
      "effecttsgo/experimental-api-usage": "off",
      // Asks every exported multi-argument function for a data-last overload (anti-slop turns it off too).
      "effecttsgo/missing-pipeable-signature": "off",
      // The `_tag` already keeps two errors with the same fields apart.
      "effecttsgo/schema-class-missing-brand": "off",
      // boundaries/no-process-env reports the same line, and also destructuring and globalThis.process.
      "effecttsgo/process-env": "off",
      "effecttsgo/process-env-in-effect": "off",

      "oxc/no-accumulating-spread": "error",
      complexity: ["error", { max: 15 }],
      "typescript/no-non-null-assertion": "error",
      eqeqeq: "error",
      curly: "error",
      "prefer-const": "error",
      "no-var": "error",
      "no-self-compare": "error",
      "no-useless-assignment": "error",
      "preserve-caught-error": "error",
      "no-promise-executor-return": "error",
      "no-fallthrough": "error",
      "array-callback-return": "error",
      "no-empty": "error",
      "no-warning-comments": ["error", { terms: ["@nocommit"] }],
      "no-console": "error",
      "typescript/no-explicit-any": "error",
      "typescript/no-unsafe-assignment": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unsafe-member-access": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/no-unsafe-return": "error",
      "typescript/no-unsafe-type-assertion": "error",
      "typescript/switch-exhaustiveness-check": [
        "error",
        { allowDefaultCaseForExhaustiveSwitch: true, considerDefaultExhaustiveForUnions: true },
      ],
      "typescript/no-misused-promises": "error",
      "typescript/return-await": ["error", "error-handling-correctness-only"],

      "anti-slop/max-ternary-depth": ["error", { maxDepth: 2 }],
      "anti-slop/no-array-filter-map": "error",
      "anti-slop/no-chained-type-assertions": "error",
      "anti-slop/no-conditional-spread": "error",
      "anti-slop/no-dev-env-branch": "error",
      "anti-slop/no-disabled-type-assertion-rules": "error",
      "anti-slop/no-instanceof": "error",
      "anti-slop/no-known-value-widening": "error",
      "anti-slop/no-module-mocking": "error",
      "anti-slop/no-object-parameters": "error",
      "anti-slop/no-reduce-accumulator-copy": "error",
      "anti-slop/no-reflect-apply": "error",
      "anti-slop/no-reflect-get": "error",
      "anti-slop/no-reprovide-ambient-service": "error",
      "anti-slop/no-runtime-typeof": "error",
      "anti-slop/no-shape-in-symbol-names": "error",
      "anti-slop/no-unknown-parameters": "error",
      "anti-slop/no-unknown-returns": "error",
      "anti-slop/no-unknown-type-aliases": "error",
      "anti-slop/no-unsafe-dictionary-type": "error",
      "anti-slop/no-widen-then-assert": "error",
      "anti-slop/require-readable-spacing": "error",
      "anti-slop/require-safety-comment-for-type-assertion": "error",

      "landmines/strict-msw": "error",
      "landmines/no-fixed-sleep": "error",
      "landmines/no-unsignaled-poll": "error",
      "landmines/no-flake-masking": "error",

      "ai-guard/no-placeholder-implementation": "error",
      "ai-guard/no-test-env-branch": "error",
      "ai-guard/no-tautological-assertion": "error",
      "ai-guard/no-assertionless-test": "error",
      "ai-guard/no-undeclared-import": "error",
      "ai-guard/no-silent-fallback": "error",

      "anti-slop-effect/no-manual-effect-error-tag": "error",
      "anti-slop-effect/no-manual-tag-comparison": "error",
      "anti-slop-effect/no-manual-tagged-construction": "error",
      "anti-slop-effect/no-manual-tagged-type": "error",
      "anti-slop-effect/no-ordie-in-service-construction": "error",
      "anti-slop-effect/no-service-constructor-imports": "error",
      "anti-slop-effect/no-service-parameters": "error",
      "anti-slop-effect/no-static-effect-service-forwarders": "error",
      "anti-slop-effect/no-test-code-in-src": "error",
      "anti-slop-effect/no-unbounded-retry": "error",
      "anti-slop-effect/prefer-effect-match": "error",
      "anti-slop-effect/prefer-tagged-error-handling": "error",
      "anti-slop-effect/prefer-yield-service": "error",
      "anti-slop-effect/require-cause-when-narrowing": "error",
      "anti-slop-effect/require-operation-span": "error",
      // Asks for `static layer`; a layer is an export of its own, which effecttsgo/no-static-layer-on-service enforces.
      "anti-slop-effect/require-service-make-layer": "off",
      "anti-slop-effect/stream-large-files": "error",
      "anti-slop-effect/throw-in-effect-gen": "error",

      "effect/noAliasTestLayer": "error",
      "effect/noEagerAcquire": "error",
      "effect/noManagedRuntimeInEffect": "error",
      "effect/noPerCallCacheConstruction": "error",
      "effect/noPointFreeLog": "error",
      "effect/noRunCollectOnUnboundedStream": "error",
      "effect/noSilentCatchAll": "error",
      "effect/noUnboundedConcurrency": "error",
      "effect/requireSuppressionReason": "error",
      "effect/requireForceKillAfter": "error",
      "effect/noLocaleCompare": "error",
      "effect/noDynamicImports": "error",

      "enfect/effect-promise-vs-trypromise": "error",
      "enfect/prefer-redacted-config": "error",
      "enfect/avoid-option-getorthrow": "error",
      // boundaries/no-effect-run covers it, plus aliases and runPromiseExit, runSyncExit and runCallback.
      "enfect/effect-run-in-body": "off",
      "enfect/no-cause-in-http-response": "error",
      "enfect/no-effect-ignore-then-as": "error",
      "enfect/avoid-expect-in-if": "error",
      "enfect/yield-in-for-loop": "error",
      "enfect/prefer-duration-constructors": "error",
      "enfect/avoid-mutable-state": "error",
      "enfect/prefer-option-over-null": "error",

      "anti-slop-martinfowler/global-data": "error",
      "anti-slop-martinfowler/long-function": "error",
      "anti-slop-martinfowler/long-parameter-list": "error",
      "anti-slop-martinfowler/loops": "error",
      "anti-slop-martinfowler/mutable-data": "error",
      "anti-slop-martinfowler/mysterious-name": "error",
      "anti-slop-martinfowler/repeated-switches": "error",

      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["drizzle-orm", "drizzle-orm/*", "@repo/db", "@repo/db/*"],
              message:
                "Drizzle and the db package belong in packages/db and the adapters under packages/modules/src/<module>/infrastructure: put the query behind a repository or view port.",
            },
          ],
        },
      ],
      "boundaries/no-process-env": "error",
      "boundaries/no-effect-run": "error",
      "boundaries/no-run-main": "error",

      "triargos/no-comment-banners": "error",
      "triargos/no-ignored-map-error": "error",
      "triargos/no-unnecessary-fail": "error",
    },
    overrides: [
      {
        // Entrypoints are the only places that start a program.
        files: ["apps/*/src/main.ts", "packages/db/src/migrate.ts", "dev/cli.ts"],
        rules: { "boundaries/no-run-main": "off" },
      },
      {
        // Drizzle and the db package: the db package itself and the adapters that query it.
        files: ["packages/db/**", "packages/modules/src/**/infrastructure/**"],
        rules: { "no-restricted-imports": "off" },
      },
      {
        // This file runs in Vite+'s config loader, outside Effect.
        files: ["vite.config.ts"],
        rules: { "effecttsgo/prefer-effect-array": "off", "effecttsgo/prefer-effect-record": "off" },
      },
      {
        // CommonJS files and JS tool configs can only load modules with require().
        files: ["**/*.cjs", "**/*.mjs", "**/*.config.js"],
        rules: { "effect/noDynamicImports": "off" },
      },
      {
        // Untyped files have no types for the type-aware rules to check against.
        files: ["**/*.{js,jsx,mjs,cjs}"],
        rules: {
          "typescript/no-unsafe-argument": "off",
          "typescript/no-unsafe-assignment": "off",
          "typescript/no-unsafe-call": "off",
          "typescript/no-unsafe-member-access": "off",
          "typescript/no-unsafe-return": "off",
        },
      },
    ],
  },
  fmt: {
    semi: false,
    printWidth: 110,
    // The Stack Effect CLI and pnpm write package.json; their key order is kept.
    sortPackageJson: false,
    // The vendored skill stays byte-for-byte as skills-lock.json hashed it.
    ignorePatterns: [
      "pnpm-lock.yaml",
      "tools/oxlint/anti-slop/**",
      ".agents/**",
      "skills-lock.json",
      "apps/web/src/style.css",
      ...shadcnFiles,
    ],
  },
})
