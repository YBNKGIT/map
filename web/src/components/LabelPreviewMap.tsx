"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";

interface LabelPreviewMapProps {
  lat: number;
  lon: number;
  point: number;
  basemap: "sat" | "osm";
  mapboxToken: string;
  maptilerKey: string;
}

export default function LabelPreviewMap({
  lat,
  lon,
  point,
  basemap,
  mapboxToken,
  maptilerKey,
}: LabelPreviewMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const ringRef = useRef<L.Circle | null>(null);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [lat, lon],
      zoom: 18,
      minZoom: 15,
      maxZoom: 20,
      zoomControl: true,
      scrollWheelZoom: true,
    });
    map.zoomControl.setPosition("topright");
    mapRef.current = map;

    const timer = setTimeout(() => map.invalidateSize(), 60);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      markerRef.current = null;
      ringRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap basemap layer when basemap or tokens change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileRef.current) {
      map.removeLayer(tileRef.current);
      tileRef.current = null;
    }

    let url = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
    let opts: L.TileLayerOptions = { maxZoom: 19, attribution: "Esri World Imagery" };

    if (mapboxToken) {
      const style = basemap === "sat" ? "satellite-streets-v12" : "streets-v12";
      url = `https://api.mapbox.com/styles/v1/mapbox/${style}/tiles/512/{z}/{x}/{y}@2x?access_token=${encodeURIComponent(mapboxToken)}`;
      opts = { tileSize: 512, zoomOffset: -1, maxZoom: 20, attribution: "© Mapbox © OpenStreetMap" };
    } else if (maptilerKey) {
      const style = basemap === "sat" ? "hybrid" : "streets-v2-light";
      url = `https://api.maptiler.com/maps/${style}/256/{z}/{x}/{y}@2x.${basemap === "sat" ? "jpg" : "png"}?key=${encodeURIComponent(maptilerKey)}`;
      opts = { maxZoom: 20, attribution: "© MapTiler © OpenStreetMap" };
    } else if (basemap === "osm") {
      url = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
      opts = { maxZoom: 19, detectRetina: true, attribution: "© OpenStreetMap contributors" };
    }

    tileRef.current = L.tileLayer(url, opts).addTo(map);
  }, [basemap, mapboxToken, maptilerKey]);

  // Move map & crosshair marker whenever active point changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    map.setView([lat, lon], 18.5, { animate: false });

    if (ringRef.current) {
      ringRef.current.setLatLng([lat, lon]);
    } else {
      ringRef.current = L.circle([lat, lon], {
        radius: 25,
        color: "#eea923",
        weight: 2,
        fillColor: "#eea923",
        fillOpacity: 0.08,
        dashArray: "4,4",
        interactive: false,
      }).addTo(map);
    }

    const icon = L.divIcon({
      className: "label-crosshair-wrap",
      html: `<div style="width:28px;height:28px;position:relative;display:grid;place-items:center;">
        <span style="position:absolute;width:26px;height:26px;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 2px rgba(17,19,21,0.65);"></span>
        <span style="width:8px;height:8px;border-radius:50%;background:#eea923;border:1.5px solid #111315;"></span>
      </div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });

    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lon]);
      markerRef.current.setIcon(icon);
      markerRef.current.setTooltipContent(`Point #${point}`);
    } else {
      markerRef.current = L.marker([lat, lon], { icon, interactive: false })
        .bindTooltip(`Point #${point}`, { direction: "top", offset: [0, -14] })
        .addTo(map);
    }
  }, [lat, lon, point]);

  return (
    <div
      ref={containerRef}
      style={{
        width: "100%",
        height: "100%",
        minHeight: 300,
        borderRadius: 14,
        overflow: "hidden",
        background: "#eaeceb",
      }}
      aria-label={`Interactive satellite map centered on field point ${point}`}
    />
  );
}
