from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from app.config import settings
from app.routers import admin_units, health
from app.session import engine
from app.routers import admin_units, health, weather
from app.routers import admin_units, documents, health, weather
from app.routers import admin_units, ai, documents, health, weather

@asynccontextmanager
async def lifespan(app: FastAPI):
    yield                      # the app runs while we're paused here
    await engine.dispose()     # on shutdown, close database connections


app = FastAPI(
    title="Nepal Ward-Level Disaster Risk Intelligence API",
    version="0.1.0",
    description="Early demo, not an official risk assessment. Hazard scores rank wards by published "
                "hazard models; guidance documents are samples.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

# The nationwide ward layer is several megabytes of GeoJSON; gzip shrinks it
# to roughly a quarter.
app.add_middleware(GZipMiddleware, minimum_size=1000)

app.include_router(health.router, prefix="/api/v1")
app.include_router(admin_units.router, prefix="/api/v1")
app.include_router(weather.router, prefix="/api/v1")
app.include_router(documents.router, prefix="/api/v1")
app.include_router(ai.router, prefix="/api/v1")