"use client";

import { useEffect, useRef } from "react";
import { MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Stop } from "@/lib/types";

type AlbumMapProps = {
  stops: Stop[];
  activeStopId: string | null;
  placing: boolean;
  onSelectStop: (stopId: string) => void;
  onMapClick: (lat: number, lon: number) => void;
};

function pinIcon(index: number, active: boolean) {
  return L.divIcon({
    className: "trailbook-pin-wrap",
    html: `<div class="trailbook-pin tone-${index % 5}${active ? " is-active" : ""}">${index + 1}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

function MapEffects({
  stops,
  activeStopId,
  placing,
  onMapClick,
}: {
  stops: Stop[];
  activeStopId: string | null;
  placing: boolean;
  onMapClick: (lat: number, lon: number) => void;
}) {
  const map = useMap();
  const fittedKey = useRef("");
  const focusedId = useRef<string | null>(null);

  useMapEvents({
    click(event) {
      if (placing) onMapClick(event.latlng.lat, event.latlng.lng);
    },
  });

  useEffect(() => {
    const timer = window.setTimeout(() => map.invalidateSize(), 80);
    return () => window.clearTimeout(timer);
  }, [map, stops.length]);

  useEffect(() => {
    const key = stops
      .map((stop) => `${stop.id}:${stop.lat.toFixed(5)}:${stop.lon.toFixed(5)}`)
      .join("|");

    if (!stops.length) {
      fittedKey.current = "";
      focusedId.current = null;
      map.setView([20, 10], 2);
      return;
    }

    if (key !== fittedKey.current) {
      fittedKey.current = key;
      focusedId.current = activeStopId;
      const bounds = L.latLngBounds(stops.map((stop) => [stop.lat, stop.lon] as [number, number]));
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13 });
      return;
    }

    if (activeStopId && activeStopId !== focusedId.current) {
      focusedId.current = activeStopId;
      const active = stops.find((stop) => stop.id === activeStopId);
      if (active) {
        map.flyTo([active.lat, active.lon], Math.max(map.getZoom(), 14), { duration: 0.7 });
      }
    }
  }, [map, stops, activeStopId]);

  return null;
}

export default function AlbumMap({
  stops,
  activeStopId,
  placing,
  onSelectStop,
  onMapClick,
}: AlbumMapProps) {
  const center: [number, number] = stops[0] ? [stops[0].lat, stops[0].lon] : [20, 10];
  const line = stops.map((stop) => [stop.lat, stop.lon] as [number, number]);

  return (
    <MapContainer
      center={center}
      zoom={stops.length ? 12 : 2}
      className={`album-map${placing ? " is-placing" : ""}`}
      scrollWheelZoom
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {line.length > 1 ? (
        <Polyline positions={line} pathOptions={{ color: "#c4512c", weight: 4, opacity: 0.9 }} />
      ) : null}
      {stops.map((stop, index) => (
        <Marker
          key={stop.id}
          position={[stop.lat, stop.lon]}
          icon={pinIcon(index, stop.id === activeStopId)}
          eventHandlers={{ click: () => onSelectStop(stop.id) }}
        />
      ))}
      <MapEffects
        stops={stops}
        activeStopId={activeStopId}
        placing={placing}
        onMapClick={onMapClick}
      />
    </MapContainer>
  );
}
