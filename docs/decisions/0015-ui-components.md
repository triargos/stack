# 0015 ui components
Status: adopted, until our own design system is ready

## What it is
`web/:ui` sets the web app up for [shadcn-effect](https://www.shadcn-effect.com): Tailwind 4, the theme, `components.json`, and the six components the notes and login pages use. `ui:add` in `apps/web` runs the shadcn CLI for the rest. The components are source files on `effect/ui/kit`, with no React.

## Why a block of its own
- An app without it has no Tailwind, and our design system can become a block beside it. Pages import from `components/ui/`, so that is where a swap happens.
- The first components are copied into the catalog as the CLI wrote them on 2026-12-29, so `create` works without the registry. Only `ui:add` needs it.

## What it changes in the web app
- `web` ships an empty `src/style.css`, linked from `index.html`; the block replaces it, and `tsconfig.json`.
- The components import each other as `@/lib/utils`, without a file extension. That needs `moduleResolution: "bundler"` and the `@/*` path, in `apps/web` only.
- They break our lint rules, so lint and format skip exactly those files, and the Effect diagnostics of `apps/web` come from `pnpm lint` alone.

## Our look
The last rules of `src/style.css` hold it: the frame every page shares (`main`), the page title, and filled buttons as tall as inputs. Text is a soft black in 14px, titles are medium instead of bold, and lines are barely visible. Small, hard-edged shadows make buttons, fields and badges feel tactile. All movement is in `src/motion.css`, off for who asks for reduced motion; it uses the view transitions of `effect/ui` and plain CSS, no library. Red text is darker than shadcn's, for a contrast of 4.5:1. The borders of inputs and the focus ring keep shadcn's light colors, below the 3:1 of WCAG 2.2 AA: the look is meant to be delicate. For the same reason buttons stay 32px on touch screens, with an invisible tap area of 40px. The components stay as the CLI wrote them: when it finds an edited one it asks before it overwrites, and without a terminal it ends there, with the remaining components missing.

## What it costs
- shadcn-effect is unofficial and new: its first release was in December 2026.
- `shadcn` is a dev dependency with about 200 packages behind it, for the CLI and for `shadcn/tailwind.css`.
- `ui:add` turns the exact `effect` version in `apps/web/package.json` into a range. pnpm still installs one version.
- Dark mode is in the theme, but nothing sets the `dark` class yet.
- On `effect` 4.2.2, `calendar` does not typecheck, nor does `date-picker`, which needs it: `calendar` passes an `unavailable` option the kit does not have yet. The other components do (checked on 2026-12-29).
