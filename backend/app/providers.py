import httpx
import math
from typing import List, Dict, Any, Optional
from app.models import Location
from app.config import settings
import logging

logger = logging.getLogger(__name__)

def haversine_distance_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371000.0  # Earth radius in meters
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return R * c

class MapsProvider:
    async def get_distance_matrix(self, locations: List[Location]) -> List[List[Dict[str, Any]]]:
        """
        Returns an NxN matrix where matrix[i][j] is a dictionary with:
        - "duration": travel time in seconds
        - "distance": travel distance in meters
        """
        raise NotImplementedError

    async def get_directions(self, origin: Location, destination: Location, waypoints: List[Location]) -> Dict[str, Any]:
        """
        Returns directions details:
        - "polyline": encoded polyline string
        - "distance_meters": total distance
        - "duration_seconds": total duration
        - "legs": details of each leg (distance, duration)
        """
        raise NotImplementedError

    async def autocomplete(self, text: str) -> List[Dict[str, Any]]:
        """
        Returns autocomplete suggestions.
        """
        raise NotImplementedError


class OlaMapsProvider(MapsProvider):
    def __init__(self):
        self.api_key = settings.OLA_API_KEY
        self.base_url = "https://api.olamaps.io"

    async def get_distance_matrix(self, locations: List[Location]) -> List[List[Dict[str, Any]]]:
        if not self.api_key:
            raise ValueError("Ola API Key is not configured. Please set OLA_API_KEY in the environment.")
        
        # Build coordinates query
        # Format: lat,lng|lat,lng|lat,lng
        coords_str = "|".join([f"{loc.latitude},{loc.longitude}" for loc in locations])
        
        url = f"{self.base_url}/routing/v1/distanceMatrix"
        params = {
            "origins": coords_str,
            "destinations": coords_str,
            "api_key": self.api_key,
            "route_preference": "fastest"
        }
        
        logger.info(f"Requesting distance matrix for {len(locations)} locations from Ola Maps")
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.get(url, params=params, headers={"X-Request-Id": "optiroute-matrix"})
            if response.status_code != 200:
                logger.error(f"Ola Distance Matrix API failed with status {response.status_code}: {response.text}")
                raise Exception(f"Ola Maps Distance Matrix API returned status code {response.status_code}")
            
            data = response.json()
            
        # Parse standard Google-like or Ola-specific response
        # Typically data has 'rows', each row has 'elements', each element has 'duration' and 'distance'
        # Ola Maps response format check:
        # data = {"rows": [{"elements": [{"status": "OK", "duration": 120, "distance": 1500}]}]}
        # Wait, does it have duration/distance directly as ints or inside objects?
        # Standard format from Ola: duration (int, seconds) and distance (int, meters) directly or in value/text object.
        # Let's handle both dynamically:
        n = len(locations)
        matrix = [[{"duration": 0, "distance": 0} for _ in range(n)] for _ in range(n)]
        
        rows = data.get("rows", [])
        for i, row in enumerate(rows):
            elements = row.get("elements", [])
            for j, element in enumerate(elements):
                if i < n and j < n:
                    # Get duration
                    dur_val = 0
                    duration_field = element.get("duration")
                    if isinstance(duration_field, dict):
                        dur_val = duration_field.get("value", 0)
                    elif isinstance(duration_field, (int, float)):
                        dur_val = int(duration_field)
                    
                    # Get distance
                    dist_val = 0
                    distance_field = element.get("distance")
                    if isinstance(distance_field, dict):
                        dist_val = distance_field.get("value", 0)
                    elif isinstance(distance_field, (int, float)):
                        dist_val = int(distance_field)
                    
                    # Sanity check: Detect road-median trapping (U-turn trap)
                    if i != j:
                        loc_from = locations[i]
                        loc_to = locations[j]
                        straight_dist = haversine_distance_meters(
                            loc_from.latitude, loc_from.longitude,
                            loc_to.latitude, loc_to.longitude
                        )
                        # Detect if routed distance is > 4.5x the straight line distance
                        # Capped to paths > 50 meters to avoid division noise on close pins
                        if straight_dist > 50.0:
                            ratio = dist_val / straight_dist
                            if ratio > 4.5:
                                # Apply U-turn trap penalty: multiply duration by 2.5x and add 10 mins
                                dur_val = int(dur_val * 2.5) + 600
                                logger.warning(
                                    f"U-turn trap detected from '{loc_from.name}' to '{loc_to.name}'. "
                                    f"Routed: {dist_val}m, Straight: {int(straight_dist)}m (Ratio: {ratio:.1f}x). "
                                    f"Applying cost penalty. New duration: {dur_val}s"
                                )
                        
                    matrix[i][j] = {
                        "duration": dur_val,
                        "distance": dist_val
                    }
        return matrix

    async def get_directions(self, origin: Location, destination: Location, waypoints: List[Location]) -> Dict[str, Any]:
        if not self.api_key:
            raise ValueError("Ola API Key is not configured. Please set OLA_API_KEY in the environment.")
            
        url = f"{self.base_url}/routing/v1/directions"
        
        origin_str = f"{origin.latitude},{origin.longitude}"
        dest_str = f"{destination.latitude},{destination.longitude}"
        
        params = {
            "origin": origin_str,
            "destination": dest_str,
            "api_key": self.api_key,
            "route_preference": "fastest"
        }
        
        if waypoints:
            params["waypoints"] = "|".join([f"{wp.latitude},{wp.longitude}" for wp in waypoints])
            
        logger.info(f"Requesting directions from {origin_str} to {dest_str} via {len(waypoints)} waypoints")
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(url, params=params, headers={"X-Request-Id": "optiroute-directions"})
            if response.status_code != 200:
                logger.error(f"Ola Directions API failed with status {response.status_code}: {response.text}")
                raise Exception(f"Ola Maps Directions API returned status code {response.status_code}")
                
            data = response.json()
            
        routes = data.get("routes", [])
        if not routes:
            raise Exception("No routes found in Ola Directions API response")
            
        route = routes[0]
        
        # Extract encoded polyline
        # Sometimes it is under route['overview_polyline']['points'] or route['geometry']
        # Let's inspect route geometry structures and fallback gracefully.
        polyline = ""
        geometry = route.get("geometry", "")
        if isinstance(geometry, str):
            polyline = geometry
        elif isinstance(geometry, dict):
            polyline = geometry.get("coordinates", "") # if it's geojson or encoded points
        
        # Fallback to overview_polyline
        if not polyline:
            overview = route.get("overview_polyline", {})
            if isinstance(overview, dict):
                polyline = overview.get("points", "")
            elif isinstance(overview, str):
                polyline = overview

        # If still not found, check legs for coordinates/polylines
        legs = route.get("legs", [])
        total_dist = 0
        total_dur = 0
        parsed_legs = []
        
        for leg in legs:
            # extract distance and duration
            leg_dist = leg.get("distance", 0)
            if isinstance(leg_dist, dict):
                leg_dist = leg_dist.get("value", 0)
            
            leg_dur = leg.get("duration", 0)
            if isinstance(leg_dur, dict):
                leg_dur = leg_dur.get("value", 0)
                
            total_dist += leg_dist
            total_dur += leg_dur
            parsed_legs.append({
                "distance": leg_dist,
                "duration": leg_dur
            })
            
        return {
            "polyline": polyline,
            "distance_meters": total_dist,
            "duration_seconds": total_dur,
            "legs": parsed_legs
        }

    async def autocomplete(self, text: str) -> List[Dict[str, Any]]:
        if not self.api_key:
            return []
            
        url = f"{self.base_url}/places/v1/autocomplete"
        params = {
            "input": text,
            "api_key": self.api_key
        }
        
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(url, params=params)
            if response.status_code != 200:
                logger.error(f"Ola Autocomplete API failed with status {response.status_code}: {response.text}")
                return []
            
            # The structure is usually predictions or similar list of results
            # Let's extract Predictions or predictions
            data = response.json()
            predictions = data.get("predictions", [])
            return predictions
