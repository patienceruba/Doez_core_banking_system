import os
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    PROJECT_NAME: str = "DOEZ CBS License Generation Authority Engine"
    VERSION: str = "2.0.0"
    API_V1_STR: str = "/api/v1"

    # Engine Network Binding (Dedicated Port 8005)
    LICENSE_ENGINE_PORT: int = 8005
    LICENSE_ENGINE_HOST: str = "0.0.0.0"

    # Core Banking System Operational Reference Port
    CBS_PORT: int = 8000

    # Authority Master Access Key & Cryptographic Signing Seed
    LICENSE_AUTHORITY_API_KEY: str = "DOEZ-LIC-AUTHORITY-MASTER-2026"
    LICENSE_AUTHORITY_SECRET_SALT: str = "DOEZ-CBS-REGULATORY-CRYPTOGRAPHIC-LICENSE-SALT-v1"

    class Config:
        env_file = ".env"
        extra = "ignore"

settings = Settings()
