# Radiance

Radiance is an interactive portrait of Earth after dark. A mapless globe built from observed nighttime light can release into an explorable constellation, while more than 12,000 urban centres remain searchable across both views.

![Radiance, an interactive globe and constellation of Earth's nighttime light](public/radiance-share.svg)

## What it demonstrates

- A continuous transition between geographic and abstract views of one light field
- A WebGL globe formed by observed radiance rather than borders or basemap geometry
- Search and focus behavior shared across more than 12,000 urban centres
- Deterministic constellation placement, ambient motion, and camera transitions
- Adaptive 4K and 8K textures with compact static city data
- A reproducible offline pipeline from NASA Black Marble and GHSL source material

## Local development

Requires Node.js 22.13+ and pnpm 11.19.0.

```bash
pnpm install
pnpm dev
```

Open [http://localhost:4317](http://localhost:4317). Before handing off a change, run:

```bash
pnpm test
pnpm lint
pnpm build
```

## Architecture

Radiance uses Next.js, React, Vinext, and a canvas/WebGL renderer. The deployed experience has no application database or runtime data API: the browser loads immutable textures and city records from `public/data/radiance/`, while the Cloudflare Worker serves the compiled app and image route.

```text
NASA radiance + GHSL urban centres
                 ↓ offline build
       Textures + compact city JSON
                 ↓ static assets
      React + WebGL browser experience
```

The 4K texture is the baseline asset. Capable devices can promote to the 8K texture for deeper zoom. The scientific source grids, raw archives, and processing intermediates are intentionally ignored; only browser-ready derivatives are part of the public repository.

## Data build

Rebuild the deployable city catalogue and textures with:

```bash
pnpm data:build
```

The build expects the local GHSL inventory and processed NASA arrays documented in [`data/README.md`](data/README.md). Source filenames, checksums, versions, and retrieval details are recorded in [`data/SOURCE_MANIFEST.json`](data/SOURCE_MANIFEST.json). The retained global grid is approximately 4.9 km per pixel at the equator, derived from NASA's nominal 500 m product.

## Interpretation and limitations

- Brightness is a locally background-corrected comparative radiance index, not electrical output.
- The colour scale compares observed radiance footprint with population; it does not measure energy use, wealth, or quality of life.
- Annual composites can include atmospheric, snow, gap-fill, and observation-coverage effects.
- City footprints and names follow the source datasets and do not imply a position on boundaries or political status.

See [`DATA_AUDIT.md`](DATA_AUDIT.md) for source coverage and methodological limitations.

## Data and attribution

- Nighttime light: [NASA Black Marble VNP46A4 Collection 2](https://www.earthdata.nasa.gov/data/catalog/lpcloud-vnp46a4-002)
- Urban centres and population: [GHSL Urban Centre Database / World Urbanization Prospects 2025](https://human-settlement.emergency.copernicus.eu/ghs_wup2025.php)
- Population reference: [UN World Urbanization Prospects 2025](https://population.un.org/wup/)

See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for attribution, licenses, and transformation details.

## Repository guide

```text
app/                            Application UI and renderer
lib/                            Focused, tested calculation helpers
tests/                          Vitest unit tests
scripts/build_radiance_data.py  Offline browser-asset build
data/                           Provenance, pipeline, and ignored source workspace
public/data/radiance/           Deployable generated assets
worker/                         Cloudflare Worker entry point
build/                          OpenAI Sites packaging plugin
.github/workflows/              Pull-request and main-branch validation
AGENTS.md                       Maintainer and agent instructions
```

## Deployment

The repository retains `.openai/hosting.json`, the Sites packaging plugin, and a Cloudflare-compatible Worker build. GitHub Actions validates tests, lint, and production compilation; publishing is intentionally separate until a production project and domain are selected.

## Source availability

This repository is published as portfolio source, not as an open-source project. Original code and visual design are copyright Lucas Speciale and are provided under the terms in [`LICENSE`](LICENSE). Third-party data and dependencies retain their respective licenses.
