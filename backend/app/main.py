from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from typing import List, Optional
import math
import random

from app.models import OptimizeRequest, OptimizeResponse, Location, RouteStep
from app.providers import OlaMapsProvider
from app.solver import solve_open_loop_tsp
from app.config import settings

app = FastAPI(title="OptiRoute API", description="Traffic-Aware Multi-Stop Route Optimization")

# Enable CORS for frontend development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

provider = OlaMapsProvider()

# API usage statistics
usage_stats = {
    "real": {
        "autocomplete": 0,
        "distance_matrix": 0,
        "directions": 0,
    },
    "mock": {
        "autocomplete": 0,
        "distance_matrix": 0,
        "directions": 0,
    }
}


# Standard Bengaluru mock predictions for offline/demo mode
BENGALURU_MOCKS = [
    {"description": "Koramangala, Bengaluru, Karnataka, India", "geometry": {"location": {"lat": 12.9352, "lng": 77.6245}}},
    {"description": "Indiranagar, Bengaluru, Karnataka, India", "geometry": {"location": {"lat": 12.9719, "lng": 77.6412}}},
    {"description": "MG Road, Bengaluru, Karnataka, India", "geometry": {"location": {"lat": 12.9738, "lng": 77.6119}}},
    {"description": "HSR Layout, Bengaluru, Karnataka, India", "geometry": {"location": {"lat": 12.9141, "lng": 77.6411}}},
    {"description": "Whitefield, Bengaluru, Karnataka, India", "geometry": {"location": {"lat": 12.9698, "lng": 77.7499}}},
    {"description": "Jayanagar, Bengaluru, Karnataka, India", "geometry": {"location": {"lat": 12.9308, "lng": 77.5838}}},
    {"description": "Electronic City, Bengaluru, Karnataka, India", "geometry": {"location": {"lat": 12.8452, "lng": 77.6602}}},
    {"description": "Hebbal, Bengaluru, Karnataka, India", "geometry": {"location": {"lat": 13.0359, "lng": 77.5970}}},
    {"description": "Malleshwaram, Bengaluru, Karnataka, India", "geometry": {"location": {"lat": 12.9972, "lng": 77.5711}}},
    {"description": "Phoenix Marketcity, Whitefield Road, Bengaluru, India", "geometry": {"location": {"lat": 12.9958, "lng": 77.6964}}},
]

@app.get("/")
def read_root():
    return {"status": "ok", "message": "OptiRoute backend running. Ola API Key configured: " + str(bool(settings.OLA_API_KEY))}

@app.get("/api/usage")
def get_usage():
    # Calculate totals
    real_total = sum(usage_stats["real"].values())
    mock_total = sum(usage_stats["mock"].values())
    return {
        "real": usage_stats["real"],
        "mock": usage_stats["mock"],
        "real_total": real_total,
        "mock_total": mock_total,
        "total_calls": real_total + mock_total,
        "free_limit_monthly": 5000000,
        "ola_api_key_configured": bool(settings.OLA_API_KEY)
    }


@app.get("/api/autocomplete")
async def autocomplete(q: str = Query(..., min_length=1)):
    if not settings.OLA_API_KEY:
        usage_stats["mock"]["autocomplete"] += 1
        # Filter mock data by query string
        filtered = [
            {
                "place_id": f"mock_{i}",
                "description": item["description"],
                "geometry": item["geometry"]
            }
            for i, item in enumerate(BENGALURU_MOCKS)
            if q.lower() in item["description"].lower()
        ]
        return {"predictions": filtered if filtered else [{"place_id": "mock_default", "description": f"{q}, Bengaluru, Karnataka, India", "geometry": {"location": {"lat": 12.9716, "lng": 77.5946}}}]}
        
    try:
        predictions = await provider.autocomplete(q)
        usage_stats["real"]["autocomplete"] += 1
        return {"predictions": predictions}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

def compute_mock_distance_matrix(locations: List[Location]) -> List[List[dict]]:
    # Compute simple Euclidean distances scaled to realistic driving paths
    n = len(locations)
    matrix = [[{"duration": 0, "distance": 0} for _ in range(n)] for _ in range(n)]
    for i in range(n):
        for j in range(n):
            if i == j:
                continue
            # Distance in km approx
            lat1, lng1 = locations[i].latitude, locations[i].longitude
            lat2, lng2 = locations[j].latitude, locations[j].longitude
            
            # Haversine formula approximation
            dlat = math.radians(lat2 - lat1)
            dlng = math.radians(lng2 - lng1)
            a = math.sin(dlat/2)**2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng/2)**2
            c = 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))
            km = 6371 * c
            
            # scale it: road distance is usually 1.3x - 1.5x Euclidean
            road_distance_meters = int(km * 1.35 * 1000)
            
            # average speed in Bengaluru is ~15-20 km/h (4-5.5 m/s) with traffic variations
            avg_speed_m_s = 4.5 + random.uniform(-1.0, 1.0)
            duration_seconds = int(road_distance_meters / avg_speed_m_s)
            
            matrix[i][j] = {
                "duration": duration_seconds,
                "distance": road_distance_meters
            }
    return matrix

@app.post("/api/optimize", response_model=OptimizeResponse)
async def optimize(request: OptimizeRequest):
    locations = request.locations
    if len(locations) < 2:
        raise HTTPException(status_code=400, detail="Must provide at least 2 locations to optimize.")
    if len(locations) > 12:
        raise HTTPException(status_code=400, detail="Maximum 12 locations supported.")

    try:
        # 1. Fetch distance matrix
        if settings.OLA_API_KEY:
            try:
                matrix = await provider.get_distance_matrix(locations)
                usage_stats["real"]["distance_matrix"] += 1
            except Exception as matrix_err:
                # Fallback to mock matrix if Ola API fails due to quota/credentials
                matrix = compute_mock_distance_matrix(locations)
                usage_stats["mock"]["distance_matrix"] += 1
        else:
            matrix = compute_mock_distance_matrix(locations)
            usage_stats["mock"]["distance_matrix"] += 1

        # Extract only durations for the solver
        duration_matrix = [[element["duration"] for element in row] for row in matrix]

        # 2. Run OR-Tools solver (asymmetric open-loop TSP)
        optimized_indices = solve_open_loop_tsp(duration_matrix)

        # Reorder locations based on optimized sequence
        optimized_locations = [locations[idx] for idx in optimized_indices]

        # 3. Fetch final route polyline and path stats
        polyline = ""
        total_distance = 0.0
        total_duration = 0.0
        steps = []

        if settings.OLA_API_KEY:
            try:
                # Origin is the first node, destination is the last node
                origin = optimized_locations[0]
                destination = optimized_locations[-1]
                waypoints = optimized_locations[1:-1]
                
                directions = await provider.get_directions(origin, destination, waypoints)
                usage_stats["real"]["directions"] += 1
                polyline = directions.get("polyline", "")
                total_distance = directions.get("distance_meters", 0.0)
                total_duration = directions.get("duration_seconds", 0.0)
                
                # Build steps
                legs = directions.get("legs", [])
                for i in range(1, len(optimized_locations)):
                    leg_dist = legs[i-1]["distance"] if i-1 < len(legs) else matrix[optimized_indices[i-1]][optimized_indices[i]]["distance"]
                    leg_dur = legs[i-1]["duration"] if i-1 < len(legs) else matrix[optimized_indices[i-1]][optimized_indices[i]]["duration"]
                    steps.append(RouteStep(
                        location=optimized_locations[i],
                        sequence_index=i,
                        distance_from_previous_meters=leg_dist,
                        duration_from_previous_seconds=leg_dur
                    ))
            except Exception as dir_err:
                # fallback if Directions fails
                usage_stats["mock"]["directions"] += 1
        else:
            usage_stats["mock"]["directions"] += 1

        # Fallback calculation if no polyline was retrieved (either key missing or API error)
        if not polyline:
            # We don't have an official polyline, so we'll pass an empty string or generate simple segment connections
            # We'll calculate totals from the distance matrix
            for i in range(1, len(optimized_locations)):
                prev_idx = optimized_indices[i-1]
                curr_idx = optimized_indices[i]
                leg_dist = matrix[prev_idx][curr_idx]["distance"]
                leg_dur = matrix[prev_idx][curr_idx]["duration"]
                total_distance += leg_dist
                total_duration += leg_dur
                steps.append(RouteStep(
                    location=optimized_locations[i],
                    sequence_index=i,
                    distance_from_previous_meters=leg_dist,
                    duration_from_previous_seconds=leg_dur
                ))
            
            # Simple polyline builder for mock rendering (will decode to straight lines on the map client)
            # In real case, MapLibre can draw straight segments if polyline is empty, or we can encode a simple line
            polyline = ""

        return OptimizeResponse(
            optimized_locations=optimized_locations,
            polyline=polyline,
            total_distance_meters=total_distance,
            total_duration_seconds=total_duration,
            steps=steps
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
