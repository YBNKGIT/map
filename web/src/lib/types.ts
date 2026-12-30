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
}

export interface PatchFeature {
  type: "Feature";
  properties: PatchProperties;
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: any;
  };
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

export interface PublicConfig {
  mapboxToken: string;
  maptilerKey: string;
  hasAI: boolean;
  aiProvider: "gemini" | "openai" | "offline";
  hasWeatherKey: boolean;
}
