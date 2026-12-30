"""Configuration for VIT Mapathon Problem Statement 2:
Identification of Informal Neighbourhoods in Chennai City.
"""

from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
OUTPUT_DIR = BASE_DIR / "outputs"

DATA_DIR.mkdir(parents=True, exist_ok=True)
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

# Study Area: Central Chennai (Cooum River & Buckingham Canal Corridor)
# Approx 4.01 km (E-W) x 4.00 km (N-S) ~= 16.06 sq. km (exceeds 10 sq. km minimum)
AOI_NAME = "Central Chennai (Cooum River & Buckingham Canal Corridor)"
AOI_BBOX_WGS84 = [80.2495, 13.0500, 80.2865, 13.0862]  # [west, south, east, north]
TARGET_CRS = "EPSG:32644"  # WGS 84 / UTM Zone 44N (Chennai)
PIXEL_SIZE_M = 10.0  # Sentinel-2 10m native resolution

# Sentinel-2 L2A search settings (AWS Earth Search STAC - open, no API key required)
STAC_URL = "https://earth-search.aws.element84.com/v1"
STAC_COLLECTION = "sentinel-2-l2a"
DATE_RANGE = "2025-01-01T00:00:00Z/2026-06-30T23:59:59Z"
MAX_CLOUD_COVER = 15.0

# Classification label scheme
CLASSES = {
    0: "Water Bodies",
    1: "Vegetation & Open Space",
    2: "Formal Urban / Planned Built-up",
    3: "Informal Neighbourhood (High Likelihood)",
}

CLASS_COLORS = {
    0: "#1f78b4",  # blue
    1: "#33a02c",  # green
    2: "#b0b0b0",  # neutral gray
    3: "#e31a1c",  # crimson red
}

# Minimum polygon area (in sq. meters) for reporting mapped informal neighbourhood patches
MIN_INFORMAL_PATCH_M2 = 5000.0  # 0.5 hectares (50 Sentinel-2 pixels)

RANDOM_SEED = 42
