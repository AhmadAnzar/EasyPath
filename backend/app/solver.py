# pyrefly: ignore [missing-import]
from ortools.constraint_solver import routing_enums_pb2
# pyrefly: ignore [missing-import]
from ortools.constraint_solver import pywrapcp
from typing import List, Tuple
import logging

logger = logging.getLogger(__name__)

def solve_open_loop_tsp(time_matrix: List[List[int]]) -> List[int]:
    """
    Solves an asymmetric open-loop TSP starting at node 0 and ending at any optimal node.
    Uses the dummy-node technique to make the vehicle end at a virtual node N (which has 0 cost from all nodes).
    Returns the optimal sequence of indices (e.g. [0, 2, 1, 3]).
    """
    n = len(time_matrix)
    if n <= 1:
        return list(range(n))
    if n == 2:
        return [0, 1]

    # Create dummy matrix of size (n+1) x (n+1)
    # The dummy node is at index n.
    # Travel cost from any real node to dummy node is 0.
    # Travel cost from dummy node to any node is 0.
    extended_matrix = []
    for i in range(n):
        row = list(time_matrix[i])
        row.append(0)  # cost to dummy node
        extended_matrix.append(row)
    
    # Add dummy node's row (all zeros)
    extended_matrix.append([0] * (n + 1))

    # Define routing parameters: N+1 nodes, 1 vehicle, starts at 0, ends at n (dummy node)
    num_nodes = n + 1
    num_vehicles = 1
    depot_start = 0
    depot_end = n

    manager = pywrapcp.RoutingIndexManager(num_nodes, num_vehicles, [depot_start], [depot_end])
    routing = pywrapcp.RoutingModel(manager)

    def time_callback(from_index, to_index):
        # Convert routing variable indices to matrix NodeIndex.
        from_node = manager.IndexToNode(from_index)
        to_node = manager.IndexToNode(to_index)
        return extended_matrix[from_node][to_node]

    transit_callback_index = routing.RegisterTransitCallback(time_callback)
    
    # Define cost of each arc.
    routing.SetArcCostEvaluatorOfAllVehicles(transit_callback_index)

    # Search parameters
    search_parameters = pywrapcp.DefaultRoutingSearchParameters()
    search_parameters.first_solution_strategy = (
        routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    )

    logger.info(f"Solving TSP for {n} destinations using OR-Tools")
    solution = routing.SolveWithParameters(search_parameters)

    if not solution:
        logger.warning("OR-Tools failed to find a TSP solution. Falling back to default order.")
        return list(range(n))

    # Extract sequence from solution
    index = routing.Start(0)
    route = []
    while not routing.IsEnd(index):
        node = manager.IndexToNode(index)
        # Exclude the dummy node from the final route sequence
        if node < n:
            route.append(node)
        index = solution.Value(routing.NextVar(index))
        
    return route
