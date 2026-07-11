from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from typing import List, Optional
import math
import random
import logging

from app.models import OptimizeRequest, OptimizeResponse, Location, RouteStep, DualOptimizeResponse
from app.providers import OlaMapsProvider
from app.solver import solve_open_loop_tsp
from app.config import settings

logger = logging.getLogger(__name__)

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
    }
}

@app.get("/")
def read_root():
    return {"status": "ok", "message": "OptiRoute backend running. Ola API Key configured: " + str(bool(settings.OLA_API_KEY))}

@app.get("/api/usage")
def get_usage():
    real_total = sum(usage_stats["real"].values())
    return {
        "real": usage_stats["real"],
        "mock": {
            "autocomplete": 0,
            "distance_matrix": 0,
            "directions": 0,
        },
        "real_total": real_total,
        "mock_total": 0,
        "total_calls": real_total,
        "free_limit_monthly": 5000000,
        "ola_api_key_configured": bool(settings.OLA_API_KEY)
    }


@app.get("/api/autocomplete")
async def autocomplete(q: str = Query(..., min_length=1)):
    if not settings.OLA_API_KEY:
        raise HTTPException(status_code=400, detail="Ola API Key is not configured. Please set OLA_API_KEY in the environment.")
        
    try:
        predictions = await provider.autocomplete(q)
        usage_stats["real"]["autocomplete"] += 1
        return {"predictions": predictions}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# (mock distance matrix calculation helper removed)

async def build_route_details(optimized_locations, optimized_indices, matrix):
    polyline = ""
    total_distance = 0.0
    total_duration = 0.0
    steps = []

    try:
        origin = optimized_locations[0]
        destination = optimized_locations[-1]
        waypoints = optimized_locations[1:-1]
        
        directions = await provider.get_directions(origin, destination, waypoints)
        usage_stats["real"]["directions"] += 1
        polyline = directions.get("polyline", "")
        total_distance = directions.get("distance_meters", 0.0)
        total_duration = directions.get("duration_seconds", 0.0)
        
        # Build steps using directions legs details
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
        logger.error(f"Directions query failed: {dir_err}")

    # Fallback to distance matrix calculations if directions query failed or returned no polyline
    if not polyline:
        total_distance = 0.0
        total_duration = 0.0
        steps = []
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
        polyline = ""

    return OptimizeResponse(
        optimized_locations=optimized_locations,
        polyline=polyline,
        total_distance_meters=total_distance,
        total_duration_seconds=total_duration,
        steps=steps
    )

@app.post("/api/optimize", response_model=DualOptimizeResponse)
async def optimize(request: OptimizeRequest):
    locations = request.locations
    if len(locations) < 2:
        raise HTTPException(status_code=400, detail="Must provide at least 2 locations to optimize.")
    if len(locations) > 12:
        raise HTTPException(status_code=400, detail="Maximum 12 locations supported.")

    try:
        # 1. Fetch distance matrix
        if not settings.OLA_API_KEY:
            raise HTTPException(status_code=400, detail="Ola API Key is not configured. Please set OLA_API_KEY in the environment.")
            
        try:
            matrix = await provider.get_distance_matrix(locations)
            usage_stats["real"]["distance_matrix"] += 1
        except Exception as matrix_err:
            logger.error(f"Distance matrix query failed: {matrix_err}")
            raise HTTPException(status_code=500, detail=f"Failed to query Ola Distance Matrix API: {str(matrix_err)}")

        # Extract duration matrix (for Fastest) and distance matrix (for Shortest)
        duration_matrix = [[element["duration"] for element in row] for row in matrix]
        distance_matrix = [[element["distance"] for element in row] for row in matrix]

        # 2. Run OR-Tools solver for Fastest route (optimized on travel durations)
        fastest_indices = solve_open_loop_tsp(duration_matrix)
        fastest_locations = [locations[idx] for idx in fastest_indices]
        fastest_route = await build_route_details(fastest_locations, fastest_indices, matrix)

        # 3. Run OR-Tools solver for Shortest route (optimized on travel distances)
        shortest_indices = solve_open_loop_tsp(distance_matrix)
        shortest_locations = [locations[idx] for idx in shortest_indices]
        shortest_route = await build_route_details(shortest_locations, shortest_indices, matrix)

        return DualOptimizeResponse(
            fastest=fastest_route,
            shortest=shortest_route
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
