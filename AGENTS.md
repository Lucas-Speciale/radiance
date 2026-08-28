<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Radiance repository guide

## Project shape

- Stack: Next.js, React, TypeScript, Cloudflare Pages, Vitest
- Runtime: statically exported browser experience; no application database or runtime data API
- Local preview: `http://localhost:4317`
- Hosting: Cloudflare Pages project `radiance`

Read `README.md` for the product, architecture, and data overview. `PROJECT_PLAN.md` and `DATA_AUDIT.md` preserve the experience plan and source investigation.

## Commands

```bash
pnpm dev
pnpm test
pnpm lint
pnpm build
```

Run all three validation commands before handoff. The production build is written to ignored `out/`.

## Data rules

- Never commit the large contents of `data/raw/`, `data/interim/`, or `data/processed/`.
- `public/data/radiance/` contains validated, deployable derivatives and is intentionally tracked.
- Do not regenerate public assets for ordinary interface work.
- When a data change is requested, run `pnpm data:build` and review every generated-asset diff.
- Preserve source filenames and provenance records in `data/SOURCE_MANIFEST.json`.
- Keep brightness and colour language comparative; neither metric is electricity use, wealth, or quality of life.

## Interaction invariants

- Earth and Constellation are two placements of the same city-light field.
- Mode transitions should preserve continuity: avoid abrupt globe opacity changes, spins, or camera jumps.
- Constellation drift must remain subtle, deterministic, and free from apparent direction changes caused by large oscillations.
- Search, city focus, pointer, touch, keyboard, and reduced-motion behavior must work in both modes.
- Preserve the mapless presentation: political borders and conventional basemap geometry are intentionally absent.

## Architecture

- Extend `app/RadianceExplorer.tsx` and focused helpers rather than adding parallel renderers.
- Keep non-visual calculations in `lib/` and cover them with Vitest.
- Preserve the static Next.js export unless a requested feature genuinely requires a server runtime.
- Remove superseded styles, types, state, and copy in the same change that replaces them.
- Keep the app backend-free unless a requested feature genuinely requires a binding.

## Deployment

`.github/workflows/deploy.yml` validates tests, lint, and the production build, then deploys `out/` to the Cloudflare Pages project `radiance`. The production hostname is `radiance.lucasspeciale.com`. Do not create another hosting target or substitute a platform-generated hostname for the public URL.
