import { useState, useEffect } from "react";
import { MapView } from "./components/MapView";
import { 
  MapPin, 
  Search, 
  Trash2, 
  Route, 
  Loader2, 
  Clock, 
  Navigation, 
  CheckCircle 
} from "lucide-react";

interface Location {
  id?: string;
  name: string;
  latitude: number;
  longitude: number;
}

interface RouteStep {
  location: Location;
  sequence_index: number;
  distance_from_previous_meters: number;
  duration_from_previous_seconds: number;
}

interface OptimizeResponse {
  optimized_locations: Location[];
  polyline?: string;
  total_distance_meters: number;
  total_duration_seconds: number;
  steps: RouteStep[];
}

interface UsageStats {
  real: { autocomplete: number; distance_matrix: number; directions: number };
  mock: { autocomplete: number; distance_matrix: number; directions: number };
  real_total: number;
  mock_total: number;
  total_calls: number;
  free_limit_monthly: number;
  ola_api_key_configured: boolean;
}

interface DualOptimizeResponse {
  fastest: OptimizeResponse;
  shortest: OptimizeResponse;
}

export default function App() {
  const [locations, setLocations] = useState<Location[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [optimizedData, setOptimizedData] = useState<DualOptimizeResponse | null>(null);
  const [activeRouteTab, setActiveRouteTab] = useState<"fastest" | "shortest">("fastest");
  const [isBottomSheetExpanded, setIsBottomSheetExpanded] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [usageStats, setUsageStats] = useState<UsageStats | null>(null);
  const [isUsagePanelExpanded, setIsUsagePanelExpanded] = useState(false);
  const [adjustingLocation, setAdjustingLocation] = useState<Location | null>(null);
  const [adjustingIndex, setAdjustingIndex] = useState<number | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [editingStopIndex, setEditingStopIndex] = useState<number | null>(null);
  const [editingStopName, setEditingStopName] = useState("");
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  
  const backendUrl = "http://localhost:8000";

  const fetchUsageStats = async () => {
    try {
      const res = await fetch(`${backendUrl}/api/usage`);
      if (res.ok) {
        const data = await res.json();
        setUsageStats(data);
      }
    } catch (err) {
      console.error("Failed to fetch API usage stats:", err);
    }
  };

  useEffect(() => {
    fetchUsageStats();
  }, []);

  // Handle autocomplete query
  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsLoadingSuggestions(true);
      try {
        const response = await fetch(`${backendUrl}/api/autocomplete?q=${encodeURIComponent(searchQuery)}`);
        if (response.ok) {
          const data = await response.json();
          setSuggestions(data.predictions || []);
        }
      } catch (err) {
        console.error("Autocomplete error:", err);
      } finally {
        setIsLoadingSuggestions(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleSelectSuggestion = (suggestion: any) => {
    // Check if place contains geometry
    const lat = suggestion.geometry?.location?.lat;
    const lng = suggestion.geometry?.location?.lng;
    
    if (lat && lng) {
      const newLoc: Location = {
        id: suggestion.place_id || Math.random().toString(),
        name: suggestion.description || suggestion.name,
        latitude: lat,
        longitude: lng,
      };
      
      setAdjustingLocation(newLoc);
      setAdjustingIndex(null); // Adding a new location
      setSearchQuery("");
      setSuggestions([]);
      setOptimizedData(null); // Reset optimization results
      setError(null);
    }
  };

  const handleConfirmAdjustedLocation = () => {
    if (adjustingLocation) {
      if (adjustingIndex !== null) {
        // Updating an existing location
        setLocations(prev => {
          const updated = [...prev];
          updated[adjustingIndex] = adjustingLocation;
          return updated;
        });
      } else {
        // Appending a new location
        setLocations([...locations, adjustingLocation]);
      }
      setAdjustingLocation(null);
      setAdjustingIndex(null);
      setTimeout(fetchUsageStats, 200);
    }
  };

  const handleUpdateAdjustingLocation = (lat: number, lng: number) => {
    if (adjustingLocation) {
      setAdjustingLocation(prev => prev ? {
        ...prev,
        latitude: lat,
        longitude: lng,
      } : null);
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported by your browser.");
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        const newLoc: Location = {
          id: `current-loc-${Date.now()}`,
          name: "My Current Location",
          latitude,
          longitude,
        };
        setAdjustingLocation(newLoc);
        setAdjustingIndex(null);
        setIsLocating(false);
        setError(null);
      },
      (err) => {
        console.error("Geolocation error:", err);
        setError("Unable to retrieve your location. Make sure location permissions are enabled.");
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveStopName = (index: number) => {
    if (editingStopName.trim()) {
      setLocations(prev => {
        const updated = [...prev];
        updated[index] = {
          ...updated[index],
          name: editingStopName.trim()
        };
        return updated;
      });
    }
    setEditingStopIndex(null);
  };

  const handleStartReadjust = (index: number) => {
    setAdjustingLocation(locations[index]);
    setAdjustingIndex(index);
    setOptimizedData(null);
  };

  const handleClearAll = () => {
    setLocations([]);
    setOptimizedData(null);
    setError(null);
  };

  const handleRemoveLocation = (index: number) => {
    const updated = locations.filter((_, i) => i !== index);
    setLocations(updated);
    setOptimizedData(null);
    setError(null);
  };

  const handleUpdateLocation = (index: number, lat: number, lng: number) => {
    setLocations(prev => {
      const updated = [...prev];
      updated[index] = {
        ...updated[index],
        latitude: lat,
        longitude: lng,
        name: `${updated[index].name} (Refined)`
      };
      return updated;
    });
    setOptimizedData(null);
  };

  const handleOptimize = async () => {
    if (locations.length < 2) {
      setError("Please add at least 2 destinations to optimize the route.");
      return;
    }
    
    setIsOptimizing(true);
    setError(null);

    try {
      const response = await fetch(`${backendUrl}/api/optimize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locations }),
      });
      
      if (!response.ok) {
        const errDetail = await response.json();
        throw new Error(errDetail.detail || "Failed to optimize route.");
      }

      const data = await response.json() as DualOptimizeResponse;
      setOptimizedData(data);
      // Re-order the local locations state to match the active route tab sequence
      setLocations(data[activeRouteTab].optimized_locations);
      fetchUsageStats();
      
      // Collapse the bottom sheet on mobile to immediately show the optimized path
      setIsBottomSheetExpanded(false);
    } catch (err: any) {
      setError(err.message || "An error occurred during route optimization.");
    } finally {
      setIsOptimizing(false);
    }
  };

  // Keep sidebar stops order in sync with the selected route tab (Fastest vs Shortest)
  useEffect(() => {
    if (optimizedData) {
      setLocations(optimizedData[activeRouteTab].optimized_locations);
    }
  }, [activeRouteTab, optimizedData]);

  const formatDistance = (meters: number) => {
    return `${(meters / 1000).toFixed(2)} km`;
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.round(seconds / 60);
    if (mins < 60) return `${mins} mins`;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  };

  const renderUsageTracker = () => {
    if (!usageStats) return null;

    const { real, mock, total_calls, free_limit_monthly, ola_api_key_configured } = usageStats;
    const usagePercent = (total_calls / free_limit_monthly) * 100;

    return (
      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 shadow-inner">
        <button
          onClick={() => setIsUsagePanelExpanded(!isUsagePanelExpanded)}
          className="w-full flex items-center justify-between text-xs font-semibold text-zinc-300 hover:text-white transition"
        >
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${ola_api_key_configured ? "bg-white animate-pulse" : "bg-zinc-500"}`} />
            <span>API Usage Tracker</span>
          </div>
          <span className="text-[10px] text-zinc-300 bg-zinc-800 px-2 py-0.5 rounded-full">
            {ola_api_key_configured ? "Real Mode" : "Demo Mode"}
          </span>
        </button>

        {isUsagePanelExpanded && (
          <div className="mt-4 flex flex-col gap-3.5 pt-3.5 border-t border-white/5 text-[11px] text-slate-300">
            {!ola_api_key_configured && (
              <div className="bg-amber-950/20 border border-amber-500/10 p-2.5 rounded-xl text-amber-200/90 leading-normal">
                No <strong>OLA_API_KEY</strong> found in <code>.env</code>. Running on simulated traffic routing.
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="bg-zinc-950 p-2 rounded-xl border border-zinc-800">
                <span className="text-[9px] uppercase tracking-wider text-zinc-500 block mb-0.5">Real API Calls</span>
                <span className="text-sm font-bold text-white">{usageStats.real_total}</span>
              </div>
              <div className="bg-zinc-950 p-2 rounded-xl border border-zinc-800">
                <span className="text-[9px] uppercase tracking-wider text-zinc-500 block mb-0.5">Simulated Calls</span>
                <span className="text-sm font-bold text-zinc-400">{usageStats.mock_total}</span>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 border-t border-white/5 pt-3">
              <div className="flex justify-between text-slate-400 font-medium px-1 mb-1">
                <span>Endpoint</span>
                <span>Real / Simulated</span>
              </div>
              <div className="flex justify-between px-1">
                <span>Autocomplete</span>
                <span className="font-mono">{real.autocomplete} / {mock.autocomplete}</span>
              </div>
              <div className="flex justify-between px-1">
                <span>Distance Matrix</span>
                <span className="font-mono">{real.distance_matrix} / {mock.distance_matrix}</span>
              </div>
              <div className="flex justify-between px-1">
                <span>Directions API</span>
                <span className="font-mono">{real.directions} / {mock.directions}</span>
              </div>
            </div>

            <div className="border-t border-white/5 pt-3 flex flex-col gap-1.5">
              <div className="flex justify-between text-[9px] text-slate-400 uppercase">
                <span>Monthly Free Quota Used</span>
                <span>{total_calls} / {free_limit_monthly.toLocaleString()}</span>
              </div>
              <div className="w-full bg-zinc-950 h-1.5 rounded-full overflow-hidden border border-zinc-800">
                <div className="bg-white h-full transition-all duration-300" style={{ width: `${Math.max(usagePercent, 0.5)}%` }} />
              </div>
              <p className="text-[10px] text-slate-400 italic leading-snug">
                Ola Maps offers 5,000,000 free API calls/month. That's essentially free operation for this app!
              </p>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col md:flex-row w-full h-full bg-black text-gray-100 overflow-hidden">
      {/* Sidebar for Desktop */}
      <div className="hidden md:flex flex-col w-96 border-r border-zinc-850 bg-zinc-950 z-10 shadow-xl overflow-y-auto">
        <div className="p-6 border-b border-zinc-850">
          <div className="flex items-center gap-2 mb-2">
            <Route className="w-6 h-6 text-white" />
            <h1 className="text-xl font-bold tracking-tight bg-gradient-to-r from-white to-zinc-400 bg-clip-text text-transparent">
              OptiRoute
            </h1>
          </div>
          <p className="text-xs text-slate-400">
            Multi-stop traffic-aware route optimization engine.
          </p>
        </div>

        <div className="p-6 flex flex-col gap-6 flex-1">
          {renderUsageTracker()}
          {/* Autocomplete Input */}
          <div className="relative">
            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-2">
              Add Destinations (2-10)
            </label>
            <div className="relative flex gap-2">
              <div className="relative flex-1">
                <input
                  type="text"
                  placeholder="Search location in Bengaluru..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl py-3 pl-10 pr-4 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-white focus:ring-1 focus:ring-white transition"
                />
                <Search className="absolute left-3.5 top-3.5 w-4 h-4 text-zinc-550" />
                {isLoadingSuggestions && (
                  <Loader2 className="absolute right-3.5 top-3.5 w-4 h-4 text-white animate-spin" />
                )}
              </div>
              <button
                onClick={handleUseCurrentLocation}
                disabled={isLocating}
                title="Use current location"
                className="bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 p-3.5 rounded-xl transition text-white flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0"
              >
                {isLocating ? (
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                ) : (
                  <svg className="w-4 h-4 fill-current text-zinc-300" viewBox="0 0 24 24">
                    <path d="M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3c-.46-4.17-3.77-7.48-7.94-7.94V1h-2v2.06C6.83 3.52 3.52 6.83 3.06 11H1v2h2.06c.46 4.17 3.77 7.48 7.94 7.94V23h2v-2.06c4.17-.46 7.48-3.77 7.94-7.94H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z"/>
                  </svg>
                )}
              </button>
            </div>

            {/* Suggestions Overlay */}
            {suggestions.length > 0 && (
              <div className="absolute left-0 right-0 mt-2 bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl overflow-hidden z-50 max-h-60 overflow-y-auto">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion.place_id}
                    onClick={() => handleSelectSuggestion(suggestion)}
                    className="w-full text-left px-4 py-3 hover:bg-zinc-800 border-b border-zinc-850 last:border-b-0 text-sm flex items-start gap-3 transition"
                  >
                    <MapPin className="w-4 h-4 text-white mt-0.5 flex-shrink-0" />
                    <span>{suggestion.description}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Destinations List */}
          <div className="flex-1 overflow-y-auto">
            <div className="flex justify-between items-center mb-3">
              <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Route Stops
              </h2>
              {locations.length > 0 && (
                <button
                  onClick={handleClearAll}
                  className="text-[10px] uppercase font-bold text-zinc-400 hover:text-white transition"
                >
                  Clear All
                </button>
              )}
            </div>
            {locations.length === 0 ? (
              <div className="border-2 border-dashed border-white/5 rounded-2xl p-6 text-center text-slate-400 text-sm">
                No stops added yet. Use the search box above to start building your route.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {locations.map((loc, idx) => (
                  <div
                    key={loc.id || idx}
                    draggable
                    onDragStart={(e) => {
                      setDraggedIndex(idx);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedIndex !== null && draggedIndex !== idx) {
                        setLocations(prev => {
                          const updated = [...prev];
                          const [removed] = updated.splice(draggedIndex, 1);
                          updated.splice(idx, 0, removed);
                          return updated;
                        });
                        setOptimizedData(null);
                      }
                      setDraggedIndex(null);
                    }}
                    onDragEnd={() => setDraggedIndex(null)}
                    className={`flex items-center gap-3 bg-zinc-900 border border-zinc-800 rounded-xl p-3 shadow-sm hover:border-zinc-700 transition group cursor-grab ${
                      draggedIndex === idx ? "opacity-40" : ""
                    }`}
                  >
                    <div className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0" style={{
                      backgroundColor: idx === 0 ? "#ffffff" : idx === locations.length - 1 ? "#000000" : "#3f3f46",
                      color: idx === 0 ? "#000000" : "#ffffff",
                      border: "1px solid rgba(255,255,255,0.2)"
                    }}>
                      {idx + 1}
                    </div>
                    {editingStopIndex === idx ? (
                      <div className="flex-1 min-w-0" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={editingStopName}
                          onChange={(e) => setEditingStopName(e.target.value)}
                          onBlur={() => handleSaveStopName(idx)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleSaveStopName(idx);
                            if (e.key === "Escape") setEditingStopIndex(null);
                          }}
                          autoFocus
                          className="bg-zinc-800 border border-zinc-700 text-xs rounded px-2 py-1 text-white w-full focus:outline-none focus:border-white"
                        />
                      </div>
                    ) : (
                      <>
                        <div className="flex-1 min-w-0 cursor-pointer" onClick={() => handleStartReadjust(idx)} title="Click to readjust stop pin">
                          <p className="text-sm font-medium text-white truncate hover:underline">{loc.name}</p>
                          <p className="text-[10px] text-slate-400">
                            {idx === 0 ? "Start Point" : idx === locations.length - 1 ? "End Point" : "Stop"}
                          </p>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingStopIndex(idx);
                            setEditingStopName(loc.name);
                          }}
                          className="text-zinc-555 hover:text-white transition opacity-0 group-hover:opacity-100 mr-1"
                          title="Rename stop"
                        >
                          <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                            <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>
                          </svg>
                        </button>
                      </>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveLocation(idx);
                      }}
                      className="text-slate-400 hover:text-red-400 transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Error Message */}
          {error && (
            <div className="bg-red-950/50 border border-red-500/20 text-red-200 text-xs p-3.5 rounded-xl">
              {error}
            </div>
          )}

          {/* Action Footer */}
          <div className="pt-4 border-t border-zinc-850">
            <button
              onClick={handleOptimize}
              disabled={locations.length < 2 || isOptimizing}
              className="w-full bg-white hover:bg-zinc-200 disabled:bg-zinc-900 disabled:border-zinc-800 disabled:text-zinc-600 text-black border border-white/10 font-semibold py-3.5 px-4 rounded-xl shadow-lg transition flex items-center justify-center gap-2 text-sm disabled:cursor-not-allowed"
            >
              {isOptimizing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Optimizing Route...
                </>
              ) : (
                <>
                  <Route className="w-4 h-4" />
                  Optimize Route
                </>
              )}
            </button>
          </div>
        </div>

        {/* Route Summary */}
        {optimizedData && (
          <div className="p-6 border-t border-zinc-850 bg-zinc-950">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-1.5">
                <CheckCircle className="w-4 h-4 text-white" />
                Optimized Result
              </h3>
            </div>

            {/* Route Comparison Tabs */}
            <div className="flex bg-zinc-900 p-1 rounded-xl border border-zinc-800 mb-4 select-none">
              <button
                onClick={() => setActiveRouteTab("fastest")}
                className={`flex-1 text-center py-2 text-xs font-bold rounded-lg transition ${
                  activeRouteTab === "fastest"
                    ? "bg-white text-black shadow-sm"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                💨 Fastest
              </button>
              <button
                onClick={() => setActiveRouteTab("shortest")}
                className={`flex-1 text-center py-2 text-xs font-bold rounded-lg transition ${
                  activeRouteTab === "shortest"
                    ? "bg-white text-black shadow-sm"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                📏 Shortest
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-4">
              <div className="bg-zinc-900 p-3 rounded-xl border border-zinc-800">
                <p className="text-[10px] text-zinc-550 uppercase">Total Time</p>
                <p className="text-base font-bold text-white mt-1 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-white" />
                  {formatDuration(optimizedData[activeRouteTab].total_duration_seconds)}
                </p>
              </div>
              <div className="bg-zinc-900 p-3 rounded-xl border border-zinc-800">
                <p className="text-[10px] text-zinc-550 uppercase">Total Distance</p>
                <p className="text-base font-bold text-white mt-1 flex items-center gap-1.5">
                  <Navigation className="w-4 h-4 text-white" />
                  {formatDistance(optimizedData[activeRouteTab].total_distance_meters)}
                </p>
              </div>
            </div>
            
            {/* Steps list */}
            <div className="max-h-48 overflow-y-auto flex flex-col gap-3">
              {optimizedData[activeRouteTab].steps.map((step, idx) => (
                <div key={idx} className="flex gap-3 text-xs">
                  <div className="w-1.5 bg-zinc-800 relative flex items-center justify-center flex-shrink-0">
                    <div className="w-1.5 h-1.5 rounded-full bg-white absolute top-0" />
                  </div>
                  <div>
                    <p className="text-zinc-400">
                      Leg {idx + 1}: to <span className="text-zinc-200 font-medium">{step.location.name}</span>
                    </p>
                    <p className="text-[10px] text-zinc-300 font-medium mt-0.5">
                      {formatDistance(step.distance_from_previous_meters)} • {formatDuration(step.duration_from_previous_seconds)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Main Map View Area */}
      <div className="flex-1 h-full relative">
        <MapView
          locations={locations}
          onUpdateLocation={handleUpdateLocation}
          polyline={optimizedData?.[activeRouteTab]?.polyline}
          altPolyline={optimizedData?.[activeRouteTab === "fastest" ? "shortest" : "fastest"]?.polyline}
          adjustingLocation={adjustingLocation}
          adjustingIndex={adjustingIndex}
          onUpdateAdjustingLocation={handleUpdateAdjustingLocation}
        />

        {adjustingLocation && (
          <div className="absolute top-4 left-4 right-4 md:left-1/2 md:-translate-x-1/2 md:w-[450px] bg-zinc-950/95 backdrop-blur border border-zinc-800 p-5 rounded-2xl shadow-2xl z-50 text-center animate-in fade-in slide-in-from-top-4 duration-300">
            <div className="flex items-start gap-3.5 mb-3.5 font-sans">
              <div className="w-10 h-10 rounded-full bg-zinc-900 flex items-center justify-center flex-shrink-0 animate-pulse mt-0.5 border border-zinc-800">
                <MapPin className="w-5 h-5 text-white" />
              </div>
              <div className="text-left flex-1 min-w-0">
                <h4 className="text-xs font-bold uppercase text-zinc-400 tracking-wider">
                  {adjustingIndex !== null ? "Readjust Stop Location" : "Adjust Stop Location"}
                </h4>
                <p className="text-sm text-white font-medium truncate mt-0.5">{adjustingLocation.name}</p>
                <p className="text-[11px] text-zinc-500 mt-1">
                  Drag the amber pin 📍 to the exact spot on the map, then click Confirm.
                </p>
              </div>
            </div>
            <div className="flex gap-2.5">
              <button
                onClick={() => setAdjustingLocation(null)}
                className="flex-1 bg-zinc-900 border border-zinc-800 hover:bg-zinc-850 text-zinc-300 font-semibold py-2.5 px-4 rounded-xl text-xs transition"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmAdjustedLocation}
                className="flex-1 bg-white hover:bg-zinc-200 text-black font-semibold py-2.5 px-4 rounded-xl text-xs shadow-lg transition"
              >
                Confirm Stop
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Bottom Sheet (optimized for small screens) */}
      <div className="md:hidden absolute bottom-0 left-0 right-0 bg-zinc-950 rounded-t-3xl shadow-2xl border-t border-zinc-850 z-20 transition-all duration-300 flex flex-col" style={{
        height: isBottomSheetExpanded ? "70%" : "80px",
      }}>
        {/* Toggle Handle */}
        <button
          onClick={() => setIsBottomSheetExpanded(!isBottomSheetExpanded)}
          className="w-full py-3 flex flex-col items-center justify-center gap-1 cursor-pointer focus:outline-none"
        >
          <div className="w-10 h-1 bg-white/20 rounded-full" />
          <span className="text-[10px] text-zinc-400 uppercase tracking-wider font-semibold">
            {isBottomSheetExpanded ? "Tap to Hide Controls" : "Tap to Show Controls"}
          </span>
        </button>
        {isBottomSheetExpanded && (
          <div className="flex-1 overflow-y-auto px-5 pb-6 flex flex-col gap-4">
            {/* Search Input */}
            <div className="relative">
              <div className="relative flex gap-2">
                <div className="relative flex-1">
                  <input
                    type="text"
                    placeholder="Search location..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl py-3 pl-10 pr-4 text-sm text-white focus:outline-none"
                  />
                  <Search className="absolute left-3.5 top-3.5 w-4 h-4 text-zinc-550" />
                  {isLoadingSuggestions && (
                    <Loader2 className="absolute right-3.5 top-3.5 w-4 h-4 text-white animate-spin" />
                  )}
                </div>
                <button
                  onClick={handleUseCurrentLocation}
                  disabled={isLocating}
                  title="Use current location"
                  className="bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 p-3 rounded-xl transition text-white flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0"
                >
                  {isLocating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                  ) : (
                    <svg className="w-3.5 h-3.5 fill-current text-zinc-300" viewBox="0 0 24 24">
                      <path d="M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3c-.46-4.17-3.77-7.48-7.94-7.94V1h-2v2.06C6.83 3.52 3.52 6.83 3.06 11H1v2h2.06c.46 4.17 3.77 7.48 7.94 7.94V23h2v-2.06c4.17-.46 7.48-3.77 7.94-7.94H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z"/>
                    </svg>
                  )}
                </button>
              </div>
              {suggestions.length > 0 && (
                <div className="absolute left-0 right-0 mt-2 bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl overflow-hidden z-50 max-h-48 overflow-y-auto">
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion.place_id}
                      onClick={() => handleSelectSuggestion(suggestion)}
                      className="w-full text-left px-4 py-3 hover:bg-zinc-800 border-b border-zinc-850 last:border-b-0 text-sm flex items-start gap-2"
                    >
                      <MapPin className="w-4 h-4 text-white mt-0.5 flex-shrink-0" />
                      <span className="truncate">{suggestion.description}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Added stops summary */}
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                Stops ({locations.length})
              </span>
              <div className="flex items-center gap-3">
                {locations.length > 0 && (
                  <button
                    onClick={handleClearAll}
                    className="text-[10px] uppercase font-bold text-zinc-400 hover:text-white transition"
                  >
                    Clear All
                  </button>
                )}
                {locations.length >= 2 && (
                  <button
                    onClick={handleOptimize}
                    disabled={isOptimizing}
                    className="bg-white hover:bg-zinc-200 text-black px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5"
                  >
                    {isOptimizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Route className="w-3.5 h-3.5" />}
                    Optimize
                  </button>
                )}
              </div>
            </div>

            {/* Error Message */}
            {error && (
              <div className="bg-red-950/50 border border-red-500/20 text-red-200 text-xs p-3 rounded-lg">
                {error}
              </div>
            )}

            {/* Route Stops List */}
            <div className="flex-1 min-h-[120px] overflow-y-auto flex flex-col gap-2">
              {locations.map((loc, idx) => (
                <div
                  key={loc.id || idx}
                  draggable
                  onDragStart={(e) => {
                    setDraggedIndex(idx);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (draggedIndex !== null && draggedIndex !== idx) {
                      setLocations(prev => {
                        const updated = [...prev];
                        const [removed] = updated.splice(draggedIndex, 1);
                        updated.splice(idx, 0, removed);
                        return updated;
                      });
                      setOptimizedData(null);
                    }
                    setDraggedIndex(null);
                  }}
                  onDragEnd={() => setDraggedIndex(null)}
                  className={`flex items-center gap-3 bg-zinc-900 border border-zinc-800 rounded-xl p-2.5 cursor-grab ${
                    draggedIndex === idx ? "opacity-40" : ""
                  }`}
                >
                  <div className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold flex-shrink-0" style={{
                    backgroundColor: idx === 0 ? "#ffffff" : idx === locations.length - 1 ? "#000000" : "#3f3f46",
                    color: idx === 0 ? "#000000" : "#ffffff",
                    border: "1px solid rgba(255,255,255,0.2)"
                  }}>
                    {idx + 1}
                  </div>
                  {editingStopIndex === idx ? (
                    <div className="flex-1 min-w-0" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="text"
                        value={editingStopName}
                        onChange={(e) => setEditingStopName(e.target.value)}
                        onBlur={() => handleSaveStopName(idx)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveStopName(idx);
                          if (e.key === "Escape") setEditingStopIndex(null);
                        }}
                        autoFocus
                        className="bg-zinc-850 border border-zinc-700 text-xs rounded px-1.5 py-0.5 text-white w-full focus:outline-none focus:border-white"
                      />
                    </div>
                  ) : (
                    <>
                      <span className="text-xs flex-1 truncate cursor-pointer hover:underline" onClick={() => handleStartReadjust(idx)}>
                        {loc.name}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingStopIndex(idx);
                          setEditingStopName(loc.name);
                        }}
                        className="text-zinc-500 hover:text-white transition mr-1"
                        title="Rename stop"
                      >
                        <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                          <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>
                        </svg>
                      </button>
                    </>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveLocation(idx);
                    }}
                    className="text-zinc-400 hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {/* Route Stats & Comparison on Mobile */}
            {optimizedData && (
              <div className="border-t border-zinc-850 pt-4 mt-2">
                {/* Mobile Route Tabs */}
                <div className="flex bg-zinc-900 p-1 rounded-xl border border-zinc-800 mb-3 select-none">
                  <button
                    onClick={() => setActiveRouteTab("fastest")}
                    className={`flex-1 text-center py-1.5 text-[11px] font-bold rounded-lg transition ${
                      activeRouteTab === "fastest"
                        ? "bg-white text-black shadow-sm"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    💨 Fastest
                  </button>
                  <button
                    onClick={() => setActiveRouteTab("shortest")}
                    className={`flex-1 text-center py-1.5 text-[11px] font-bold rounded-lg transition ${
                      activeRouteTab === "shortest"
                        ? "bg-white text-black shadow-sm"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    📏 Shortest
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 mb-2">
                  <div className="bg-zinc-900 p-2.5 rounded-lg border border-zinc-800">
                    <p className="text-[9px] text-zinc-550 uppercase">Total Time</p>
                    <p className="text-sm font-bold text-white mt-0.5">{formatDuration(optimizedData[activeRouteTab].total_duration_seconds)}</p>
                  </div>
                  <div className="bg-zinc-900 p-2.5 rounded-lg border border-zinc-800">
                    <p className="text-[9px] text-zinc-550 uppercase">Total Distance</p>
                    <p className="text-sm font-bold text-white mt-0.5">{formatDistance(optimizedData[activeRouteTab].total_distance_meters)}</p>
                  </div>
                </div>
              </div>
            )}

            {renderUsageTracker()}
          </div>
        )}
      </div>
    </div>
  );
}
