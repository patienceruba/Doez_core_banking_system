from pathlib import Path
from fastapi import FastAPI, Response
from fastapi.responses import HTMLResponse
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.routers import router as license_router

WEB_DIR = Path(__file__).resolve().parent / "web"

app = FastAPI(
    title=settings.PROJECT_NAME,
    description="Sovereign Cryptographic License Minting & Key Management Service (Isolated on Port 8005)",
    version=settings.VERSION,
    docs_url="/docs",
    redoc_url="/redoc",
)

# Enable CORS for direct front-end communication or reverse proxy
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount Routers
app.include_router(license_router)


@app.get("/static/{file_path:path}")
def serve_static(file_path: str):
    """Serve visual portal assets with explicit MIME types without extra dependencies."""
    target = WEB_DIR / file_path
    if not target.is_file():
        return Response(content="File not found", status_code=404)

    media_type = "text/plain"
    if file_path.endswith(".css"):
        media_type = "text/css"
    elif file_path.endswith(".js"):
        media_type = "application/javascript"
    elif file_path.endswith(".html"):
        media_type = "text/html"
    elif file_path.endswith(".svg"):
        media_type = "image/svg+xml"
    elif file_path.endswith(".png"):
        media_type = "image/png"
    elif file_path.endswith(".ico"):
        media_type = "image/x-icon"

    with open(target, "rb") as f:
        return Response(content=f.read(), media_type=media_type)


@app.get("/", response_class=HTMLResponse, tags=["Sovereign Portal"])
@app.get("/portal", response_class=HTMLResponse, tags=["Sovereign Portal"])
@app.get("/ui", response_class=HTMLResponse, tags=["Sovereign Portal"])
def index_portal():
    """Serve standalone License Authority visual management portal on Port 8005."""
    index_file = WEB_DIR / "index.html"
    if index_file.is_file():
        return HTMLResponse(content=index_file.read_text(encoding="utf-8"))
    return HTMLResponse(content="<h1>Doez License Authority Engine (Port 8005)</h1><p>Web portal files not found.</p>")


@app.get("/health", tags=["Health"])
def health():
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "port": settings.LICENSE_ENGINE_PORT
    }
