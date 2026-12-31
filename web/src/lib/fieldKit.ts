export interface FieldSchemaItem {
  column: string;
  section: string;
  type: "date" | "text" | "number" | "select_one" | "select_multiple" | "geopoint";
  required?: boolean;
  hint: string;
}

export const KYC_SCHEMA_GUIDE: FieldSchemaItem[] = [
  { column: "survey_id", section: "Admin", type: "text", hint: "Team-assigned non-PII code (e.g. blank until collected)" },
  { column: "enumeration_date", section: "Team", type: "date", required: true, hint: "YYYY-MM-DD" },
  { column: "enumerator_team", section: "Team", type: "text", required: true, hint: "Team or federation initials only" },
  { column: "patch_id_or_blank", section: "Location", type: "text", hint: "INF-01..INF-35 or leave blank for new settlement" },
  { column: "settlement_label", section: "Location", type: "text", hint: "Community-used locality name" },
  { column: "centroid_lat", section: "Location", type: "geopoint", hint: "Decimal degrees (WGS84)" },
  { column: "centroid_lon", section: "Location", type: "geopoint", hint: "Decimal degrees (WGS84)" },
  { column: "gps_accuracy_m", section: "Location", type: "number", hint: "Device horizontal accuracy in meters" },
  { column: "consent_obtained", section: "Consent", type: "select_one", required: true, hint: "yes | no (STOP immediately if no)" },
  { column: "consent_method", section: "Consent", type: "select_one", required: true, hint: "community_rep | verbal_witnessed | written" },
  { column: "consent_language", section: "Consent", type: "select_one", hint: "tamil | english | other" },
  { column: "structure_roof_type", section: "Structures", type: "select_multiple", hint: "rcc | gi_tin | asbestos | thatch_tarp | tile | mixed" },
  { column: "structure_floors", section: "Structures", type: "text", hint: "Typical range (e.g. G, G+1, G+2)" },
  { column: "tenure_status", section: "Tenure", type: "select_one", hint: "patta | tnuhdb_allotment | informal_rental | non_notified | disputed | undisclosed" },
  { column: "eviction_notice_reported", section: "Tenure", type: "select_one", hint: "yes | no | unsure" },
  { column: "water_source_primary", section: "Water", type: "select_multiple", hint: "piped_shared | piped_home | handpump_borewell | tanker | standpost | bottled | other" },
  { column: "water_supply_hours_per_day", section: "Water", type: "number", hint: "Average hours per supply day" },
  { column: "water_supply_days_per_week", section: "Water", type: "number", hint: "0 to 7" },
  { column: "water_queue_minutes", section: "Water", type: "number", hint: "Typical wait time in minutes" },
  { column: "water_quality_note", section: "Water", type: "select_one", hint: "clear | discoloured_odour | irregular_pressure | mixed" },
  { column: "public_toilets_total_observed", section: "Sanitation", type: "number", hint: "All public/community toilet blocks observed" },
  { column: "public_toilets_working_seats", section: "Sanitation", type: "number", hint: "Count of usable, functional seats" },
  { column: "public_toilets_nonfunctional_blocks", section: "Sanitation", type: "number", hint: "Locked, broken, or unusable blocks" },
  { column: "toilet_fee_inr", section: "Sanitation", type: "text", hint: "0 for free, or fee per use in INR" },
  { column: "toilet_opening_hours", section: "Sanitation", type: "text", hint: "OSM format e.g. 24/7 or 05:00-22:00" },
  { column: "toilet_operator", section: "Sanitation", type: "select_one", hint: "gcc | community | private | ngo | unclear" },
  { column: "toilet_water_lighting", section: "Sanitation", type: "select_one", hint: "both | water_only | light_only | neither" },
  { column: "osm_toilet_gap_verified", section: "Sanitation", type: "select_one", hint: "confirmed_gap | unmapped_toilet_found | partial | not_checked" },
  { column: "drainage_type", section: "Drainage", type: "select_multiple", hint: "none_earthen | open_concrete | covered_storm | blocked_overflow | sewage_mixed" },
  { column: "flood_waterline_height_cm", section: "Drainage", type: "number", hint: "Measured wall mark height in cm" },
  { column: "flood_event_year", section: "Drainage", type: "text", hint: "Event/year noted by residents (e.g. Dec 2023)" },
  { column: "waterlogging_duration_hours", section: "Drainage", type: "number", hint: "Hours water remains after heavy rain" },
  { column: "street_lighting_status", section: "Access", type: "select_one", hint: "most_lanes | partial | few_or_none" },
  { column: "lights_working_count", section: "Access", type: "number", hint: "Observed working poles/fixtures" },
  { column: "lights_broken_count", section: "Access", type: "number", hint: "Observed dark or broken fixtures" },
  { column: "narrowest_lane_width_m", section: "Access", type: "number", hint: "Approximate narrowest access lane in meters" },
  { column: "ambulance_access", section: "Access", type: "select_one", hint: "full_vehicle | two_wheeler_handcart | blocked" },
  { column: "priority_request_1", section: "Priorities", type: "text", hint: "Top community-stated request" },
  { column: "priority_request_2", section: "Priorities", type: "text", hint: "Second community-stated request" },
  { column: "priority_request_3", section: "Priorities", type: "text", hint: "Third community-stated request" },
  { column: "field_notes_non_pii", section: "Notes", type: "text", hint: "Non-identifying infrastructure notes only" },
];

export const KYC_SURVEY_COLUMNS: string[] = KYC_SCHEMA_GUIDE.map((item) => item.column);

export function buildKycCsvTemplate(): string {
  return `${KYC_SURVEY_COLUMNS.join(",")}\n`;
}

export interface OsmTagHint {
  tag: string;
  values: string;
  purpose: string;
}

export const OSM_TAG_HINTS: OsmTagHint[] = [
  { tag: "amenity=toilets", values: "toilets", purpose: "Public or community toilet block (point or building polygon)" },
  { tag: "amenity=drinking_water", values: "drinking_water", purpose: "Public tap, handpump, standpost, or Metro Water kiosk" },
  { tag: "fee", values: "yes | no", purpose: "Whether a user fee is charged (optional charge=INR value)" },
  { tag: "opening_hours", values: "24/7 | 05:00-22:00", purpose: "Verified daily operating hours in OSM format" },
  { tag: "access", values: "yes | customers | private | permissive | no", purpose: "Who can physically use the toilet or water point" },
  { tag: "wheelchair", values: "yes | limited | no", purpose: "Step-free accessibility for wheelchair users" },
  { tag: "female / male / unisex", values: "yes | no", purpose: "Separate safe facilities or unisex stall availability" },
  { tag: "operator", values: "GCC | Community | NGO | ...", purpose: "Agency or resident group maintaining the facility" },
  { tag: "operational_status", values: "operational | closed | broken", purpose: "Distinguish working vs. locked/non-functional blocks" },
  { tag: "survey_consent_verified", values: "yes", purpose: "Local QA flag confirming community permission before upload" },
];

export function buildOsmAuditGeoJsonTemplate() {
  return {
    type: "FeatureCollection" as const,
    name: "chennai_osm_toilet_water_audit_template",
    metadata: {
      template_status: "blank",
      zero_fabricated_data: true,
      aoi: "Central Chennai (Cooum River & Buckingham Canal Corridor)",
      aoi_bbox_wgs84: [80.2495, 13.05, 80.2865, 13.0862],
      crs_note: "RFC 7946 GeoJSON — coordinates must be [longitude, latitude] in WGS84 (EPSG:4326).",
      instructions:
        "Add Point features strictly after obtaining informed community consent and physically verifying each location. Do not include household names, phone numbers, or ID numbers.",
      required_tags_by_poi: {
        public_toilet: ["amenity=toilets", "fee", "opening_hours", "access"],
        drinking_water: ["amenity=drinking_water", "fee", "opening_hours", "access"],
      },
      osm_tag_hints: {
        "amenity=toilets": "Public or community toilet block",
        "amenity=drinking_water": "Public drinking water tap, kiosk, or standpost",
        fee: "yes | no (add charge='5 INR' if paid)",
        opening_hours: "e.g. 24/7 or Mo-Su 05:00-22:00",
        access: "yes | permissive | customers | private | no",
        wheelchair: "yes | limited | no",
        female: "yes | no",
        male: "yes | no",
        unisex: "yes | no",
        operator: "GCC | Community | Private | NGO | Unknown",
        operational_status: "operational | broken | closed",
        drinking_water: "yes | no (water availability inside toilet)",
        lit: "yes | no",
        patch_id: "Optional INF-01..INF-35 reference or blank",
        check_date: "YYYY-MM-DD",
        survey_consent_verified: "yes (required before any OSM upload)",
        source_note: "e.g. community_field_audit",
      },
    },
    features: [] as Array<never>,
  };
}

export function buildOsmAuditGeoJsonString(): string {
  return JSON.stringify(buildOsmAuditGeoJsonTemplate(), null, 2) + "\n";
}

export function buildOsmIdEditorUrl(lat?: number | null, lon?: number | null): string {
  if (typeof lat === "number" && Number.isFinite(lat) && typeof lon === "number" && Number.isFinite(lon)) {
    return `https://www.openstreetmap.org/edit?editor=id#map=17/${lat.toFixed(5)}/${lon.toFixed(5)}`;
  }
  return "https://www.openstreetmap.org/edit?editor=id#map=15/13.06810/80.26800";
}

export interface CharterPrinciple {
  number: string;
  title: string;
  pillar: string;
  tone: "teal" | "amber" | "rose" | "slate";
  body: string;
  checklist: string;
}

export const ETHICAL_CHARTER_PRINCIPLES: CharterPrinciple[] = [
  {
    number: "01",
    title: "Informed Community Consent",
    pillar: "SDI / HOT Core",
    tone: "teal",
    body: "Every survey or POI audit begins with free, prior, and informed consent from community leaders and participating residents in Tamil or their preferred language. If consent is declined, stop immediately.",
    checklist: "Confirm purpose, data use, and right to opt out before recording any note or waypoint.",
  },
  {
    number: "02",
    title: "No Forced Evictions or Punitive Targeting",
    pillar: "Missing Maps Non-Harm",
    tone: "rose",
    body: "This atlas exists strictly to highlight equitable service gaps — public toilets, water, drainage, lighting, and emergency access. Never collect or share layers intended for evictions, demolitions, or enforcement raids.",
    checklist: "Assess displacement or policing risk before publishing exact boundaries or sensitive sites to open platforms.",
  },
  {
    number: "03",
    title: "Household Privacy & Anonymization",
    pillar: "Data Minimization",
    tone: "slate",
    body: "Record settlement-scale infrastructure facts only. Zero household names, phone numbers, Aadhaar/government ID numbers, door-level income figures, or identifiable photos of residents or children.",
    checklist: "Aggregated counts and public facility locations only; scrub EXIF metadata before archiving photos.",
  },
  {
    number: "04",
    title: "Community Ownership & Data Return",
    pillar: "Know Your City (SDI)",
    tone: "amber",
    body: "Resident federations and local communities are co-owners of data gathered about their neighbourhood — not passive subjects. Findings must be returned in plain language (and Tamil) prior to external release.",
    checklist: "Hold a validation readout so residents can correct errors or withhold sensitive locations from OSM.",
  },
  {
    number: "05",
    title: "Open-Data Coverage Caveats",
    pillar: "Scientific Honesty",
    tone: "slate",
    body: "Satellite ISLI scores and OpenStreetMap gaps are screening proxies, not ground truth. A 'missing toilet within 500 m' means unmapped on OSM — not proof that no facility exists. Commercial roofs frequently confound satellite models.",
    checklist: "Label field-verified facts separately from model estimates and OSM extracts in every brief.",
  },
  {
    number: "06",
    title: "Mandatory GCC & TNUHDB Legal Verification",
    pillar: "Institutional Governance",
    tone: "rose",
    body: "Neither satellite polygons nor OSM tags carry legal standing for tenure, patta status, ward limits, or eviction/resettlement decisions. Official Greater Chennai Corporation (GCC) and TNUHDB records are mandatory for legal verification.",
    checklist: "Cross-check notified/non-notified status with GCC, TNUHDB, and community representatives before policy citation.",
  },
];
