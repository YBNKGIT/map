# Ground truth

Put independent evidence here, then run `python 08_validate_ground_truth.py` from the repo root.
The results appear on the Analytics page of the web app.

## Option 1: official boundaries

1. Open https://data.opencity.in/dataset/chennai-slums in a browser.
2. Download the **Chennai Slum Boundaries Map** (the site lists it as public domain).
3. Save the `.kml` or `.geojson` file in this folder.

Check the date of the boundaries. If they are much older than the 2026 satellite image, some
differences will be real change and not map errors.

## Option 2: label points yourself

1. Run `python 08_validate_ground_truth.py --make-sheet` to create `field_points.csv` (60 random points).
2. Open each `map_link` or visit the place, and fill `label` with `informal`, `not_informal` or `unsure`.
3. Ideally two people label separately. The sheet hides the map's own answer so it can't bias you.
