#!/usr/bin/env python3
"""Stream a VNP46A4 annual archive into compact global light textures.

The pipeline deliberately handles one source HDF5 tile at a time:

1. download/resume one tile;
2. verify byte size and MD5;
3. extract six science layers with h5dump;
4. quality-filter and downsample the tile into global memory maps;
5. checkpoint the completed tile; and
6. delete the large HDF5 tile unless --keep-hdf is set.

It does not crop to city footprints. Every accepted illuminated pixel contributes
to the texture, including small settlements and illuminated corridors.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image


GRID_SHAPE = (2400, 2400)
DATA_ROOT = "/HDFEOS/GRIDS/VIIRS_Grid_DNB_2d/Data Fields"
LAYERS = {
    "free_radiance": ("AllAngle_Composite_Snow_Free", "<f4"),
    "free_observations": ("AllAngle_Composite_Snow_Free_Num", "<u2"),
    "free_quality": ("AllAngle_Composite_Snow_Free_Quality", "u1"),
    "snow_radiance": ("AllAngle_Composite_Snow_Covered", "<f4"),
    "snow_observations": ("AllAngle_Composite_Snow_Covered_Num", "<u2"),
    "snow_quality": ("AllAngle_Composite_Snow_Covered_Quality", "u1"),
}
TILE_RE = re.compile(r"\.h(?P<h>\d{2})v(?P<v>\d{2})\.")


def parse_args() -> argparse.Namespace:
    here = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--manifest",
        type=Path,
        default=here / "interim/nasa-vnp46a4/2025-download-manifest.json",
    )
    parser.add_argument("--year", type=int, default=2025)
    parser.add_argument("--width", type=int, default=8192)
    parser.add_argument("--height", type=int, default=4096)
    parser.add_argument(
        "--raw-dir",
        type=Path,
        default=here / "raw/nasa-vnp46a4/2025",
    )
    parser.add_argument(
        "--work-dir",
        type=Path,
        default=here / "interim/nasa-vnp46a4/stream-work/2025",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=here / "processed/nasa-vnp46a4/2025",
    )
    parser.add_argument(
        "--token-file",
        type=Path,
        help="Earthdata bearer token file. Its contents are never logged.",
    )
    parser.add_argument(
        "--h5dump",
        type=Path,
        default=Path("/Users/lucasspeciale/opt/anaconda3/bin/h5dump"),
    )
    parser.add_argument(
        "--only",
        action="append",
        default=[],
        help="Process only matching tile IDs (for example h18v04). Repeatable.",
    )
    parser.add_argument("--limit", type=int, help="Stop after this many new tiles.")
    parser.add_argument("--keep-hdf", action="store_true")
    parser.add_argument("--render-only", action="store_true")
    return parser.parse_args()


def atomic_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def read_manifest(path: Path, year: int) -> dict:
    manifest = json.loads(path.read_text(encoding="utf-8"))
    if manifest.get("product") != "VNP46A4":
        raise ValueError(f"Unexpected product in {path}: {manifest.get('product')}")
    if int(manifest.get("year")) != year:
        raise ValueError(f"Manifest year is {manifest.get('year')}, requested {year}")
    files = manifest.get("files", [])
    if len(files) != manifest.get("file_count"):
        raise ValueError("Manifest file count does not match files array")
    if sum(int(item["size"]) for item in files) != manifest.get("total_bytes"):
        raise ValueError("Manifest byte total does not match files array")
    return manifest


def tile_id(name: str) -> str:
    match = TILE_RE.search(name)
    if not match:
        raise ValueError(f"Cannot read tile ID from {name}")
    return f"h{match.group('h')}v{match.group('v')}"


def validate_token_file(path: Path | None) -> str:
    if path is None:
        raise RuntimeError("--token-file is required for downloading missing HDF5 tiles")
    mode = path.stat().st_mode & 0o777
    if mode & 0o077:
        raise PermissionError(f"Token file permissions must be 0600, found {mode:04o}")
    token = path.read_text(encoding="utf-8").strip()
    if not token:
        raise ValueError(f"Token file is empty: {path}")
    return token


def md5_file(path: Path, chunk_size: int = 8 * 1024 * 1024) -> str:
    digest = hashlib.md5()
    with path.open("rb") as stream:
        while chunk := stream.read(chunk_size):
            digest.update(chunk)
    return digest.hexdigest()


def validate_hdf(path: Path, item: dict) -> bool:
    if not path.is_file() or path.stat().st_size != int(item["size"]):
        return False
    return md5_file(path) == item["md5sum"].lower()


def download_file(item: dict, destination: Path, token: str) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    partial = destination.with_suffix(destination.suffix + ".part")
    expected = int(item["size"])
    if partial.exists() and partial.stat().st_size > expected:
        partial.unlink()

    attempts = 0
    while not validate_hdf(destination, item):
        attempts += 1
        if attempts > 10:
            raise RuntimeError(f"Download failed after 10 attempts: {item['name']}")
        offset = partial.stat().st_size if partial.exists() else 0
        headers = {
            "Authorization": f"Bearer {token}",
            "User-Agent": "Radiance-VNP46A4-pipeline/1.0",
        }
        if offset:
            headers["Range"] = f"bytes={offset}-"
        request = urllib.request.Request(item["downloadsLink"], headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                status = getattr(response, "status", response.getcode())
                if offset and status != 206:
                    partial.unlink(missing_ok=True)
                    offset = 0
                mode = "ab" if offset and status == 206 else "wb"
                with partial.open(mode) as stream:
                    shutil.copyfileobj(response, stream, length=8 * 1024 * 1024)
        except urllib.error.HTTPError as exc:
            if exc.code in (401, 403):
                raise PermissionError(
                    f"Earthdata rejected the download credential (HTTP {exc.code})"
                ) from exc
            wait = min(60, 2**attempts)
            print(f"  transient HTTP {exc.code}; retrying in {wait}s", flush=True)
            time.sleep(wait)
            continue
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            wait = min(60, 2**attempts)
            print(f"  transient download error; retrying in {wait}s: {exc}", flush=True)
            time.sleep(wait)
            continue

        if partial.stat().st_size == expected:
            os.replace(partial, destination)
            if validate_hdf(destination, item):
                return
            destination.unlink(missing_ok=True)
            raise RuntimeError(f"MD5 mismatch after complete download: {item['name']}")
        if partial.stat().st_size > expected:
            partial.unlink()
            raise RuntimeError(f"Server returned more bytes than expected: {item['name']}")


def extract_layers(hdf: Path, work_dir: Path, h5dump: Path) -> dict[str, np.memmap]:
    tile_work = work_dir / hdf.stem
    tile_work.mkdir(parents=True, exist_ok=True)
    arrays: dict[str, np.memmap] = {}
    for key, (dataset, dtype) in LAYERS.items():
        binary = tile_work / f"{key}.bin"
        expected_bytes = math.prod(GRID_SHAPE) * np.dtype(dtype).itemsize
        if not binary.is_file() or binary.stat().st_size != expected_bytes:
            binary.unlink(missing_ok=True)
            command = [
                str(h5dump),
                "-d",
                f"{DATA_ROOT}/{dataset}",
                "-b",
                "LE",
                "-o",
                str(binary),
                str(hdf),
            ]
            subprocess.run(
                command,
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                text=True,
            )
        arrays[key] = np.memmap(binary, mode="r", dtype=dtype, shape=GRID_SHAPE)
    return arrays


def choose_radiance(arrays: dict[str, np.memmap]) -> tuple[np.ndarray, ...]:
    free_valid = (
        (arrays["free_radiance"] >= 0)
        & (arrays["free_quality"] <= 2)
        & (arrays["free_observations"] != 65535)
    )
    snow_valid = (
        (~free_valid)
        & (arrays["snow_radiance"] >= 0)
        & (arrays["snow_quality"] <= 2)
        & (arrays["snow_observations"] != 65535)
    )
    valid = free_valid | snow_valid
    radiance = np.where(
        free_valid,
        arrays["free_radiance"],
        np.where(snow_valid, arrays["snow_radiance"], 0),
    ).astype(np.float32, copy=False)
    quality = np.where(
        free_valid,
        arrays["free_quality"],
        np.where(snow_valid, arrays["snow_quality"], 255),
    ).astype(np.uint8, copy=False)
    observations = np.where(
        free_valid,
        arrays["free_observations"],
        np.where(snow_valid, arrays["snow_observations"], 0),
    ).astype(np.float32, copy=False)
    return radiance, quality, observations, valid, snow_valid


def resize_float(values: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    image = Image.fromarray(np.asarray(values, dtype=np.float32), mode="F")
    return np.asarray(image.resize(size, Image.Resampling.BOX), dtype=np.float32)


def masked_box_mean(
    values: np.ndarray, valid: np.ndarray, size: tuple[int, int]
) -> tuple[np.ndarray, np.ndarray]:
    coverage = resize_float(valid.astype(np.float32), size)
    numerator = resize_float(np.where(valid, values, 0).astype(np.float32), size)
    result = np.full((size[1], size[0]), np.nan, dtype=np.float32)
    np.divide(numerator, coverage, out=result, where=coverage > 0)
    return result, coverage


def block_max(values: np.ndarray, valid: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    destination_width, destination_height = size
    source_height, source_width = values.shape
    x_starts = np.floor(np.arange(destination_width) * source_width / destination_width).astype(int)
    y_starts = np.floor(np.arange(destination_height) * source_height / destination_height).astype(int)
    filled = np.where(valid, values, -np.inf).astype(np.float32, copy=False)
    reduced_x = np.maximum.reduceat(filled, x_starts, axis=1)
    reduced = np.maximum.reduceat(reduced_x, y_starts, axis=0)
    reduced[~np.isfinite(reduced)] = np.nan
    return reduced.astype(np.float32, copy=False)


def output_window(item: dict, width: int, height: int) -> tuple[int, int, int, int]:
    west = float(item["westBoundCoord"])
    east = float(item["eastBoundCoord"])
    south = float(item["southBoundCoord"])
    north = float(item["northBoundCoord"])
    x0 = round((west + 180) / 360 * width)
    x1 = round((east + 180) / 360 * width)
    y0 = round((90 - north) / 180 * height)
    y1 = round((90 - south) / 180 * height)
    if not (0 <= x0 < x1 <= width and 0 <= y0 < y1 <= height):
        raise ValueError(f"Invalid destination window for {item['name']}")
    return x0, y0, x1, y1


def open_master_maps(output_dir: Path, height: int, width: int) -> dict[str, np.memmap]:
    output_dir.mkdir(parents=True, exist_ok=True)
    specifications = {
        "mean_radiance": ("mean-radiance.f32.npy", np.float32, np.nan),
        "peak_radiance": ("peak-radiance.f32.npy", np.float32, np.nan),
        "mean_observations": ("mean-observations.f32.npy", np.float32, np.nan),
        "coverage": ("coverage.u8.npy", np.uint8, 0),
        "good_quality_share": ("good-quality-share.u8.npy", np.uint8, 0),
        "snow_fallback_share": ("snow-fallback-share.u8.npy", np.uint8, 0),
    }
    maps = {}
    for key, (filename, dtype, fill) in specifications.items():
        path = output_dir / filename
        if path.exists():
            array = np.lib.format.open_memmap(path, mode="r+")
            if array.shape != (height, width) or array.dtype != np.dtype(dtype):
                raise ValueError(f"Existing master has incompatible shape or type: {path}")
        else:
            array = np.lib.format.open_memmap(
                path, mode="w+", dtype=dtype, shape=(height, width)
            )
            array[:] = fill
            array.flush()
        maps[key] = array
    return maps


def process_tile(
    item: dict,
    hdf: Path,
    work_dir: Path,
    h5dump: Path,
    maps: dict[str, np.memmap],
    width: int,
    height: int,
) -> dict:
    arrays = extract_layers(hdf, work_dir, h5dump)
    radiance, quality, observations, valid, snow_valid = choose_radiance(arrays)
    x0, y0, x1, y1 = output_window(item, width, height)
    size = (x1 - x0, y1 - y0)

    mean_radiance, coverage = masked_box_mean(radiance, valid, size)
    peak_radiance = block_max(radiance, valid, size)
    mean_observations, _ = masked_box_mean(observations, valid, size)
    good_count = resize_float(((quality == 0) & valid).astype(np.float32), size)
    snow_count = resize_float(snow_valid.astype(np.float32), size)
    good_share = np.zeros_like(coverage)
    snow_share = np.zeros_like(coverage)
    np.divide(good_count, coverage, out=good_share, where=coverage > 0)
    np.divide(snow_count, coverage, out=snow_share, where=coverage > 0)

    maps["mean_radiance"][y0:y1, x0:x1] = mean_radiance
    maps["peak_radiance"][y0:y1, x0:x1] = peak_radiance
    maps["mean_observations"][y0:y1, x0:x1] = mean_observations
    maps["coverage"][y0:y1, x0:x1] = np.round(coverage * 255).astype(np.uint8)
    maps["good_quality_share"][y0:y1, x0:x1] = np.round(
        np.clip(good_share, 0, 1) * 255
    ).astype(np.uint8)
    maps["snow_fallback_share"][y0:y1, x0:x1] = np.round(
        np.clip(snow_share, 0, 1) * 255
    ).astype(np.uint8)
    for array in maps.values():
        array.flush()

    accepted = int(valid.sum())
    stats = {
        "name": item["name"],
        "tile": tile_id(item["name"]),
        "source_bytes": int(item["size"]),
        "accepted_pixels": accepted,
        "accepted_share": accepted / valid.size,
        "good_quality_pixels": int(((quality == 0) & valid).sum()),
        "poor_quality_pixels": int(((quality == 1) & valid).sum()),
        "gap_filled_pixels": int(((quality == 2) & valid).sum()),
        "snow_fallback_pixels": int(snow_valid.sum()),
        "destination_window": [x0, y0, x1, y1],
    }
    if accepted:
        accepted_values = radiance[valid]
        stats["radiance_percentiles"] = {
            str(percentile): float(np.percentile(accepted_values, percentile))
            for percentile in (50, 90, 95, 99, 99.9, 100)
        }
    return stats


def palette(values: np.ndarray) -> np.ndarray:
    stops = np.array([0.0, 0.12, 0.34, 0.58, 0.8, 1.0], dtype=np.float32)
    colors = np.array(
        [
            [0, 0, 0],
            [20, 4, 38],
            [92, 11, 101],
            [224, 40, 112],
            [255, 132, 62],
            [255, 247, 222],
        ],
        dtype=np.float32,
    )
    flat = values.ravel()
    result = np.empty((flat.size, 3), dtype=np.float32)
    for channel in range(3):
        result[:, channel] = np.interp(flat, stops, colors[:, channel])
    return np.round(result.reshape(values.shape + (3,))).astype(np.uint8)


def render_textures(output_dir: Path, maps: dict[str, np.memmap], year: int) -> dict:
    mean = np.asarray(maps["mean_radiance"])
    peak = np.asarray(maps["peak_radiance"])
    coverage = np.asarray(maps["coverage"], dtype=np.float32) / 255
    finite = np.isfinite(mean) & np.isfinite(peak) & (coverage > 0)

    detail = np.zeros_like(mean, dtype=np.float32)
    detail[finite] = np.maximum(
        mean[finite],
        0.42 * np.sqrt(np.maximum(mean[finite], 0) * np.maximum(peak[finite], 0)),
    )
    black_point = 0.12
    white_point = 180.0
    tone = np.log1p(detail / black_point) / math.log1p(white_point / black_point)
    tone = np.clip(tone, 0, 1)
    tone *= np.sqrt(coverage)
    rgb = palette(tone)
    rgb[~finite] = 0

    source_width, source_height = image_size = (mean.shape[1], mean.shape[0])
    master = output_dir / (
        f"radiance-lights-{year}-{source_width}x{source_height}.png"
    )
    image = Image.fromarray(rgb, mode="RGB")
    image.save(master, optimize=True)
    derivatives = {f"{source_width}x{source_height}": master.name}
    for derivative_width in (4096, 2048):
        if derivative_width >= source_width:
            continue
        derivative_height = derivative_width // 2
        path = output_dir / (
            f"radiance-lights-{year}-{derivative_width}x{derivative_height}.png"
        )
        image.resize(
            (derivative_width, derivative_height), Image.Resampling.LANCZOS
        ).save(path, optimize=True)
        derivatives[f"{derivative_width}x{derivative_height}"] = path.name

    accepted_mean = mean[np.isfinite(mean)]
    summary = {
        "year": year,
        "projection": "EPSG:4326 equirectangular",
        "master_dimensions": list(image_size),
        "source_preference": "snow-free, with snow-covered fallback only where unavailable",
        "tone_mapping": {
            "black_point_nW_cm2_sr": black_point,
            "white_point_nW_cm2_sr": white_point,
            "peak_detail_mix": 0.42,
        },
        "mean_radiance_percentiles": {
            str(p): float(np.percentile(accepted_mean, p))
            for p in (50, 75, 90, 95, 99, 99.9, 100)
        }
        if accepted_mean.size
        else {},
        "textures": derivatives,
    }
    atomic_json(output_dir / "render-summary.json", summary)
    return summary


def main() -> int:
    args = parse_args()
    if args.width <= 0 or args.height <= 0 or args.width != args.height * 2:
        raise ValueError("Output must have a positive 2:1 equirectangular aspect ratio")
    if not args.h5dump.is_file():
        raise FileNotFoundError(f"h5dump not found: {args.h5dump}")

    manifest = read_manifest(args.manifest, args.year)
    maps = open_master_maps(args.output_dir, args.height, args.width)
    checkpoint_path = args.output_dir / "checkpoint.json"
    checkpoint = (
        json.loads(checkpoint_path.read_text(encoding="utf-8"))
        if checkpoint_path.exists()
        else {
            "product": "VNP46A4",
            "year": args.year,
            "dimensions": [args.width, args.height],
            "completed": {},
        }
    )
    if checkpoint.get("dimensions") != [args.width, args.height]:
        raise ValueError("Checkpoint dimensions do not match requested output")

    if args.render_only:
        summary = render_textures(args.output_dir, maps, args.year)
        print(json.dumps(summary, indent=2))
        return 0

    selections = set(args.only)
    candidates = [
        item
        for item in manifest["files"]
        if not selections or tile_id(item["name"]) in selections
    ]
    if selections:
        found = {tile_id(item["name"]) for item in candidates}
        missing = selections - found
        if missing:
            raise ValueError(f"Tile IDs absent from manifest: {sorted(missing)}")

    newly_completed = 0
    for index, item in enumerate(candidates, start=1):
        name = item["name"]
        if name in checkpoint["completed"]:
            print(f"[{index}/{len(candidates)}] already complete: {name}", flush=True)
            continue
        if args.limit is not None and newly_completed >= args.limit:
            break

        hdf = args.raw_dir / name
        print(f"[{index}/{len(candidates)}] {name}", flush=True)
        if not validate_hdf(hdf, item):
            hdf.unlink(missing_ok=True)
            token = validate_token_file(args.token_file)
            print(f"  downloading {int(item['size']) / 1_000_000:.1f} MB", flush=True)
            download_file(item, hdf, token)
        print("  verified; extracting and processing", flush=True)
        try:
            stats = process_tile(
                item, hdf, args.work_dir, args.h5dump, maps, args.width, args.height
            )
            checkpoint["completed"][name] = stats
            checkpoint["completed_count"] = len(checkpoint["completed"])
            checkpoint["completed_source_bytes"] = sum(
                value["source_bytes"] for value in checkpoint["completed"].values()
            )
            atomic_json(checkpoint_path, checkpoint)
            newly_completed += 1
        finally:
            shutil.rmtree(args.work_dir / hdf.stem, ignore_errors=True)
        if not args.keep_hdf:
            hdf.unlink()
        print(
            f"  complete; {stats['accepted_share']:.2%} accepted; raw tile removed={not args.keep_hdf}",
            flush=True,
        )

    summary = render_textures(args.output_dir, maps, args.year)
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        print("Interrupted; completed tiles remain checkpointed.", file=sys.stderr)
        raise SystemExit(130)
