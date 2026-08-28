# Radiance — standalone project plan

## Status

Concept draft. This document defines a standalone portfolio project and does not authorize implementation or deployment.

## Product

Radiance is an interactive portrait of the inhabited world after dark. It begins as a mapless globe whose form is visible only through observed nighttime light and city stars. At the visitor's command, those same cities detach from the globe and reorganize into a navigable nebula where brightness, scale, density, and growth can be explored without geographic borders.

The central transformation is:

```text
city lights imply Earth
        ↓ disperse
the same cities become a constellation
        ↓ compare
two cities become matched star systems
```

Radiance should feel cinematic without requiring interaction and analytical without becoming a dashboard.

## Product principles

1. **The data draws the world.** No land fill, ocean fill, country border, road, or conventional basemap is visible in the primary experience.
2. **Every star remains a real city.** The globe and nebula render the same city objects, with persistent identity through every transition.
3. **Time is ambient, not dominant.** Annual change is available and can play continuously, but the interface is not organized around a large timeline.
4. **Observed light is not electricity output.** The product describes satellite-observed nighttime radiance and carefully framed proxies, never direct city energy consumption.
5. **The nebula is aesthetic but deterministic.** It may feel chaotic, but cities return to stable positions and retain discoverable structure.
6. **No runtime data service.** Raw satellite processing, city joins, layout generation, and validation happen offline. The published experience is static.

## Primary experience

### 1. Earth mode

The opening scene is a black, slowly rotating sphere. A sparse nighttime-radiance texture and interactive city lights are the only features revealing its form.

- No conventional geographic layer is loaded.
- The radiance field preserves the complete quality-filtered web of persistent light: major cities, small towns, rural settlements, peri-urban development, and illuminated corridors.
- Interactive city stars sit above the field and respond to hover, search, and selection.
- Labels appear only for hovered, selected, or searched cities.
- Drag rotates the sphere; wheel or pinch changes distance.
- A subtle reset control returns to the opening camera.

The sphere should remain recognizable even if all city labels and interface panels are hidden.

### 2. Nebula mode

A single Disperse control triggers the signature transition:

1. globe rotation eases to a stop;
2. the camera pulls back;
3. the continuous radiance texture dims;
4. city stars lift from the sphere with a small deterministic stagger;
5. the globe disappears;
6. stars settle into their constellation coordinates;
7. free orbit, pan, zoom, search, and selection remain available.

Nebula positions are precomputed offline. Runtime physics should not determine the layout.

The preferred first layout uses a stable combination of:

- radial distance informed by population or total radiance;
- broad angular neighborhoods informed by region;
- depth informed by density or radiance per person;
- seeded jitter and collision relaxation for the loose, organic appearance.

This retains a sense of discovery without making the arrangement arbitrary. A later similarity layout could use population, radiance, density, built-up area, and growth to place cities with comparable profiles near one another.

### 3. Compare mode

Selecting a city pins it. Selecting a second city pulls both into a common foreground plane while the wider nebula recedes.

The two stars must use the same visual scale. Their comparison can expose:

- total observed radiance;
- mean radiance within the city footprint;
- illuminated footprint;
- population;
- built-up area;
- density;
- radiance per person;
- recent population and radiance change.

The comparison should be predominantly visual: two large star systems with small orbital rings or marks for population, spatial extent, and change. Compact definitions and exact values may sit beneath them. Closing the comparison returns both cities to their prior positions.

## Time model

Radiance does not need time to justify the core experience, but the available data can add a valuable living layer.

### Default behavior

- Open on the latest complete year.
- The globe rotates slowly, but the year does not advance until the visitor presses Play or an optional idle showcase begins.
- A compact year readout and small play/pause control are available without dominating the composition.
- Direct selection, dragging, comparison, or search pauses annual playback.

### During playback

- Adjacent annual radiance textures crossfade.
- Each city star's core, glow, halo, and selected metrics interpolate to the next year.
- Nebula coordinates remain fixed so visitors do not lose spatial memory.
- In a population lens, star size may change while position remains stable.
- The final year fades back to the first year rather than making stars visibly fly across the nebula.

### Initial temporal scope

Use NASA's official annual Black Marble composites from 2012 through the latest complete calendar year. Do not combine older DMSP imagery into the first release because cross-sensor calibration would introduce a methodological seam.

UN/GHSL population, land area, built-up area, and density can support a separate long-run Growth lens from 1975 to 2050. Historical estimates and projections must be visually distinguished, and modeled population must never be presented as observed light.

## Visual encodings

### Earth texture

- Pixel brightness: quality-filtered nighttime radiance on a logarithmic or asinh display scale.
- Color: near-white luminous cores with restrained cool and warm chromatic variation.
- Background: true black or near-black without decorative stars competing with city data.
- Bloom: applied sparingly in the shader so dense regions do not become solid white continents.

### City stars

- Glow radius: total radiance.
- Solid core: mean radiance.
- Point scale: population.
- Halo extent: illuminated or built-up footprint.
- Optional hue: region, growth class, density class, or active comparison state.
- Pulse: measured annual change, used only in a dedicated change lens.

All metric mappings must have visible legends and stable scales. Very bright cities should use logarithmic scaling rather than percentile clipping that hides the real maximum.

## Data sources

### NASA Black Marble VNP46A4 — primary source

- Official yearly global nighttime-light composites beginning in 2012.
- Approximately 500 m pixels.
- Corrected for lunar illumination and atmospheric effects.
- Includes observation and quality flags.
- Role: primary source for globe textures and city-level annual radiance measures.

Source: [NASA Black Marble VNP46A4](https://ladsweb.modaps.eosdis.nasa.gov/missions-and-measurements/products/VNP46A4/)

### NASA Black Marble VNP46A2 — optional detailed source

- Daily global nighttime light from January 19, 2012 onward.
- Approximately 500 m pixels with moonlight, atmospheric, terrain, and stray-light correction.
- Includes corrected, gap-filled, and quality-control bands.
- Role: validation, custom composites, or a later short-duration event mode; processing the complete daily archive is not required for the initial project.

Source: [NASA Black Marble VNP46A2](https://ladsweb.modaps.eosdis.nasa.gov/missions-and-measurements/products/VNP46A2)

### GHS-WUP 2025 urban centres and UN World Urbanization Prospects 2025

- More than 12,000 urban settlements with stable identifiers.
- City centroids and multitemporal boundaries.
- Population, land area, built-up area, and density over historical and projected epochs.
- Role: city identity, geometry, population measures, and radiance aggregation footprints.

Sources: [UN World Urbanization Prospects downloads](https://population.un.org/wup/downloads?tab=Cities) and [GHS-WUP technical specification](https://human-settlement.emergency.copernicus.eu/documents/GHSL_WUPProjections_R2025.pdf)

### Optional later source: Light Every Night

The World Bank archive exposes VIIRS imagery from 2012–2020 and older DMSP-OLS imagery from 1992–2013. It may support a later historical mode, but only after explicit inter-sensor calibration and validation.

Source: [World Bank Light Every Night](https://registry.opendata.aws/wb-light-every-night/)

## Metric definitions and caveats

- **Radiance** is satellite-observed nocturnal visible and near-infrared light, not electricity production or consumption.
- **Total radiance** is an aggregation over a stated city footprint and is sensitive to footprint size.
- **Mean radiance** describes the average illuminated intensity within that footprint.
- **Radiance per person** combines two separate sources and remains a derived indicator, not a measure of household electricity use.
- Satellite lights preferentially capture outdoor and public lighting and can miss off-grid or low-light electricity use.
- Fires, gas flares, boats, aurora, clouds, snow, and stray light require masking or quality filtering.
- Changes in city boundaries can alter total radiance even if the underlying lights do not change.

For longitudinal comparisons, publish both:

1. fixed-footprint radiance using a stable reference boundary; and
2. evolving illuminated footprint or contemporaneous-boundary radiance.

The interface should explain which measure is active.

## Offline data pipeline

```text
NASA Black Marble annual composite tiles
        ↓ quality mask, mosaic, and validation
quality-controlled annual global radiance rasters
        ↓ reproject and colorize
desktop/mobile globe textures

GHS-WUP city identities and footprints
        + annual radiance rasters
        ↓ zonal aggregation and population joins
compact city-year metrics
        ↓ validation and layout generation
static manifests, partitions, and nebula coordinates
```

The build should:

- preserve NASA quality flags in the audit process;
- preserve rural and small-settlement light in the globe texture while removing transient contamination;
- separately classify persistent non-settlement sources such as gas flares rather than treating all light outside formal city boundaries as noise;
- use the official yearly composite for the initial release; generate a custom robust composite from daily data only if validation reveals a concrete need;
- calculate fixed-footprint and evolving-footprint metrics separately;
- precompute deterministic nebula coordinates;
- validate missing years, invalid coordinates, negative values, and implausible annual jumps;
- produce a human-readable build report.

## Browser asset contract

Suggested deployable structure:

```text
public/data/radiance/
  manifest.json
  cities.json
  layouts/
    nebula.json
  years/
    2012.json
    ...
  textures/
    2012-2048.webp
    2012-4096.webp
    ...
```

The manifest should describe source releases, available years, provisional years, metric units, texture dimensions, layout version, quality rules, and URL patterns.

## Rendering architecture

Preferred composition:

- static Next.js and strict TypeScript;
- Three.js or focused lower-level WebGL rendering rather than a full basemap library;
- one textured sphere for the Earth radiance field;
- one instanced point/billboard draw for all city stars;
- a vertex-shader mix between geographic and nebula coordinates;
- GPU-based glow and selection effects;
- DOM overlays only for controls, accessibility, labels, and comparison text.

Twelve thousand instanced points are modest for WebGL. The expensive work is source processing, not browser drawing. Runtime force simulation, one DOM node per city, and loading the full temporal archive at startup are prohibited.

## Performance and loading contract

- Load the application shell, city metadata, current-year city metrics, and one appropriately sized texture at startup.
- Prefetch only the adjacent year after the first frame is interactive.
- Use a 2,048-pixel globe texture for mobile and lower-memory devices.
- Load a 4,096-pixel texture only on capable desktop devices and only after the first render.
- Treat the globe as a global-to-continental experience rather than a street-level imagery viewer. Interactive city stars remain crisp beyond the texture's useful zoom.
- If later visual testing requires deeper regional zoom, add a small static light-only tile pyramid instead of increasing every full-globe texture to an excessive resolution.
- Partition annual city metrics rather than publishing one monolithic time-series payload.
- Keep each published file far below 25 MiB.
- Target an initial visual payload under approximately 6 MB and an initial compressed script/data payload under approximately 2 MB.
- Target an annual texture below approximately 2 MB at mobile resolution and below approximately 6 MB at desktop resolution, subject to visual tests.
- Pause or step animation when the document is hidden.
- Respect reduced motion by replacing the dispersal flight with a short dissolve and coordinate transition.

## Static deployment feasibility

Radiance is suitable for the same backend-free architecture as the existing portfolio.

An annual first release would likely contain tens of textures and data partitions, not thousands. Cloudflare Pages currently allows 20,000 files on the Free plan and a maximum of 25 MiB per asset; the proposed asset contract sits comfortably beneath both limits. Static assets are distributed through Cloudflare's cache automatically.

R2 is not required for the first release. It is an escape hatch only if later daily/monthly archives or very high-resolution textures make the static project unnecessarily large.

Sources: [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/) and [Cloudflare Pages serving and caching](https://developers.cloudflare.com/pages/configuration/serving-pages/)

## Accessibility and fallbacks

- Every interactive city must be reachable through search and keyboard-accessible result lists, even though the WebGL points themselves are not practical tab stops.
- The selected and compared cities must have complete textual readouts.
- Reduced motion disables continuous rotation and replaces long star flights with short transitions.
- A static fallback image and functional city search remain available if WebGL fails.
- Glow and color cannot be the sole carriers of selected or comparison state.

## Non-goals for the first release

- Real-time city electricity monitoring.
- Daily outage detection.
- A conventional political map mode.
- Historical DMSP/VIIRS calibration before the core experience is approved.
- Runtime satellite APIs, databases, user accounts, or server-side analytics queries.
- A fully physical galaxy simulation.
- Guided discovery tours or editorial story sequences; exploration should emerge from direct manipulation, comparison, and data lenses.

## Milestones

### Prototype 1 — visual proof

- One high-quality global annual radiance texture.
- A representative subset of city stars.
- Globe rotation and Earth-to-nebula transition.
- Seeded nebula layout.
- Desktop and mobile performance measurements.

### Prototype 2 — data proof

- Complete city registry and one annual metric partition.
- Verified city radiance aggregation for a diverse test set.
- Search, selection, and two-city comparison.
- Definitions and source notes.

### Draft 1 — temporal experience

- Annual partitions from 2012 through the latest complete year.
- Crossfaded globe textures and interpolated city glow.
- Compact time controls in Earth and Nebula modes.
- Reduced-motion behavior.

### Draft 2 — production polish

- Responsive visual system and concise, self-explanatory controls.
- Stable URL state for mode, year, and selected cities.
- Asset budgets, tests, lint, static build, and visual QA.
- Final methodology and accessibility review.

## Decisions to make before implementation

1. Whether the opening year is fixed to the latest complete year or begins in a curated showcase.
2. Whether the initial radiance composite is annual mean, annual median, or a more specialized stable-lights estimator.
3. Whether the nebula's primary structure follows region, similarity, or a hybrid.
4. Whether hue carries region consistently or changes with the active lens.
5. Whether Growth is included in the first release or follows the core Light experience.
