from app.solver import solve_open_loop_tsp

def test_asymmetric_tsp():
    # 4 locations (indices 0, 1, 2, 3)
    # Let's design a matrix where starting at 0:
    # 0 -> 2 is very fast (10 mins)
    # 2 -> 3 is very fast (10 mins)
    # 3 -> 1 is very fast (10 mins)
    # Direct routes or other sequences are very slow.
    # The optimal sequence should be 0 -> 2 -> 3 -> 1.
    matrix = [
        # To: 0,   1,   2,   3
        [0,  100,  10, 100],  # From 0
        [100,  0, 100, 100],  # From 1
        [100, 100,   0,  10],  # From 2
        [100,  10, 100,   0]   # From 3
    ]
    
    sequence = solve_open_loop_tsp(matrix)
    print("Computed Sequence:", sequence)
    assert sequence == [0, 2, 3, 1], f"Expected [0, 2, 3, 1], got {sequence}"
    print("Test passed successfully!")

if __name__ == "__main__":
    test_asymmetric_tsp()
