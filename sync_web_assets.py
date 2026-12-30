"""Copies generated pipeline outputs & demo PNG overlays into web/public/."""

import shutil
from pathlib import Path

BASE = Path(__file__).resolve().parent
WEB_PUB = BASE / "web" / "public"

def sync():
    demo_dst = WEB_PUB / "demo"
    out_dst = WEB_PUB / "outputs"
    demo_dst.mkdir(parents=True, exist_ok=True)
    out_dst.mkdir(parents=True, exist_ok=True)

    count = 0
    for p in (BASE / "demo").glob("overlay_*.png"):
        shutil.copy2(p, demo_dst / p.name)
        count += 1
    for pattern in ("*.png", "*.geojson", "*.csv", "*.json", "*.tif"):
        for p in (BASE / "outputs").glob(pattern):
            shutil.copy2(p, out_dst / p.name)
            count += 1
    print(f"Synced {count} asset files into {WEB_PUB}")

if __name__ == "__main__":
    sync()
