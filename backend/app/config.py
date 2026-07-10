import os
from dotenv import load_dotenv

# Load .env file if it exists
load_dotenv()

class Config:
    OLA_API_KEY: str = os.getenv("OLA_API_KEY", "")
    # Default port for FastAPI
    PORT: int = int(os.getenv("PORT", "8000"))
    HOST: str = os.getenv("HOST", "0.0.0.0")

settings = Config()
