import { describe, expect, it } from "vitest";
import {
  buildKycCsvTemplate,
  buildOsmAuditGeoJsonString,
  buildOsmIdEditorUrl,
  ETHICAL_CHARTER_PRINCIPLES,
  KYC_SURVEY_COLUMNS,
} from "@/lib/fieldKit";

describe("field-kit blank templates", () => {
  it("exports a header-only Kobo/ODK CSV with zero fake rows and zero PII columns", () => {
    const csv = buildKycCsvTemplate();
    const lines = csv.trimEnd().split("\n");
    expect(lines).toHaveLength(1);
    const cols = lines[0].split(",");
    expect(cols).toEqual(KYC_SURVEY_COLUMNS);
    expect(cols).toContain("consent_obtained");
    expect(cols).toContain("public_toilets_working_seats");
    expect(cols).toContain("osm_toilet_gap_verified");
    expect(cols).toContain("flood_waterline_height_cm");
    expect(cols).toContain("ambulance_access");
    expect(cols).toContain("priority_request_1");

    const joined = cols.join(" ").toLowerCase();
    expect(joined).not.toContain("aadhaar");
    expect(joined).not.toContain("phone");
    expect(joined).not.toContain("household_name");
  });

  it("exports a valid blank RFC 7946 GeoJSON FeatureCollection with OSM tag hints", () => {
    const raw = buildOsmAuditGeoJsonString();
    const obj = JSON.parse(raw);
    expect(obj.type).toBe("FeatureCollection");
    expect(obj.features).toEqual([]);
    expect(obj.metadata.template_status).toBe("blank");
    expect(obj.metadata.zero_fabricated_data).toBe(true);

    const hints = obj.metadata.osm_tag_hints;
    expect(hints).toHaveProperty("amenity=toilets");
    expect(hints).toHaveProperty("amenity=drinking_water");
    expect(hints).toHaveProperty("fee");
    expect(hints).toHaveProperty("opening_hours");
    expect(hints).toHaveProperty("access");
  });

  it("builds valid OSM iD Editor URLs for default AOI and selected patch", () => {
    expect(buildOsmIdEditorUrl()).toBe("https://www.openstreetmap.org/edit?editor=id#map=15/13.06810/80.26800");
    expect(buildOsmIdEditorUrl(13.05807, 80.27129)).toBe(
      "https://www.openstreetmap.org/edit?editor=id#map=17/13.05807/80.27129"
    );
  });

  it("covers all 6 ethical charter pillars", () => {
    expect(ETHICAL_CHARTER_PRINCIPLES).toHaveLength(6);
  });
});
