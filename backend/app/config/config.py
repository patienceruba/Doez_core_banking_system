from pydantic_settings import BaseSettings
from typing import Optional

class Settings(BaseSettings):
    PROJECT_NAME: str = "DOEZ Core Banking System (CBS)"
    VERSION: str = "1.0.0"
    API_V1_STR: str = "/api/v1"

    # Database configuration (Monolith + Microservices Database-per-Service)
    DB_HOST: str = "localhost"
    DB_PORT: int = 5432
    DB_USER: str = "doez_cbs_user"
    DB_PASSWORD: str = "Star12"
    DB_NAME: str = "doez_cbs_db"
    DATABASE_URL: Optional[str] = None

    IDENTITY_DB_NAME: str = "doez_identity_db"
    IDENTITY_DATABASE_URL: Optional[str] = None
    ACCOUNTS_DB_NAME: str = "doez_accounts_db"
    ACCOUNTS_DATABASE_URL: Optional[str] = None
    LEDGER_DB_NAME: str = "doez_ledger_db"
    LEDGER_DATABASE_URL: Optional[str] = None
    LOANS_DB_NAME: str = "doez_loans_db"
    LOANS_DATABASE_URL: Optional[str] = None
    ASSETS_DB_NAME: str = "doez_assets_db"
    ASSETS_DATABASE_URL: Optional[str] = None
    PAYMENTS_DB_NAME: str = "doez_payments_db"
    PAYMENTS_DATABASE_URL: Optional[str] = None
    REPORTING_DB_NAME: str = "doez_reporting_db"
    REPORTING_DATABASE_URL: Optional[str] = None

    # Microservice Runtime & Service Mesh URLs
    SERVICE_ROLE: str = "monolith"
    INTERNAL_SERVICE_KEY: str = "DOEZ-INTERNAL-SERVICE-KEY-2026"
    IDENTITY_SERVICE_URL: str = "http://127.0.0.1:8001"
    ACCOUNTS_SERVICE_URL: str = "http://127.0.0.1:8002"
    LEDGER_SERVICE_URL: str = "http://127.0.0.1:8003"
    LOANS_SERVICE_URL: str = "http://127.0.0.1:8004"
    ASSETS_SERVICE_URL: str = "http://127.0.0.1:8006"
    PAYMENTS_SERVICE_URL: str = "http://127.0.0.1:8007"
    REPORTING_SERVICE_URL: str = "http://127.0.0.1:8009"
    MOMO_SERVICE_URL: str = "http://127.0.0.1:8008"
    LICENSE_ENGINE_URL: str = "http://127.0.0.1:8005"

    # JWT / Auth configuration
    SECRET_KEY: str = "CHANGE-ME-IN-PRODUCTION-USE-A-LONG-RANDOM-SECRET"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60          # 1 hour
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7             # 7 days
    MAX_LOGIN_ATTEMPTS: int = 5                    # lock after N failures

    # Exchange Rate API
    EXCHANGERATE_API_KEY: str = "e2f81ac75c8b656a9327b332"
    API_KEY: str = "e2f81ac75c8b656a9327b332"
    API_LINK: str = "https://v6.exchangerate-api.com/v6/e2f81ac75c8b656a9327b332/latest/USD"
    EXCHANGERATE_API_BASE_URL: str = "https://v6.exchangerate-api.com/v6"
 
    # SMTP / Email Configuration
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 465
    SMTP_EMAIL: str = "doezsolution@gmail.com"
    SMTP_PASSWORD: str = "ehnm jumt kqwc okyd"
    SMTP_USE_SSL: bool = True
    SMTP_FROM_NAME: str = "DOEZ CBS Security"
    REQUIRE_OTP_LOGIN: bool = True

    # Multi-Port Architecture: Core Banking (Port 8000) vs License Authority Engine (Port 8005)
    CBS_PORT: int = 8000
    LICENSE_ENGINE_PORT: int = 8005
    LICENSE_ENGINE_HOST: str = "0.0.0.0"
    LICENSE_AUTHORITY_API_KEY: str = "DOEZ-LIC-AUTHORITY-MASTER-2026"
    LICENSE_AUTHORITY_SECRET_SALT: str = "DOEZ-CBS-REGULATORY-CRYPTOGRAPHIC-LICENSE-SALT-v1"

    DB_SSLMODE: str = "disable"

    def _build_db_url(self, explicit_url: Optional[str], db_name: str) -> str:
        if explicit_url:
            url = explicit_url
            if url.startswith("postgresql://"):
                url = url.replace("postgresql://", "postgresql+psycopg2://", 1)
            if "sslmode=" not in url and self.DB_SSLMODE:
                sep = "&" if "?" in url else "?"
                url = f"{url}{sep}sslmode={self.DB_SSLMODE}"
            return url
        ssl_suffix = f"?sslmode={self.DB_SSLMODE}" if self.DB_SSLMODE else ""
        return f"postgresql+psycopg2://{self.DB_USER}:{self.DB_PASSWORD}@{self.DB_HOST}:{self.DB_PORT}/{db_name}{ssl_suffix}"

    @property
    def get_database_url(self) -> str:
        return self._build_db_url(self.DATABASE_URL, self.DB_NAME)

    @property
    def get_identity_database_url(self) -> str:
        return self._build_db_url(self.IDENTITY_DATABASE_URL, self.IDENTITY_DB_NAME)

    @property
    def get_accounts_database_url(self) -> str:
        return self._build_db_url(self.ACCOUNTS_DATABASE_URL, self.ACCOUNTS_DB_NAME)

    @property
    def get_ledger_database_url(self) -> str:
        return self._build_db_url(self.LEDGER_DATABASE_URL, self.LEDGER_DB_NAME)

    @property
    def get_assets_database_url(self) -> str:
        return self._build_db_url(self.ASSETS_DATABASE_URL, self.ASSETS_DB_NAME)

    @property
    def get_loans_database_url(self) -> str:
        return self._build_db_url(self.LOANS_DATABASE_URL, self.LOANS_DB_NAME)

    @property
    def get_payments_database_url(self) -> str:
        return self._build_db_url(self.PAYMENTS_DATABASE_URL, self.PAYMENTS_DB_NAME)

    @property
    def get_reporting_database_url(self) -> str:
        return self._build_db_url(self.REPORTING_DATABASE_URL, self.REPORTING_DB_NAME)

    class Config:
        env_file = ".env"
        extra = "ignore"

settings = Settings()
