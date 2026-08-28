# VNP46A4 annual streaming pipeline

This pipeline builds Radiance' mapless nighttime-light texture without keeping NASA's complete annual archive on disk. It downloads, verifies, processes, checkpoints, and deletes one source tile at a time.

## 2025 source volume

- 540 VNP46A4 Collection 2 HDF5 tiles
- 53,082,069,875 bytes in transit (53.08 GB / 49.44 GiB)
- smallest tile: 68,891,654 bytes
- largest tile: 220,859,580 bytes
- coverage: 180°W–180°E, 70°S–80°N
- transient source storage: one HDF5 tile, plus about 81 MB of extracted layer binaries

The exact files, byte sizes, NASA checksums, MD5 hashes, URLs, and geographic bounds are recorded in `../interim/nasa-vnp46a4/2025-download-manifest.json`.

## What is retained

The result is not cropped to city footprints. Every valid pixel remains eligible, so the rendered texture can show large cities, small towns, peri-urban light, rural settlement, ports, industrial areas, roads, and other illuminated corridors.

Snow-free all-angle annual radiance is the primary source. Snow-covered radiance is used only where the snow-free composite has no accepted value. Quality classes 0 (good), 1 (poor), and 2 (historically gap-filled) are retained and quantified separately; fill value 255 and negative radiance are rejected.

The master output is an 8192×4096 equirectangular texture, accompanied by 4096×2048 and 2048×1024 derivatives. Float master layers preserve mean radiance, peak radiance, observations, coverage, good-quality share, and snow-fallback share for later tuning without re-downloading the raw archive.

## Authentication

Missing source tiles require an Earthdata bearer token in a local file with mode `0600`. The token is read into memory and is never printed or written into the project outputs.

## Run

Use the bundled Python runtime, which supplies NumPy and Pillow:

```sh
PYTHON=/Users/lucasspeciale/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3

"$PYTHON" process_vnp46a4_year.py \
  --token-file /absolute/path/to/earthdata-token
```

Useful verification modes:

```sh
# Process the already-downloaded pilot while retaining its HDF5 file.
"$PYTHON" process_vnp46a4_year.py --only h18v04 --keep-hdf

# Process one new source tile, then stop.
"$PYTHON" process_vnp46a4_year.py --limit 1 --token-file /absolute/path/to/earthdata-token

# Re-render PNGs from the saved global master layers.
"$PYTHON" process_vnp46a4_year.py --render-only
```

Safe interruption is expected. The script resumes partial downloads and skips source files already present in `checkpoint.json`. A raw HDF5 file is deleted only after its destination window has been written, flushed, and checkpointed successfully.
