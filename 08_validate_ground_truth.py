"""
Step 8: Check the map against independent ground truth.

The accuracy in metrics.json only measures how well the Random Forest copies this project's own
ISLI rule. This script compares the map with outside evidence instead. It uses whatever it finds in
data/ground_truth/:

  *.kml / *.geojson   Official or surveyed settlement boundaries (polygons, WGS84).
  field_points.csv    Points a person has labelled. Create the blank sheet with:
                          python 08_validate_ground_truth.py --make-sheet

Then run:  python 08_validate_ground_truth.py
Result:    outputs/ground_truth_validation.json (also copied to web/public/outputs/)
           official_slums.geojson, the official areas inside the study area with their distance to
           water and mapped services, for the map layer in the web app.
"""

import argparse
import csv
import json
import math
import sys
import xml.etree.ElementTree as ET
from datetime import date
from pathlib import Path

import numpy as np
import pyproj
import rasterio
import shapely
from rasterio import features as rio_features
from shapely.geometry import Polygon, mapping, shape
from shapely.ops import transform as shp_transform

BASE = Path(__file__).resolve().parent
GT_DIR = BASE / "data" / "ground_truth"
SHEET = GT_DIR / "field_points.csv"
CLASS_MAP = BASE / "outputs" / "classification_map.tif"
RESULT_NAME = "ground_truth_validation.json"
SLUMS_NAME = "official_slums.geojson"
PATCHES = BASE / "outputs" / "informal_neighbourhoods_v3.geojson"
AMENITIES = BASE / "outputs" / "civic_amenities.geojson"
OSM_CONTEXT = BASE / "data" / "osm_context.geojson"
SERVICES = ("school", "hospital", "transit", "toilet")
FORMAL, INFORMAL = 2, 3
LABELS = {"informal", "not_informal", "unsure", ""}


def _ratio(a, b):
    return round(float(a) / float(b), 4) if b else None


def wilson(k, n, z=1.96):
    """95% confidence interval for a proportion; stays sensible for small samples."""
    if n == 0:
        return None
    p = k / n
    d = 1 + z * z / n
    mid = (p + z * z / (2 * n)) / d
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [round(max(0.0, mid - half), 4), round(min(1.0, mid + half), 4)]


def compare_masks(pred, truth, built):
    """Pixel agreement between predicted and true informal areas."""
    tp = int((pred & truth).sum())
    fp = int((pred & ~truth).sum())
    fn = int((~pred & truth).sum())
    precision = _ratio(tp, tp + fp)
    base_rate = _ratio((truth & built).sum(), built.sum())
    return {
        "precision": precision,
        "recall": _ratio(tp, tp + fn),
        "f1_score": _ratio(2 * tp, 2 * tp + fp + fn),
        "iou": _ratio(tp, tp + fp + fn),
        # Precision you would get by marking built-up pixels at random. The map must beat this.
        "random_guess_precision": base_rate,
        "true_positive_px": tp,
        "false_positive_px": fp,
        "false_negative_px": fn,
    }


def score_points(rows, informal_px, formal_px):
    """rows: (predicted_class, label). Points are sampled equally per class, so recall is area-weighted."""
    inf = [lab for cls, lab in rows if cls == INFORMAL and lab in ("informal", "not_informal")]
    formal = [lab for cls, lab in rows if cls == FORMAL and lab in ("informal", "not_informal")]
    if not inf or not formal:
        return None
    hit, missed = inf.count("informal"), formal.count("informal")
    found = informal_px * hit / len(inf)
    lost = formal_px * missed / len(formal)
    return {
        "labelled_points": len(inf) + len(formal),
        "unsure_points": sum(1 for _, lab in rows if lab == "unsure"),
        "precision": _ratio(hit, len(inf)),
        "precision_ci95": wilson(hit, len(inf)),
        "formal_points_actually_informal": _ratio(missed, len(formal)),
        "recall_area_weighted": _ratio(found, found + lost),
    }


def kml_polygons(root):
    def ring(node):
        text = node.findtext(".//{*}coordinates") if node is not None else None
        return [tuple(map(float, c.split(",")[:2])) for c in (text or "").split()]

    polys = []
    for node in root.findall(".//{*}Polygon"):
        outer = ring(node.find("{*}outerBoundaryIs"))
        holes = [h for h in map(ring, node.findall("{*}innerBoundaryIs")) if len(h) >= 4]
        if len(outer) >= 4:
            polys.append(Polygon(outer, holes))
    return polys


def read_kml_polygons(path):
    return kml_polygons(ET.parse(path).getroot())


def read_kml_places(path):
    """Named areas: (name, ward, geometry). One place can be made of several polygons."""
    places = []
    for mark in ET.parse(path).getroot().findall(".//{*}Placemark"):
        polys = kml_polygons(mark)
        if polys:
            info = {d.get("name"): (d.text or "").strip() for d in mark.iter() if d.tag.endswith("SimpleData")}
            geom = shapely.union_all([p.buffer(0) for p in polys])
            ward = info.get("WARD_NO", "")
            places.append((info.get("SLUM_NAME") or "Unnamed", ward.split(".")[0] or None, geom))
    return places


def haversine_m(lat1, lon1, lat2, lon2):
    """Same distance formula as 07_enrich_v3.py, so slums and patches are comparable."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371000.0 * math.asin(math.sqrt(a))


def service_facts(lat, lon, amenities):
    nearest, missing = {}, []
    for cat in SERVICES:
        dists = [haversine_m(lat, lon, y, x) for c, x, y in amenities if c == cat]
        nearest[cat] = round(min(dists)) if dists else None
        if not dists or min(dists) > 500:
            missing.append(cat)
    return nearest, missing


def read_geojson_polygons(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    geoms = [f["geometry"] for f in data.get("features", []) if f.get("geometry")]
    return [shape(g) for g in geoms if g["type"] in ("Polygon", "MultiPolygon")]


def load_polygons():
    polys, sources = [], []
    for path in sorted(GT_DIR.glob("*")):
        ext = path.suffix.lower()
        if ext == ".kml":
            found = read_kml_polygons(path)
        elif ext in (".geojson", ".json"):
            found = read_geojson_polygons(path)
        else:
            continue
        print(f"{path.name}: {len(found)} polygons")
        if not found:
            print("  No boundaries in this file (point-only files can't be used here).")
            continue
        polys += [g if g.is_valid else g.buffer(0) for g in found]
        sources.append(path.name)
    return polys, sources


def make_sheet(per_class=30, seed=42):
    if SHEET.exists():
        sys.exit(f"{SHEET} already exists. Move it first so no labels are lost.")
    with rasterio.open(CLASS_MAP) as src:
        cls, transform, crs = src.read(1), src.transform, src.crs
    rng = np.random.default_rng(seed)
    to_wgs = pyproj.Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform
    picks = []
    for c in (INFORMAL, FORMAL):
        idx = np.argwhere(cls == c)
        picks += [tuple(rc) for rc in idx[rng.choice(len(idx), per_class, replace=False)]]
    rng.shuffle(picks)
    GT_DIR.mkdir(parents=True, exist_ok=True)
    with SHEET.open("w", newline="", encoding="utf-8") as fh:
        out = csv.writer(fh)
        out.writerow(["point", "lat", "lon", "map_link", "label", "labelled_by", "notes"])
        for i, (r, c) in enumerate(picks, 1):
            lon, lat = to_wgs(*rasterio.transform.xy(transform, int(r), int(c)))
            link = f"https://www.google.com/maps?q={lat:.6f},{lon:.6f}&t=k&z=19"
            out.writerow([i, f"{lat:.6f}", f"{lon:.6f}", link, "", "", ""])
    print(f"Wrote {len(picks)} points to {SHEET}")
    print("Fill 'label' with informal, not_informal or unsure. The map's own answer is left out on purpose.")


def read_points(cls, transform, crs):
    if not SHEET.exists():
        return []
    to_utm = pyproj.Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
    rows = []
    with SHEET.open(newline="", encoding="utf-8-sig") as fh:
        for rec in csv.DictReader(fh):
            label = (rec.get("label") or "").strip().lower().replace(" ", "_")
            if label not in LABELS:
                sys.exit(f"Point {rec.get('point')}: unknown label '{label}'. Use informal, not_informal or unsure.")
            if not label:
                continue
            r, c = rasterio.transform.rowcol(transform, *to_utm(float(rec["lon"]), float(rec["lat"])))
            if 0 <= r < cls.shape[0] and 0 <= c < cls.shape[1]:
                rows.append((int(cls[r, c]), label))
    return rows


def describe_places(cls, transform, crs):
    """Official areas in the study area, with facts that do not depend on the model."""
    to_utm = pyproj.Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
    data = json.loads(AMENITIES.read_text(encoding="utf-8"))
    amenities = [(f["properties"]["category"], *f["geometry"]["coordinates"]) for f in data["features"]]
    context = json.loads(OSM_CONTEXT.read_text(encoding="utf-8"))["features"]
    water = shapely.union_all([
        shp_transform(to_utm, shape(f["geometry"])) for f in context
        if f["properties"].get("waterway") or f["properties"].get("natural") == "water"
    ])
    features = []
    for path in sorted(GT_DIR.glob("*.kml")):
        for name, ward, geom in read_kml_places(path):
            utm = shp_transform(to_utm, geom)
            mask = rio_features.rasterize([(mapping(utm), 1)], out_shape=cls.shape, transform=transform, dtype=np.uint8) > 0
            if not mask.any():
                continue
            lon, lat = geom.centroid.x, geom.centroid.y
            col, row = ~transform * to_utm(lon, lat)
            inside = 0 <= row < cls.shape[0] and 0 <= col < cls.shape[1]
            # Services were only collected inside the study area, so skip areas centred outside it.
            nearest, missing = service_facts(lat, lon, amenities) if inside else (None, None)
            features.append({
                "type": "Feature",
                "geometry": json.loads(shapely.to_geojson(shapely.set_precision(geom, 1e-6))),
                "properties": {
                    "name": name, "ward": ward, "area_ha": round(utm.area / 1e4, 2),
                    "centroid_lat": round(lat, 5), "centroid_lon": round(lon, 5),
                    "dist_water_m": round(utm.distance(water)),
                    "nearest_service_m": nearest, "missing_services_500m": missing,
                    "found_by_model_pct": round(float((cls[mask] == INFORMAL).mean()) * 100, 1),
                },
            })
    features.sort(key=lambda f: -f["properties"]["area_ha"])
    for i, f in enumerate(features, 1):
        f["properties"]["slum_id"] = f"OFF-{i:02d}"
    return {"type": "FeatureCollection", "features": features}


def patch_matches(truth, transform, crs):
    """Share of each mapped patch that lies inside an official boundary."""
    to_utm = pyproj.Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
    out = {}
    for f in json.loads(PATCHES.read_text(encoding="utf-8"))["features"]:
        geom = mapping(shp_transform(to_utm, shape(f["geometry"])))
        mask = rio_features.rasterize([(geom, 1)], out_shape=truth.shape, transform=transform, dtype=np.uint8) > 0
        out[f["properties"]["patch_id"]] = round(float(truth[mask].mean()) * 100, 1)
    return out


def save(name, data, indent=None):
    text = json.dumps(data, indent=indent, ensure_ascii=False)
    for folder in (BASE / "outputs", BASE / "web" / "public" / "outputs"):
        (folder / name).write_text(text, encoding="utf-8")


def validate():
    with rasterio.open(CLASS_MAP) as src:
        cls, transform, crs = src.read(1), src.transform, src.crs
    pred, built = cls == INFORMAL, np.isin(cls, (FORMAL, INFORMAL))
    result = {"checked_on": date.today().isoformat()}

    polys, sources = load_polygons() if GT_DIR.exists() else ([], [])
    if polys:
        to_utm = pyproj.Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
        shapes = [(mapping(shp_transform(to_utm, g)), 1) for g in polys if not g.is_empty]
        truth = rio_features.rasterize(shapes, out_shape=cls.shape, transform=transform, dtype=np.uint8).astype(bool)
        if truth.any():
            result["boundaries"] = {
                "sources": sources,
                "area_in_study_km2": round(float(truth.sum()) * abs(transform.a * transform.e) / 1e6, 3),
                **compare_masks(pred, truth, built),
            }
            result["patch_match_pct"] = patch_matches(truth, transform, crs)
            places = describe_places(cls, transform, crs)
            if places["features"]:
                save(SLUMS_NAME, places)
        else:
            print("None of the boundaries fall inside the study area.")

    points = score_points(read_points(cls, transform, crs), int(pred.sum()), int((cls == FORMAL).sum()))
    if points:
        result["points"] = points

    if len(result) == 1:
        sys.exit(f"No usable ground truth in {GT_DIR}. See the top of this script.")
    save(RESULT_NAME, result, indent=2)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Check the map against independent ground truth.")
    ap.add_argument("--make-sheet", action="store_true", help="create a blank sheet of 60 points to label")
    make_sheet() if ap.parse_args().make_sheet else validate()
