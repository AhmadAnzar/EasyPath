import React, { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

// Decode Polyline from Google/Ola encoded polyline format
function decodePolyline(encoded: string): [number, number][] {
  if (!encoded) return [];
  const points: [number, number][] = [];
  let index = 0, len = encoded.length;
  let lat = 0, lng = 0;
  while (index < len) {
    let b, shift = 0, result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = ((result & 1) ? ~(result >> 1) : (result >> 1));
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = ((result & 1) ? ~(result >> 1) : (result >> 1));
    lng += dlng;

    points.push([lng / 1e5, lat / 1e5]);
  }
  return points;
}

// Calculate dynamic flyTo speed based on distance to prevent sluggish animation for far destinations
function getFlySpeed(from: [number, number], to: [number, number]): number {
  const dx = from[0] - to[0];
  const dy = from[1] - to[1];
  const dist = Math.sqrt(dx * dx + dy * dy);
  
  if (dist > 1.5) {
    return 3.5; // Very fast speed for very far places
  } else if (dist > 0.5) {
    return 2.5; // Moderately fast for outer-city / regional places
  } else if (dist > 0.1) {
    return 1.8; // Slightly faster for across city
  }
  return 1.2; // Default smooth speed for local distances
}

interface Location {
  id?: string;
  name: string;
  latitude: number;
  longitude: number;
}

interface MapViewProps {
  locations: Location[];
  onUpdateLocation: (index: number, lat: number, lng: number) => void;
  polyline?: string;
  altPolyline?: string;
  adjustingLocation: Location | null;
  adjustingIndex: number | null;
  onUpdateAdjustingLocation: (lat: number, lng: number) => void;
}

export const MapView: React.FC<MapViewProps> = ({
  locations,
  onUpdateLocation,
  polyline,
  altPolyline,
  adjustingLocation,
  adjustingIndex,
  onUpdateAdjustingLocation,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const prevCountRef = useRef<number>(0);

  // Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current) return;

    // Use CartoDB Dark Matter style (gorgeous black-and-white dark mode)
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
      center: [77.5946, 12.9716], // Default Bengaluru center
      zoom: 12,
    });

    map.addControl(new maplibregl.NavigationControl(), "top-right");
    mapRef.current = map;

    return () => {
      map.remove();
    };
  }, []);

  // Update Markers when locations list or adjustingLocation changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Clear existing markers
    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = [];

    // Add existing finalized location markers
    locations.forEach((loc, index) => {
      // If we are currently adjusting this specific index, skip rendering its static marker
      if (adjustingIndex === index) return;

      // Determine marker badge color (White for start, Black for end, Gray for intermediate)
      let color = "#3f3f46"; // Zinc-700 (intermediate)
      let textColor = "#ffffff";
      if (index === 0) {
        color = "#ffffff"; // White (start)
        textColor = "#09090b";
      } else if (index === locations.length - 1 && locations.length > 1) {
        color = "#09090b"; // Black (last destination)
        textColor = "#ffffff";
      }

      // Create a wrapper element for the pin
      const el = document.createElement("div");
      el.className = "custom-marker";
      el.style.position = "relative";
      el.style.width = "36px";
      el.style.height = "36px";
      el.style.cursor = "move";

      // Create the pin image element using the uploaded orange-pin logo
      const img = document.createElement("img");
      img.src = "/orange-pin.png";
      img.style.width = "100%";
      img.style.height = "100%";
      img.style.objectFit = "contain";
      el.appendChild(img);

      // Create the sequence number badge overlayed on top right
      const badge = document.createElement("div");
      badge.style.position = "absolute";
      badge.style.top = "-5px";
      badge.style.right = "-5px";
      badge.style.backgroundColor = color;
      badge.style.color = textColor;
      badge.style.width = "18px";
      badge.style.height = "18px";
      badge.style.borderRadius = "50%";
      badge.style.display = "flex";
      badge.style.alignItems = "center";
      badge.style.justifyContent = "center";
      badge.style.fontSize = "10px";
      badge.style.fontWeight = "bold";
      badge.style.border = "1.5px solid #ffffff";
      badge.style.boxShadow = "0 1px 3px rgba(0,0,0,0.3)";
      badge.innerText = `${index + 1}`;
      el.appendChild(badge);

      const marker = new maplibregl.Marker({
        element: el,
        draggable: true,
        anchor: "bottom", // Anchor to bottom tip of the pin
      })
        .setLngLat([loc.longitude, loc.latitude])
        .setPopup(
          new maplibregl.Popup({ offset: [0, -30] }).setHTML(
            `<div class="text-sm font-semibold">${loc.name}</div><div class="text-xs text-gray-400">Drag to refine location</div>`
          )
        )
        .addTo(map);

      // Handle marker dragend
      marker.on("dragend", () => {
        const lngLat = marker.getLngLat();
        onUpdateLocation(index, lngLat.lat, lngLat.lng);
      });

      markersRef.current.push(marker);
    });

    // Add adjusting location marker if one exists
    if (adjustingLocation) {
      const el = document.createElement("div");
      el.style.position = "relative";
      el.style.width = "42px";
      el.style.height = "42px";
      el.style.cursor = "move";

      // Create the glowing aura placed behind the circular orange head of the pin
      const aura = document.createElement("div");
      aura.className = "adjusting-marker-inner";
      aura.style.position = "absolute";
      aura.style.top = "1px";
      aura.style.left = "6px";
      aura.style.width = "30px";
      aura.style.height = "24px";
      aura.style.borderRadius = "50%"; // Curved oval shape matching the pin head
      aura.style.backgroundColor = "rgba(245, 158, 11, 0.4)";
      aura.style.zIndex = "1";
      el.appendChild(aura);

      // Create the pin image element on top of the aura
      const img = document.createElement("img");
      img.src = "/orange-pin.png";
      img.style.position = "relative";
      img.style.width = "100%";
      img.style.height = "100%";
      img.style.objectFit = "contain";
      img.style.zIndex = "2";
      el.appendChild(img);

      const marker = new maplibregl.Marker({
        element: el,
        draggable: true,
        anchor: "bottom", // Anchor to bottom tip of the pin
      })
        .setLngLat([adjustingLocation.longitude, adjustingLocation.latitude])
        .setPopup(
          new maplibregl.Popup({ offset: [0, -36] }).setHTML(
            `<div class="text-sm font-semibold">${adjustingLocation.name}</div><div class="text-xs text-amber-400 font-semibold">Drag pin to adjust location</div>`
          )
        )
        .addTo(map);

      marker.on("dragend", () => {
        const lngLat = marker.getLngLat();
        onUpdateAdjustingLocation(lngLat.lat, lngLat.lng);
      });

      markersRef.current.push(marker);

      // Instantly zoom in close to let them adjust the pin with distance-dynamic speed
      const center = map.getCenter();
      const speed = getFlySpeed([center.lng, center.lat], [adjustingLocation.longitude, adjustingLocation.latitude]);
      map.flyTo({
        center: [adjustingLocation.longitude, adjustingLocation.latitude],
        zoom: 18,
        speed: speed,
        essential: true,
      });
    } else {
      // Zoom map behavior for finalized locations
      if (locations.length > prevCountRef.current && locations.length > 0) {
        const newLoc = locations[locations.length - 1];
        const center = map.getCenter();
        const speed = getFlySpeed([center.lng, center.lat], [newLoc.longitude, newLoc.latitude]);
        map.flyTo({
          center: [newLoc.longitude, newLoc.latitude],
          zoom: 16,
          speed: speed,
          essential: true,
        });
      } else if (locations.length > 0) {
        const bounds = new maplibregl.LngLatBounds();
        locations.forEach((loc) => bounds.extend([loc.longitude, loc.latitude]));
        map.fitBounds(bounds, { padding: 80, maxZoom: 15 });
      }
    }
    prevCountRef.current = locations.length;
  }, [locations, onUpdateLocation, adjustingLocation, adjustingIndex, onUpdateAdjustingLocation]);

  // Update Route Polyline (Both Active and Alternative)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const sourceId = "route-source";
    const layerId = "route-layer";
    const altSourceId = "alt-route-source";
    const altLayerId = "alt-route-layer";

    const updateMapLine = () => {
      let coordinates: [number, number][] = [];
      let altCoordinates: [number, number][] = [];

      // Only show route maps if we are not currently adjusting a pin
      if (!adjustingLocation) {
        if (polyline) {
          coordinates = decodePolyline(polyline);
        } else if (locations.length >= 2) {
          coordinates = locations.map((loc) => [loc.longitude, loc.latitude]);
        }

        if (altPolyline) {
          altCoordinates = decodePolyline(altPolyline);
        }
      }

      // 1. Draw Alternative Route (dashed silver)
      if (map.getSource(altSourceId)) {
        const source = map.getSource(altSourceId) as maplibregl.GeoJSONSource;
        source.setData({
          type: "Feature",
          properties: {},
          geometry: {
            type: "LineString",
            coordinates: altCoordinates,
          },
        });
      } else if (altCoordinates.length > 0) {
        map.addSource(altSourceId, {
          type: "geojson",
          data: {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: altCoordinates,
            },
          },
        });

        map.addLayer({
          id: altLayerId,
          type: "line",
          source: altSourceId,
          layout: {
            "line-join": "round",
            "line-cap": "round",
          },
          paint: {
            "line-color": "#52525b", // Zinc 600 dashed alternative route
            "line-width": 4,
            "line-dasharray": [3, 3],
            "line-opacity": 0.65,
          },
        });
      }

      // 2. Draw Active Route (orange)
      if (map.getSource(sourceId)) {
        const source = map.getSource(sourceId) as maplibregl.GeoJSONSource;
        source.setData({
          type: "Feature",
          properties: {},
          geometry: {
            type: "LineString",
            coordinates: coordinates,
          },
        });
      } else {
        map.addSource(sourceId, {
          type: "geojson",
          data: {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: coordinates,
            },
          },
        });

        map.addLayer({
          id: layerId,
          type: "line",
          source: sourceId,
          layout: {
            "line-join": "round",
            "line-cap": "round",
          },
          paint: {
            "line-color": "#f59e0b", // Brand orange
            "line-width": 5.5,
            "line-opacity": 0.9,
          },
        });
      }
    };

    if (map.isStyleLoaded()) {
      updateMapLine();
    } else {
      map.once("style.load", updateMapLine);
    }

    // Auto-fit bounds to the actual polyline path so the user can see the route clearly
    if (polyline && !adjustingLocation) {
      const coordinates = decodePolyline(polyline);
      if (coordinates.length > 0) {
        const bounds = new maplibregl.LngLatBounds();
        coordinates.forEach((coord) => bounds.extend(coord));
        map.fitBounds(bounds, { padding: 80 });
      }
    }
  }, [polyline, altPolyline, locations, adjustingLocation]);

  return (
    <div className="w-full h-full relative">
      <div ref={mapContainerRef} className="w-full h-full" />

      <div className="absolute bottom-4 right-4 bg-slate-900/90 backdrop-blur border border-white/10 px-3 py-1.5 rounded-lg text-[10px] text-slate-400 z-10 select-none shadow">
        Map style © <a href="https://carto.com/" target="_blank" rel="noreferrer" className="hover:text-indigo-400">CARTO</a>
      </div>
    </div>
  );
};
