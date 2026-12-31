"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import type { AmenityFeature, OfficialSlumFeature, PatchFeature } from "@/lib/types";

interface Props {
  patches: PatchFeature[];
  selectedId: string;
  onSelect: (id: string) => void;
  bounds: [[number, number], [number, number]];
  aoiBbox: [[number, number], [number, number]];
  waterways: any;
  railways: any;
  amenities: AmenityFeature[];
  amenityFilter: string;
  officialSlums: OfficialSlumFeature[];
  showOfficial: boolean;
  basemap: "light" | "osm" | "sat";
  overlay: string;
  opacity: number;
  corridors: string;
  swipeOn: boolean;
  mapboxToken: string;
  maptilerKey: string;
  tourTarget?: { lat: number; lon: number; zoom: number } | null;
  resetSignal?: string | null;
}

const AMENITY_COLORS: Record<string, string> = {
  school: "#2563eb",
  hospital: "#dc2626",
  transit: "#0f766e",
  toilet: "#9333ea",
};

export const OFFICIAL_COLOR = "#be185d";
const SERVICE_LABELS: Record<string, string> = { school: "School", hospital: "Hospital", transit: "Transit", toilet: "Public toilet" };

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function slumPopup(p: OfficialSlumFeature["properties"]) {
  const services = p.nearest_service_m
    ? Object.entries(SERVICE_LABELS)
        .map(([k, label]) => {
          const d = p.nearest_service_m![k];
          const missing = p.missing_services_500m?.includes(k);
          return `<div class="r-row"><span>${label}</span><b${missing ? ' style="color:#b3261e"' : ""}>${d == null ? "none mapped" : `${d} m`}</b></div>`;
        })
        .join("")
    : `<div class="r-row"><span>Services</span><b>outside survey area</b></div>`;
  return `<div style="min-width:190px"><b style="font-size:13px">${escapeHtml(p.name)}</b>
    <div style="font-size:11px;color:#5d6763;margin-bottom:4px">Official slum list${p.ward ? ` • Ward ${escapeHtml(p.ward)}` : ""} • ${p.area_ha} ha</div>
    <div class="r-row"><span>Nearest water</span><b>${p.dist_water_m} m</b></div>${services}
    <div class="r-row"><span>Found by our model</span><b>${p.found_by_model_pct}%</b></div></div>`;
}

export default function ChennaiMap(props: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const overlayLayerRef = useRef<L.ImageOverlay | null>(null);
  const currentOverlayNameRef = useRef<string>("none");
  const polyLayerRef = useRef<L.GeoJSON | null>(null);
  const dotGroupRef = useRef<L.LayerGroup | null>(null);
  const amenityGroupRef = useRef<L.LayerGroup | null>(null);
  const waterLayerRef = useRef<L.GeoJSON | null>(null);
  const railLayerRef = useRef<L.GeoJSON | null>(null);
  const calloutRef = useRef<L.Marker | null>(null);
  const officialLayerRef = useRef<L.GeoJSON | null>(null);
  const swipeFracRef = useRef(0.5);
  const swipeHandleRef = useRef<HTMLDivElement>(null);
  const swipeOnRef = useRef(props.swipeOn);
  swipeOnRef.current = props.swipeOn;

  function applySwipeClip() {
    const map = mapRef.current;
    const handle = swipeHandleRef.current;
    const wrap = containerRef.current;
    if (!map || !wrap) return;
    const pane = map.getPane("swipePane");
    if (!pane) return;
    if (!swipeOnRef.current) {
      pane.style.clipPath = "none";
      return;
    }
    const w = wrap.clientWidth;
    const x = Math.max(0, Math.min(w, w * swipeFracRef.current));
    if (handle) handle.style.left = `${x}px`;
    const nw = map.containerPointToLayerPoint([x, 0]);
    const se = map.containerPointToLayerPoint([w, wrap.clientHeight]);
    pane.style.clipPath = `polygon(${nw.x}px -5000px, ${se.x + 5000}px -5000px, ${se.x + 5000}px 5000px, ${nw.x}px 5000px)`;
  }

  function centerDefault(map: L.Map) {
    const size = map.getSize();
    if (size.x > 0 && size.x < 600) {
      map.setView([13.0695, 80.268], 12.75);
      return;
    }
    map.setView([13.0715, 80.268], 13.75);
    if (size.y < 360) map.setView([13.0765, 80.268], 13.25);
  }

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: true,
      zoomSnap: 0.25,
      minZoom: 12,
      maxZoom: 19,
      maxBounds: [[12.96, 80.14], [13.18, 80.36]],
      maxBoundsViscosity: 0.85,
      scrollWheelZoom: false,
    });
    centerDefault(map);
    map.zoomControl.setPosition("topright");

    map.createPane("swipePane");
    map.getPane("swipePane")!.style.zIndex = "410";
    // Above the patch polygons, below the patch markers.
    map.createPane("officialPane");
    map.getPane("officialPane")!.style.zIndex = "450";
    map.createPane("calloutPane");
    map.getPane("calloutPane")!.style.zIndex = "650";

    L.rectangle(props.aoiBbox, {
      color: "#111315",
      weight: 1.2,
      dashArray: "6,6",
      fill: false,
      opacity: 0.22,
      interactive: false,
    }).addTo(map);

    waterLayerRef.current = L.geoJSON(props.waterways, {
      style: { color: "#38bdf8", weight: 1.8, opacity: 0.55 },
      interactive: false,
    });
    railLayerRef.current = L.geoJSON(props.railways, {
      style: { color: "#64748b", weight: 1.3, dashArray: "4,4", opacity: 0.5 },
      interactive: false,
    });
    dotGroupRef.current = L.layerGroup().addTo(map);
    amenityGroupRef.current = L.layerGroup().addTo(map);

    map.on("move zoom resize", applySwipeClip);
    mapRef.current = map;

    // Ensure tiles fill correctly on mobile/orientation/container resizes
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
      applySwipeClip();
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset signal from sidebar brand/CH click
  useEffect(() => {
    if (!props.resetSignal || !mapRef.current) return;
    centerDefault(mapRef.current);
  }, [props.resetSignal]);

  // Update basemap
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (baseLayerRef.current) map.removeLayer(baseLayerRef.current);

    let url = "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";
    let opts: L.TileLayerOptions = { maxZoom: 20, detectRetina: true, attribution: "© OpenStreetMap • © CARTO" };

    if (props.mapboxToken) {
      const style =
        props.basemap === "sat"
          ? "satellite-streets-v12"
          : props.basemap === "osm"
            ? "streets-v12"
            : "light-v11";
      url = `https://api.mapbox.com/styles/v1/mapbox/${style}/tiles/512/{z}/{x}/{y}@2x?access_token=${encodeURIComponent(props.mapboxToken)}`;
      opts = { tileSize: 512, zoomOffset: -1, maxZoom: 20, attribution: "© Mapbox © OpenStreetMap" };
    } else if (props.maptilerKey) {
      const style =
        props.basemap === "sat" ? "hybrid" : props.basemap === "osm" ? "streets-v2-light" : "dataviz-light";
      url = `https://api.maptiler.com/maps/${style}/256/{z}/{x}/{y}@2x.${props.basemap === "sat" ? "jpg" : "png"}?key=${encodeURIComponent(props.maptilerKey)}`;
      opts = { maxZoom: 20, attribution: "© MapTiler © OpenStreetMap" };
    } else if (props.basemap === "sat") {
      url = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
      opts = { maxZoom: 19, attribution: "Esri World Imagery" };
    } else if (props.basemap === "osm") {
      url = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
      opts = { maxZoom: 19, detectRetina: true, attribution: "© OpenStreetMap contributors" };
    }

    baseLayerRef.current = L.tileLayer(url, opts).addTo(map);
  }, [props.basemap, props.mapboxToken, props.maptilerKey]);

  // Create/swap overlay only when overlay name changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (currentOverlayNameRef.current !== props.overlay) {
      if (overlayLayerRef.current) {
        map.removeLayer(overlayLayerRef.current);
        overlayLayerRef.current = null;
      }
      if (props.overlay && props.overlay !== "none") {
        overlayLayerRef.current = L.imageOverlay(`/demo/overlay_${props.overlay}.png`, props.bounds, {
          opacity: props.opacity,
          pane: "swipePane",
        }).addTo(map);
      }
      currentOverlayNameRef.current = props.overlay;
    }
    applySwipeClip();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.overlay, props.swipeOn]);

  // Update opacity in place without recreating ImageOverlay
  useEffect(() => {
    if (overlayLayerRef.current) overlayLayerRef.current.setOpacity(props.opacity);
  }, [props.opacity]);

  // Update corridors
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !waterLayerRef.current || !railLayerRef.current) return;
    if (props.corridors === "both" || props.corridors === "water") waterLayerRef.current.addTo(map);
    else map.removeLayer(waterLayerRef.current);
    if (props.corridors === "both" || props.corridors === "rail") railLayerRef.current.addTo(map);
    else map.removeLayer(railLayerRef.current);
  }, [props.corridors]);

  // Update civic amenities
  useEffect(() => {
    const grp = amenityGroupRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!props.amenityFilter || props.amenityFilter === "none") return;
    for (const a of props.amenities) {
      const cat = a.properties.category;
      if (props.amenityFilter !== "all" && cat !== props.amenityFilter) continue;
      const [lon, lat] = a.geometry.coordinates;
      L.circleMarker([lat, lon], {
        radius: 4.5,
        color: "#fff",
        weight: 1.2,
        fillColor: AMENITY_COLORS[cat] || "#475569",
        fillOpacity: 0.92,
      })
        .bindTooltip(`<b>${cat.toUpperCase()}</b>: ${a.properties.name}`, { direction: "top" })
        .addTo(grp);
    }
  }, [props.amenities, props.amenityFilter]);

  // Official slum boundaries
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    officialLayerRef.current?.remove();
    officialLayerRef.current = null;
    if (!props.showOfficial || !props.officialSlums.length) return;
    officialLayerRef.current = L.geoJSON(
      { type: "FeatureCollection", features: props.officialSlums } as any,
      {
        pane: "officialPane",
        style: { color: OFFICIAL_COLOR, weight: 2, fillColor: OFFICIAL_COLOR, fillOpacity: 0.35 },
        onEachFeature: (f: any, layer) => {
          layer.bindTooltip(escapeHtml(f.properties.name), { sticky: true });
          // Keep the popup clear of the filter bar.
          layer.bindPopup(slumPopup(f.properties), { autoPanPaddingTopLeft: [20, 80], autoPanPaddingBottomRight: [70, 50] });
        },
      }
    ).addTo(map);
  }, [props.officialSlums, props.showOfficial]);

  // Update patches, glowing dots & dark callout
  useEffect(() => {
    const map = mapRef.current;
    const dotGroup = dotGroupRef.current;
    if (!map || !dotGroup) return;

    if (polyLayerRef.current) map.removeLayer(polyLayerRef.current);
    dotGroup.clearLayers();
    if (calloutRef.current) {
      map.removeLayer(calloutRef.current);
      calloutRef.current = null;
    }

    polyLayerRef.current = L.geoJSON(
      { type: "FeatureCollection", features: props.patches } as any,
      {
        style: (f: any) => {
          const p = f.properties;
          const isSel = p.patch_id === props.selectedId;
          return {
            color: isSel ? "#111315" : p.priority_tier === "Critical" ? "#dc4c3e" : "#eea923",
            weight: isSel ? 2.4 : 0,
            opacity: isSel ? 0.9 : 0,
            fillColor: p.priority_tier === "Critical" ? "#dc4c3e" : "#eea923",
            fillOpacity: isSel ? 0.16 : 0,
          };
        },
        onEachFeature: (f: any, layer) => {
          const p = f.properties;
          layer.on("click", () => props.onSelect(p.patch_id));
        },
      }
    ).addTo(map);

    for (const f of props.patches) {
      const p = f.properties;
      const size = p.priority_tier === "Critical" ? 34 : p.priority_tier === "High" ? 28 : 22;
      const isSel = p.patch_id === props.selectedId;
      const m = L.marker([p.centroid_lat, p.centroid_lon], {
        title: `${p.patch_id} — ${p.nearest_locality}`,
        icon: L.divIcon({
          className: "amber-dot-icon",
          html: `<div class="amber-dot ${p.priority_tier === "Critical" ? "critical" : ""} ${isSel ? "selected" : ""}" style="width:${size}px;height:${size}px;"></div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        }),
      }).addTo(dotGroup);
      m.on("click", () => props.onSelect(p.patch_id));
    }

    const sel = props.patches.find((f) => f.properties.patch_id === props.selectedId);
    if (sel) {
      const p = sel.properties;
      calloutRef.current = L.marker([p.centroid_lat, p.centroid_lon], {
        pane: "calloutPane",
        interactive: false,
        icon: L.divIcon({
          className: "callout-marker-wrap",
          html: `<div class="dark-callout">
            <div class="dc-seg"><div class="dc-val amber">${p.priority_score.toFixed(1)}</div><div class="dc-lbl">Priority</div></div>
            <div class="dc-seg wide"><div class="dc-val">${p.area_ha.toFixed(2)} ha</div><div class="dc-lbl">${p.patch_id} • ${p.priority_tier}</div></div>
            <div class="dc-seg"><div class="dc-val">${p.mean_isli.toFixed(2)}</div><div class="dc-lbl">Mean ISLI</div></div>
          </div>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        }),
      }).addTo(map);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.patches, props.selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !props.tourTarget) return;
    map.flyTo([props.tourTarget.lat, props.tourTarget.lon], props.tourTarget.zoom, { duration: 0.7 });
  }, [props.tourTarget]);

  function onHandleDown(e: React.PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent) => {
      if (!containerRef.current) return;
      const r = containerRef.current.getBoundingClientRect();
      swipeFracRef.current = Math.max(0.05, Math.min(0.95, (ev.clientX - r.left) / r.width));
      applySwipeClip();
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function onHandleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "ArrowLeft") swipeFracRef.current = Math.max(0.05, swipeFracRef.current - 0.05);
    else if (e.key === "ArrowRight") swipeFracRef.current = Math.min(0.95, swipeFracRef.current + 0.05);
    else return;
    e.preventDefault();
    applySwipeClip();
  }

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <div ref={containerRef} style={{ width: "100%", height: "100%" }} />
      {props.swipeOn && (
        <>
          <span className="swipe-tag" style={{ left: 14 }}>Basemap</span>
          <span className="swipe-tag" style={{ right: 56 }}>
            {props.overlay === "none" ? "Clean Map" : `${props.overlay.toUpperCase()} Overlay`}
          </span>
          <div
            ref={swipeHandleRef}
            className="swipe-handle"
            role="slider"
            tabIndex={0}
            aria-label="Before and after swipe divider"
            aria-valuemin={5}
            aria-valuemax={95}
            aria-valuenow={Math.round(swipeFracRef.current * 100)}
            style={{ left: `${swipeFracRef.current * 100}%` }}
            onPointerDown={onHandleDown}
            onKeyDown={onHandleKeyDown}
          >
            <div className="swipe-knob">⇔</div>
          </div>
        </>
      )}
    </div>
  );
}
