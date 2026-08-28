# Radiance data pull log

## 2026-08-20 — first acquisition

### Downloaded and verified

| Source | Compressed bytes | Integrity |
|---|---:|---|
| GHSL V1.1 statistics | 48,939,422 | ZIP test passed; SHA-256 recorded |
| GHSL V1.1 vectors | 36,461,043 | ZIP test passed; SHA-256 recorded |
| UN WUP 2025 city CSV | 58,726,569 | GZIP test passed; SHA-256 recorded |
| NASA VNP46A4 2025 `h18v04` | 117,061,229 | HDF5 signature and NASA checksum passed; SHA-256 recorded |
| **Total raw source storage** | **261,188,263** | **261.2 MB / 249.1 MiB** |

Exact URLs, local paths, checksums, and status are recorded in [SOURCE_MANIFEST.json](./SOURCE_MANIFEST.json).

### GHSL contents

The statistics archive contains:

- a 47,488,276-byte Excel workbook;
- the 2,106,094-byte technical report;
- a V1.1 changelog.

The vector archive contains:

- a point shapefile with 21,777 population-weighted urban-centre centroids in WGS84;
- a polygon shapefile with 343,622 multitemporal boundary records in World Mollweide;
- the technical report and changelog.

The workbook has two sheets:

- `Description`: 66 rows × 8 columns;
- `UC_STATS`: 360,668 rows × 15 columns, including the header.

`UC_STATS` provides stable city ID, city name, country, year, population, land area, built-up area, WGS84 centroid, capital flag, size class, source flag, and plausibility class.

Verified cohort counts:

- 21,777 unique urban-centre identities across the complete time model;
- 12,140 city records in 2025;
- 191 countries or areas represented in the 2025 cohort;
- no missing 2025 coordinates;
- 97 city names represented by the placeholder `N/A` in 2025;
- 397 low-, 1,587 moderate-, 5,104 high-, and 5,052 very-high-plausibility 2025 population records.

### UN WUP contents

The compressed CSV was inspected as a stream, without writing a large decompressed duplicate.

- 779,718 data rows;
- 34 columns;
- 16,828 unique city codes across all included years;
- annual city observations from 1975 through 2050;
- complete city-name, country-code, centroid, population, land-area, built-up-area, density, and rate fields, aside from the documented rate boundary rows.

This file is useful both for annual population interpolation and for resolving some GHSL `N/A` names.

### NASA pilot result

The first selected pilot is the 2025 annual tile `h18v04`, covering approximately 0°E–10°E and 40°N–50°N. It includes a useful mixture of dense cities, small towns, rural settlement, and illuminated corridors in western Europe.

- HDF5 size: 117,061,229 bytes.
- NASA checksum: 3,030,855,331, exactly matching the source metadata.
- SHA-256: `a4541af88a7b8d61320aa9fcfde20482c663824246ef5141115bdec6e1f6c2e1`.
- Grid: 2,400 × 2,400 pixels, 15 arc-seconds, 5,760,000 pixels.
- Bounds: 0°E–9.9958°E and 40.0042°N–50°N.
- All 28 documented VNP46A4 science layers are present, plus one-dimensional latitude and longitude arrays.
- The pilot contains 128 UN WUP cities in 2025, including Paris, Barcelona, Milan, Lyon, Turin, Stuttgart, Marseille, Zurich, Toulouse, and Genoa.

Snow-free all-angle quality is exceptionally strong in this tile:

- 5,748,877 good-quality pixels: 99.8069%;
- 11,077 poor-quality pixels: 0.1923%;
- 46 historically gap-filled pixels: 0.0008%;
- zero fill/no-data pixels.

The annual composite uses a median 153 contributing observations per accepted pixel and a 95th percentile of 207. The resulting preview clearly preserves major cities, small towns, rural settlement, illuminated coasts, and transport corridors.

Derived pilot files:

- [Colorized radiance preview](./interim/nasa-pilot/2025-h18v04/radiance-preview-color.png)
- [Scientific grayscale preview](./interim/nasa-pilot/2025-h18v04/radiance-preview-grayscale.png)
- [Quality preview](./interim/nasa-pilot/2025-h18v04/quality-preview.png)
- [Pixel statistics](./interim/nasa-pilot/2025-h18v04/pilot-stats.json)
- [City coverage](./interim/nasa-pilot/2025-h18v04/pilot-city-coverage.json)

## 2026-08-20 — complete 2025 archive preparation

NASA's public archive API returned a complete, internally verified 2025 VNP46A4 Collection 2 manifest:

- 540 HDF5 tiles;
- 53,082,069,875 transfer bytes (53.08 GB / 49.44 GiB);
- 36 horizontal tile positions × 15 vertical positions;
- 180°W–180°E and 70°S–80°N coverage;
- 68,891,654-byte smallest file and 220,859,580-byte largest file;
- exact byte size, NASA checksum, MD5, download URL, file ID, and bounds retained for every source tile.

The manifest is stored at `interim/nasa-vnp46a4/2025-download-manifest.json`. The unfiltered API details are retained beside it at `2025-api-details.json`.

A resumable one-tile streaming processor is now available under `pipeline/`. It uses snow-free all-angle radiance first, accepts documented quality classes 0–2, uses snow-covered radiance only as a fallback for otherwise missing pixels, and retains all accepted light rather than cropping to cities. Each raw HDF5 is deleted only after its destination data has been flushed and checkpointed.

The 8192×4096 global master allocates approximately 480 MiB for mean radiance, peak radiance, observations, coverage, good-quality share, and snow-fallback share. The pilot tile `h18v04` has passed through the production pipeline and occupies the correct global destination window; 1 of 540 tiles is checkpointed. Authenticated command-line access is the remaining prerequisite for the other 539 downloads.

## 2026-08-21 — complete 2025 processing

The authenticated streaming run finished successfully after one deliberate shutdown pause and exact checkpoint resume.

- all 540 manifest files completed;
- all 53,082,069,875 source bytes matched the manifest total;
- every HDF5 matched its NASA-provided MD5 before processing;
- all raw annual HDF5 tiles were removed after their destination windows were flushed and checkpointed;
- 3,110,291,335 of 3,110,400,000 source pixels were accepted (99.9965%);
- accepted quality mix: 93.6188% good, 5.1629% poor, and 1.2183% historically gap-filled;
- no snow-covered fallback pixels were required because the snow-free annual composite was valid everywhere accepted;
- the smallest tile-level accepted share was 99.7837%;
- temporary extraction storage was empty after completion.

The rendered 8192×4096, 4096×2048, and 2048×1024 global textures are stored under `processed/nasa-vnp46a4/2025/`. Scientific float masters are retained so thresholding, color, glow, blur, and city aggregation can be revised without downloading the archive again. Exact output checksums and the visual caveat are recorded in `processed/nasa-vnp46a4/2025/COMPLETED.md`.
