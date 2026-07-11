from pydantic import BaseModel
from typing import List, Optional

class Location(BaseModel):
    id: Optional[str] = None
    name: str
    latitude: float
    longitude: float

class OptimizeRequest(BaseModel):
    locations: List[Location]

class RouteStep(BaseModel):
    location: Location
    sequence_index: int
    distance_from_previous_meters: float
    duration_from_previous_seconds: float

class OptimizeResponse(BaseModel):
    optimized_locations: List[Location]
    polyline: Optional[str] = None
    total_distance_meters: float
    total_duration_seconds: float
    steps: List[RouteStep]

class DualOptimizeResponse(BaseModel):
    fastest: OptimizeResponse
    shortest: OptimizeResponse
