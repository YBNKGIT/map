import { describe, expect, it } from "vitest";

describe("field-points API", () => {
  it("returns all 60 blinded ground-truth points without model predictions", async () => {
    const { GET } = await import("@/app/api/field-points/route");
    const res = await GET();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.total).toBe(60);
    expect(data.points).toHaveLength(60);

    const first = data.points[0];
    expect(first.point).toBe(1);
    expect(typeof first.lat).toBe("number");
    expect(typeof first.lon).toBe("number");
    expect(first.map_link).toContain("google.com/maps");

    // Verify strictly blinded schema
    const keys = Object.keys(first).sort();
    expect(keys).toEqual(["label", "labelled_by", "lat", "lon", "map_link", "notes", "point"]);
    expect(first).not.toHaveProperty("patch_id");
    expect(first).not.toHaveProperty("isli");
    expect(first).not.toHaveProperty("predicted_class");
    expect(first).not.toHaveProperty("priority_score");
  });
});
