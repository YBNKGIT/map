export type PriorityTier = "Critical" | "High" | "Moderate";

export interface PatchProperties {
  patch_id: string;
  nearest_locality: string;
  area_ha: number;
  area_sq_km: number;
  pct_of_aoi: number;
  mean_isli: number;
  mean_ndvi: number;
  mean_ndbi: number;
  min_dist_water_m: number;
  min_dist_rail_m: number;
  centroid_lat: number;
  centroid_lon: number;
  persistence_pct: number;
  mean_dndbi: number;
  pct_within_100m_water: number;
  priority_score: number;
  priority_tier: PriorityTier;
  elevation_m?: number | null;
  flood_risk_level?: "High" | "Moderate" | "Low";
  nearest_service_m?: Record<string, number | null>;
  services_within_500m?: Record<string, number>;
  missing_services_500m?: string[];
  service_gap_count?: number;
  commercial_features_250m?: number;
  landuse_check?: string;
  ndbi_2025?: number;
  ndbi_2026?: number;
  growth_trend?: string;
  /** Share of the patch inside an official slum boundary (0-100). Missing if never checked. */
  official_match_pct?: number;
}

export interface PatchFeature {
  type: "Feature";
  properties: PatchProperties;
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: any;
  };
}

export interface OfficialSlumFeature {
  type: "Feature";
  properties: {
    slum_id: string;
    name: string;
    ward: string | null;
    area_ha: number;
    centroid_lat: number;
    centroid_lon: number;
    dist_water_m: number;
    /** null when the area is centred outside the study area, where services were not collected. */
    nearest_service_m: Record<string, number | null> | null;
    missing_services_500m: string[] | null;
    found_by_model_pct: number;
  };
  geometry: { type: "Polygon" | "MultiPolygon"; coordinates: any };
}

export interface AmenityFeature {
  type: "Feature";
  properties: {
    category: "school" | "hospital" | "transit" | "toilet";
    name: string;
    subtype: string;
  };
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
}

export interface FieldNote {
  id: string;
  patchId: string;
  author: string;
  text: string;
  verifiedStatus: "unverified" | "confirmed" | "needs_review";
  createdAt: string;
}

export interface GroundTruth {
  checked_on: string;
  patch_match_pct?: Record<string, number>;
  boundaries?: {
    sources: string[];
    area_in_study_km2: number;
    precision: number | null;
    recall: number | null;
    random_guess_precision: number | null;
  };
  points?: {
    labelled_points: number;
    precision: number | null;
    precision_ci95: [number, number] | null;
    recall_area_weighted: number | null;
  };
}

export interface PublicConfig {
  mapboxToken: string;
  maptilerKey: string;
  hasAI: boolean;
  aiProvider: "gemini" | "openai" | "groq" | "offline";
  hasWeatherKey: boolean;
}
