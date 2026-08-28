# Radiance data audit

Verified on 2026-08-20. Sizes below are the current remote archive sizes, not estimates, unless explicitly marked otherwise.

## Recommendation

Radiance has suitable data and can reach the intended visual quality without a backend.

Use NASA Black Marble **VNP46A4 annual composites** for observed nighttime radiance and **GHS-WUP-MTUC R2025A** for city points, boundaries, population, built-up area, and stable urban-centre identity. Do not acquire the daily NASA archive for the first release.

The important size distinction is:

- city catalogue and geometry: **85,400,465 bytes** total compressed (**85.4 MB / 81.4 MiB**);
- complete raw NASA annual archive, 2012–2025: **694,855,603,383 bytes** (**694.9 GB / 647.1 GiB**);
- eventual website assets: expected to be tens of megabytes across all years, loaded progressively, after offline derivation.

The raw NASA volume is manageable as an offline batch project but should not be pulled blindly. The GHSL city boundaries should be acquired first for interactive city metrics, but they must **not** crop the visible globe. The globe should retain rural settlements, small towns, peri-urban growth, and illuminated corridors. We can then pull one representative pilot region and measure the real parameter-subset reduction before committing to the full series.

## 1. Observed light: NASA Black Marble VNP46A4 Collection 2

Official source: [NASA LAADS VNP46A4](https://ladsweb.modaps.eosdis.nasa.gov/missions-and-measurements/products/VNP46A4/)

Archive: [LAADS VNP46A4 Collection 2](https://ladsweb.modaps.eosdis.nasa.gov/archive/allData/5200/VNP46A4/)

### Coverage and format

- Annual, global nighttime-light composite.
- 2012 through 2025 are currently present as complete annual products: **14 years**.
- 15 arc-second grid, approximately 500 m at the equator.
- HDF-EOS5 / HDF5, divided into 10° × 10° latitude-longitude tiles.
- 540 archive files per annual product.
- Individual HDF5 files vary substantially with tile content; the product page gives approximately 92 MB as a typical file size.
- The archive contains 28 science data layers. We do not need all 28.

### Temporal steps

VNP46A4 supplies **14 measured annual states**: one composite for each year from 2012 through 2025. Playback can still look continuous by crossfading adjacent textures and interpolating city-star brightness, but those in-between frames are animation rather than additional measurements.

NASA also publishes VNP46A3 monthly composites and VNP46A2 daily data from the same Black Marble family. The monthly product can support a later seasonal or event-focused mode, but it multiplies the source volume and introduces short-term variation that is unnecessary for the first long-run city-light story. The recommended first release therefore uses the 14 annual states.

Monthly source: [NASA Black Marble VNP46A3](https://ladsweb.modaps.eosdis.nasa.gov/missions-and-measurements/products/VNP46A3/)

### Layers needed for Radiance

Initial extraction should retain:

1. all-angle snow-free radiance composite;
2. number of observations contributing to that composite;
3. composite quality flag;
4. land/water mask;
5. snow-covered radiance and its observation/quality bands only if northern-city testing shows that omitting them produces visible holes.

Near-nadir, off-nadir, latitude, longitude, platform, and duplicate standard-deviation layers are not required for the first visual prototype. Coordinates are implicit in the tile grid.

### Full unfiltered archive size

| Year | Files | Bytes | Decimal GB |
|---:|---:|---:|---:|
| 2012 | 540 | 48,655,309,445 | 48.66 |
| 2013 | 540 | 47,903,993,509 | 47.90 |
| 2014 | 540 | 49,035,395,278 | 49.04 |
| 2015 | 540 | 48,743,668,194 | 48.74 |
| 2016 | 540 | 49,121,167,658 | 49.12 |
| 2017 | 540 | 48,449,854,035 | 48.45 |
| 2018 | 540 | 48,413,490,460 | 48.41 |
| 2019 | 540 | 49,075,792,817 | 49.08 |
| 2020 | 540 | 48,215,209,659 | 48.22 |
| 2021 | 540 | 49,021,608,254 | 49.02 |
| 2022 | 540 | 50,651,186,071 | 50.65 |
| 2023 | 540 | 52,868,850,201 | 52.87 |
| 2024 | 540 | 51,618,007,927 | 51.62 |
| 2025 | 540 | 53,082,069,875 | 53.08 |
| **Total** | **7,560** | **694,855,603,383** | **694.86** |

These totals were calculated from the current LAADS file-detail API after filtering records by acquisition year. The full archive includes all 28 HDF5 layers. It is not the proposed download size.

### What the light data looks like

The useful radiance band is a grayscale scientific raster, not a finished Earth-at-night photograph:

- black or nearly black background;
- sharp white urban cores;
- dimmer suburban halos;
- linear illuminated corridors between dense settlements;
- isolated bright non-city sources such as gas flares before masking;
- companion rasters that show observation count and pixel quality rather than light.

NASA's own example shows city networks around the Gulf of California as isolated white clusters on black, accompanied by an observation-count image and a quality-class image. This visual character is close to the intended mapless globe before color grading and bloom.

Reference: [Black Marble V2.0 User Guide](https://ladsweb.modaps.eosdis.nasa.gov/api/v2/content/archives/Document%20Archive/Science%20Data%20Product%20Documentation/Black-Marble_v2.0_UG_2024.pdf), especially Figure 6.

### Quality behavior

The annual product already combines the daily observations and labels each composite pixel:

- `0`: good quality, more than three observations;
- `1`: poor quality, three or fewer observations;
- `2`: gap-filled from historical nighttime-light data;
- `255`: fill/no data.

Recommended visual rule:

- keep quality `0`;
- allow `1` at reduced confidence if its removal creates distracting city holes;
- allow `2` for continuity, but tag affected city-year metrics with a gap-filled share;
- remove `255`;
- preserve all quality-filtered persistent settlement light in the globe texture, including rural and small-town light;
- use city footprints, with a separately tested small buffer, only for interactive city-level metrics;
- remove transient fires, aurora, poor observations, and moving vessels;
- classify persistent gas flares and other non-settlement infrastructure separately instead of deleting every light outside a city boundary.

This supports the proposed short disclaimer: **“Brightness is annual satellite-observed nighttime radiance. Cloud-limited pixels may use quality-controlled historical gap filling; values are not electricity output.”**

## 2. City identity and boundaries: GHS-WUP-MTUC R2025A

Official source: [European Commission JRC GHS-WUP-MTUC R2025A](https://human-settlement.emergency.copernicus.eu/ghs_wup_mtuc_r2025a.php)

Current download files:

| Package | Remote file | Compressed bytes | Size |
|---|---|---:|---:|
| Statistics | `GHS_WUP_MTUC_GLOBE_R2025A_V1_1_statistics.zip` | 48,939,422 | 48.9 MB / 46.7 MiB |
| Vector | `GHS_WUP_MTUC_GLOBE_R2025A_V1_1_vector.zip` | 36,461,043 | 36.5 MB / 34.8 MiB |
| **Total** |  | **85,400,465** | **85.4 MB / 81.4 MiB** |

Direct sources:

- [Statistics ZIP](https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_WUP_MTUC_GLOBE_R2025A/V1-1/GHS_WUP_MTUC_GLOBE_R2025A_V1_1_statistics.zip)
- [Vector ZIP](https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_WUP_MTUC_GLOBE_R2025A/V1-1/GHS_WUP_MTUC_GLOBE_R2025A_V1_1_vector.zip)

The source page still displays older V1.0 approximate sizes; the download wizard currently resolves to V1.1. The byte counts above come from the V1.1 server headers dated 2026-02-18.

### What the city data looks like

The package is conventional GIS/tabular data rather than imagery:

- multitemporal urban-centre boundary polygons at five-year intervals from 1975 to 2100;
- one population-weighted city centroid layer using the epoch nearest 2025;
- a multitemporal attribute workbook with population, land area, and built-up surface statistics;
- World Mollweide projection (ESRI:54009), 1 km source resolution for the boundaries.

The dataset contains **12,140 urban centres for 2025**. Historical counts are lower because settlements enter the city class over time; modeled counts rise to 18,150 by 2100. For Radiance, 2025 identities and fixed reference footprints can anchor the stable star catalogue, while year-specific attributes provide optional population and growth lenses.

## 3. Optional UN city table

Official source: [UN World Urbanization Prospects 2025 downloads](https://population.un.org/wup/downloads?tab=CSV%20Format)

The bulk city file is:

- `WUP2025-DB-DEGURBA-Cities-Population-Surface-Data.csv.gz`
- **58,726,569 bytes** compressed (**58.7 MB / 56.0 MiB**)
- population, land area, and built-up area for cities of 50,000 or more, 1975–2050.

Direct source: [UN WUP 2025 city CSV](https://population.un.org/wup/assets/Download/Cities/WUP2025-DB-DEGURBA-Cities-Population-Surface-Data.csv.gz)

This is useful for UN-facing labels and annual estimates/projections, but it is not required for the first NASA tile calculation. We should inspect the pulled GHSL attributes first and add the UN table only if it supplies a cleaner label or annual-series field that GHSL does not.

## 4. Why the visual resolution is sufficient

The source grid is much denser than the final globe texture:

- a 4,096-pixel equirectangular globe texture represents roughly 9.8 km per pixel at the equator;
- a 2,048-pixel mobile texture represents roughly 19.6 km per pixel;
- the source radiance is approximately 0.5 km per pixel.

Therefore the source provides ample oversampling for a clean global-to-continental view. The continuous light texture supplies the shape of settlement regions and corridors; city stars remain vector-like GPU points and stay sharp at closer zoom. If later testing demands regional detail beyond that, a small static light-only tile pyramid can be added without changing the data source or requiring a backend.

## 5. Proposed acquisition sequence

Acquisition began on 2026-08-20. The two GHSL V1.1 packages, the UN WUP bulk city table, and the first authenticated NASA pilot tile are downloaded and verified. The 2025 `h18v04` pilot confirms that the annual product preserves the desired city, small-town, rural, coastal, and corridor light with 99.8069% good-quality pixels in this representative western-European tile. See [data/DATA_PULL_LOG.md](./data/DATA_PULL_LOG.md) for the current status and preview links.

### Pull 1 — city catalogue

Download the two GHSL V1.1 packages: approximately 85.4 MB compressed.

Then:

1. inventory fields and licenses;
2. convert centroid and polygon layers to WGS84;
3. confirm city-name and stable-ID coverage;
4. select the 2025 city cohort and a fixed boundary strategy;
5. map every city polygon to the NASA 10° tile grid for aggregation;
6. identify the global land and coastal tile set needed to preserve the full web of settlement light;
7. test NASA's parameter-subset order for the small set of radiance and quality layers we need.

### Pull 2 — visual pilot

Download only the needed NASA tiles for one visually diverse pilot covering:

- a dense urban corridor;
- a dim city;
- a high-latitude/snow-prone city;
- a cloud-prone tropical city;
- a known gas-flare region near a city.

Use this to finalize quality rules, city buffers, dynamic range, color treatment, and whether snow-covered bands are necessary.

### Pull 3 — one annual global build

Process the selected bands/tiles for one complete year, generate:

- a complete quality-filtered global light texture that includes urban and rural settlement light;
- one city metric table;
- a missing/gap-filled coverage report;
- desktop and mobile visual samples.

Only after that review should the remaining 13 annual products be queued.

### Low-storage processing pattern

The full raw year never needs to exist on local disk at once:

1. create the year's empty output texture and city-aggregation records;
2. download or receive a parameter-subset version of one 10° NASA tile;
3. apply the quality mask and dynamic-range transform;
4. write the tile into the global output texture;
5. update city aggregates for polygons intersecting the tile;
6. record checksums and quality statistics;
7. delete the raw tile and temporary extracts;
8. continue to the next tile, then the next year.

NASA's LAADS order workflow supports spatial and parameter post-processing subsets. If it works cleanly for VNP46A4, that reduces both transfer and working storage. If not, download-extract-delete still keeps peak local storage to a few gigabytes rather than approximately 50 GB per year. Total transfer would remain larger, so the first release can begin with one latest-year visual proof and add earlier years incrementally.

## 6. Expected web-ready output

The 695 GB figure is an offline source archive figure, not a deploy figure. A finished static build should reduce it to:

- 14 compressed globe textures, with 2K and 4K variants;
- approximately 12,140 compact city records;
- 14 small annual metric partitions;
- one deterministic nebula layout;
- a manifest and methodology note.

This can be hosted as ordinary static assets. NASA processing, masks, joins, and aggregation happen before deployment.
