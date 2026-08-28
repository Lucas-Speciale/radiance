# Radiance data workspace

Source acquisition began on 2026-08-20. Verified GHSL and UN WUP packages are stored under `raw/`; extracted GHSL files used for inspection are under `interim/`. The exact 2025 VNP46A4 archive manifest and resumable streaming processor are also ready.

See [SOURCE_MANIFEST.json](./SOURCE_MANIFEST.json) for machine-readable provenance and [DATA_PULL_LOG.md](./DATA_PULL_LOG.md) for the current inspection results and acquisition status.

Current and proposed structure:

```text
data/
  raw/
    ghsl/
    nasa-vnp46a4/
    un-wup/
  interim/
    city-footprints/
    tile-index/
    annual-radiance/
  processed/
    cities/
    textures/
    metrics/
    reports/
```

The 2025 NASA build is complete: 540 files and 53.08 GB were streamed and verified while retaining only one raw tile at a time. Its 8192×4096 scientific master layers and rendered PNGs occupy about 501 MiB. See [pipeline/README.md](./pipeline/README.md) and [the completion marker](./processed/nasa-vnp46a4/2025/COMPLETED.md).

Rules:

- keep downloaded source filenames unchanged;
- record source URL, byte size, checksum, release/version, and retrieval date;
- do not commit raw HDF5, shapefile, ZIP, GeoTIFF, or derived texture archives to the website repository;
- keep cloud/gap-fill and masking statistics through the build so the public disclaimer can be quantified;
- publish only compact browser-ready derivatives from `processed/`.

See [../DATA_AUDIT.md](../DATA_AUDIT.md) for the verified sources and staged pull plan.
