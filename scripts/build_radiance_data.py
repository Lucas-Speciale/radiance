#!/usr/bin/env python3
"""Build compact 2025 city-light assets for Radiance."""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from openpyxl import load_workbook
from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
PUBLIC = ROOT / "public/data/radiance"
GHSL = DATA / "interim/ghsl-inventory/statistics/GHS_WUP_MTUC_MT_GLOBE_R2025A_v1_1.xlsx"
MEAN = DATA / "processed/nasa-vnp46a4/2025/mean-radiance.f32.npy"
PEAK = DATA / "processed/nasa-vnp46a4/2025/peak-radiance.f32.npy"
COVERAGE = DATA / "processed/nasa-vnp46a4/2025/coverage.u8.npy"


def render_browser_textures(
    mean: np.ndarray,
    peak: np.ndarray,
    coverage: np.ndarray,
    destination_8k: Path,
    destination_4k: Path,
) -> None:
    """Render a restrained, intensity-driven palette directly from radiance."""
    stops = np.array([0.0, 0.08, 0.22, 0.43, 0.66, 0.85, 1.0], dtype=np.float32)
    colors = np.array(
        [
            [0, 0, 0],
            [3, 8, 10],
            [10, 25, 30],
            [38, 49, 49],
            [126, 103, 77],
            [239, 179, 111],
            [255, 249, 226],
        ],
        dtype=np.float32,
    )
    height, width = mean.shape
    output = np.zeros((height, width, 3), dtype=np.uint8)
    denominator = math.log1p(180.0 / 0.12)
    for y0 in range(0, height, 256):
        y1 = min(height, y0 + 256)
        mean_chunk = np.asarray(mean[y0:y1], dtype=np.float32)
        peak_chunk = np.asarray(peak[y0:y1], dtype=np.float32)
        coverage_chunk = np.asarray(coverage[y0:y1], dtype=np.float32) / 255.0
        finite = np.isfinite(mean_chunk) & np.isfinite(peak_chunk) & (coverage_chunk > 0)
        detail = np.zeros_like(mean_chunk, dtype=np.float32)
        detail[finite] = np.maximum(
            mean_chunk[finite],
            0.42 * np.sqrt(np.maximum(mean_chunk[finite], 0) * np.maximum(peak_chunk[finite], 0)),
        )
        tone = np.log1p(detail / 0.12) / denominator
        tone = np.clip(tone, 0, 1) * np.sqrt(coverage_chunk)
        flat = tone.ravel()
        for channel in range(3):
            output[y0:y1, :, channel] = np.round(
                np.interp(flat, stops, colors[:, channel]).reshape(tone.shape)
            ).astype(np.uint8)
        output[y0:y1][~finite] = 0
    image = Image.fromarray(output, mode="RGB")
    image.save(destination_8k, optimize=True)
    image.resize((4096, 2048), Image.Resampling.LANCZOS).save(destination_4k, optimize=True)


def bounded_window(center: int, radius: int, limit: int) -> tuple[int, int]:
    return max(0, center - radius), min(limit, center + radius + 1)


def city_metrics(
    mean: np.ndarray,
    peak: np.ndarray,
    lat: float,
    lon: float,
    area_km2: float,
) -> dict[str, float]:
    height, width = mean.shape
    x = int(round((lon + 180.0) / 360.0 * (width - 1)))
    y = int(round((90.0 - lat) / 180.0 * (height - 1)))
    footprint_radius_km = max(4.0, min(42.0, math.sqrt(max(area_km2, 45.0) / math.pi)))
    radius_y = max(1, int(round(footprint_radius_km * height / 180.0 / 111.32)))
    radius_x = max(1, int(round(radius_y / max(math.cos(math.radians(lat)), 0.25))))
    outer_y = max(radius_y + 2, int(round(radius_y * 2.6)))
    outer_x = max(radius_x + 2, int(round(radius_x * 2.6)))

    y0, y1 = bounded_window(y, radius_y, height)
    x0, x1 = bounded_window(x, radius_x, width)
    oy0, oy1 = bounded_window(y, outer_y, height)
    ox0, ox1 = bounded_window(x, outer_x, width)
    core = np.asarray(mean[y0:y1, x0:x1], dtype=np.float32)
    core_peak = np.asarray(peak[y0:y1, x0:x1], dtype=np.float32)
    outer = np.asarray(mean[oy0:oy1, ox0:ox1], dtype=np.float32)
    valid_outer = outer[np.isfinite(outer) & (outer >= 0)]
    background = float(np.median(valid_outer)) if valid_outer.size else 0.0
    floor = max(0.18, background * 1.08)
    signal = np.maximum(np.where(np.isfinite(core), core, 0.0) - floor, 0.0)
    latitude_pixel_km = 111.32 * 180.0 / height
    longitude_pixel_km = 111.32 * 360.0 / width * max(math.cos(math.radians(lat)), 0.05)
    pixel_area = latitude_pixel_km * longitude_pixel_km
    positive = signal[signal > 0]
    peak_valid = core_peak[np.isfinite(core_peak) & (core_peak >= 0)]
    return {
        "mean_radiance": float(np.mean(signal)) if signal.size else 0.0,
        "radiance": float(np.percentile(positive, 75)) if positive.size else 0.0,
        "peak": float(np.percentile(peak_valid, 99)) if peak_valid.size else 0.0,
        "lit_area": float(np.count_nonzero(signal > 0.35) * pixel_area),
        "raw_score": float(signal.sum() * pixel_area),
        "background": background,
    }


def main() -> None:
    PUBLIC.mkdir(parents=True, exist_ok=True)
    mean = np.load(MEAN, mmap_mode="r")
    peak = np.load(PEAK, mmap_mode="r")
    coverage = np.load(COVERAGE, mmap_mode="r")
    workbook = load_workbook(GHSL, read_only=True, data_only=True)
    sheet = workbook["UC_STATS"]
    rows = sheet.iter_rows(values_only=True)
    header = next(rows)
    column = {name: index for index, name in enumerate(header)}
    cities: list[dict] = []

    for row in rows:
        if row[column["Year"]] != 2025:
            continue
        name = str(row[column["UCname"]] or "").strip()
        if not name or name.upper() == "N/A":
            continue
        lat = float(row[column["Lat"]])
        lon = float(row[column["Lon"]])
        population = int(round(float(row[column["POP"]] or 0)))
        area = float(row[column["AREA_km2"]] or 45.0)
        built_up_area = float(row[column["BU_km2"]] or 0.0)
        metrics = city_metrics(mean, peak, lat, lon, area)
        cities.append(
            {
                "id": int(row[column["ID_UC_G0"]]),
                "name": name,
                "country": str(row[column["UNLocName"]] or ""),
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "population": population,
                "areaKm2": round(area, 1),
                "builtUpAreaKm2": round(built_up_area, 1),
                "density": round(population / max(area, 0.1), 1),
                "builtSharePct": round(built_up_area / max(area, 0.1) * 100, 1),
                "meanRadiance": round(metrics["mean_radiance"], 3),
                "radiance": round(metrics["radiance"], 3),
                "peakRadiance": round(metrics["peak"], 3),
                "litAreaKm2": round(metrics["lit_area"], 1),
                "background": round(metrics["background"], 3),
                "rawScore": metrics["raw_score"],
                "capital": bool(row[column["CapitalFlag"]]),
                "plausibility": int(row[column["Plausibility"]] or 0),
            }
        )

    raw_scores = np.array([math.log1p(city["rawScore"]) for city in cities], dtype=np.float64)
    light_population_scores = np.array(
        [math.log1p(city["rawScore"] / max(city["population"], 1)) for city in cities],
        dtype=np.float64,
    )
    light_population_order = np.argsort(light_population_scores)
    light_population_percentiles = np.empty_like(light_population_scores)
    light_population_percentiles[light_population_order] = np.linspace(0, 100, len(cities))
    # Keep the city-to-city contrast at the bright end instead of flattening
    # dozens of major metros into the same maximum score.
    low, high = np.percentile(raw_scores, [1, 99.99])
    span = max(high - low, 1e-9)
    for city, value, balance in zip(cities, raw_scores, light_population_percentiles, strict=True):
        city["brightness"] = round(float(np.clip((value - low) / span, 0, 1) * 100), 1)
        city["lightPopulationBalance"] = round(float(balance), 1)
        del city["rawScore"]
    cities.sort(key=lambda city: (-city["brightness"], -city["population"], city["name"]))
    for index, city in enumerate(cities, start=1):
        city["rank"] = index

    (PUBLIC / "cities-2025.json").write_text(
        json.dumps(cities, separators=(",", ":"), ensure_ascii=False),
        encoding="utf-8",
    )
    render_browser_textures(
        mean,
        peak,
        coverage,
        PUBLIC / "lights-2025-8192x4096.png",
        PUBLIC / "lights-2025-4096x2048.png",
    )
    manifest = {
        "product": "Radiance",
        "year": 2025,
        "cityCount": len(cities),
        "texture": "lights-2025-4096x2048.png",
        "textureDimensions": [4096, 2048],
        "highResolutionTexture": "lights-2025-8192x4096.png",
        "highResolutionTextureDimensions": [8192, 4096],
        "globalGridResolutionAtEquatorKm": 4.9,
        "cityData": "cities-2025.json",
        "citySource": "GHSL GHS_WUP_MTUC_GLOBE_R2025A V1.1",
        "lightSource": "NASA Black Marble VNP46A4 Collection 2",
        "brightnessMethod": "Local-background-corrected annual radiance footprint index; comparative, not electrical output",
        "colourMethod": "Cool-to-warm percentile of observed radiance footprint relative to population; comparative, not energy use",
    }
    (PUBLIC / "manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )
    print(f"wrote {len(cities):,} cities")
    print(f"brightness range {cities[-1]['brightness']}–{cities[0]['brightness']}")
    for city in cities[:12]:
        print(city["rank"], city["name"], city["country"], city["brightness"], city["population"])


if __name__ == "__main__":
    main()
