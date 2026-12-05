import logging
import os
from pathlib import Path
from time import monotonic
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.staticfiles import StaticFiles

from . import auth, connections, schedules, settings, tasks
from .db import engine

log = logging.getLogger("uvicorn.error")
logging.getLogger("httpx").setLevel(logging.WARNING)
app = FastAPI(
    title="Weekscope",
    version="0.1.0",
    docs_url="/api/docs",
    redoc_url=None,
    openapi_url="/api/openapi.json",
    swagger_ui_oauth2_redirect_url=None,
)
for router in (auth.router, settings.router, connections.router, tasks.router, schedules.router):
    app.include_router(router)


@app.middleware("http")
async def observe(request: Request, call_next):
    request_id, started = str(uuid4()), monotonic()
    try:
        response = await call_next(request)
    except Exception as exc:  # noqa: BLE001 -- final boundary for private request data
        # Database and provider exceptions may contain private row data or request URLs.
        log.error("request_id=%s exception=%s", request_id, type(exc).__name__)
        response = JSONResponse({"detail": "Request failed. Try again."}, status_code=500)
    route = getattr(request.scope.get("route"), "path", "unmatched")
    response.headers["X-Request-ID"] = request_id
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    if request.url.path.startswith("/api"):
        response.headers["Cache-Control"] = "private, no-store"
    log.info(
        "request_id=%s method=%s route=%s status=%s duration_ms=%.1f",
        request_id,
        request.method,
        route,
        response.status_code,
        (monotonic() - started) * 1000,
    )
    return response


@app.get("/health/live")
def live():
    return {"status": "live"}


@app.get("/health/ready")
def ready():
    try:
        with engine().connect() as connection:
            # Verify the schema exists in addition to the connection itself.
            connection.execute(text("SELECT id FROM schedule_snapshots LIMIT 0"))
    except SQLAlchemyError as exc:
        raise HTTPException(503, "Database unavailable.") from exc
    return {"status": "ready"}


@app.exception_handler(StarletteHTTPException)
async def frontend_or_error(request: Request, error: StarletteHTTPException):
    path = request.url.path.lstrip("/")
    if (
        error.status_code != 404
        or request.method not in {"GET", "HEAD"}
        or path.split("/", 1)[0] in {"api", "health"}
    ):
        return await http_exception_handler(request, error)
    default = Path(__file__).resolve().parents[2] / "frontend" / "dist"
    directory = Path(os.environ.get("FRONTEND_DIST", default))
    if not (directory / "index.html").is_file():
        return JSONResponse({"detail": "Frontend assets have not been built."}, status_code=503)
    files = StaticFiles(directory=directory)
    try:
        return await files.get_response(path, request.scope)
    except StarletteHTTPException as exc:
        if exc.status_code != 404 or path.startswith("assets/") or "." in path.rsplit("/", 1)[-1]:
            return await http_exception_handler(request, exc)
    return FileResponse(directory / "index.html", headers={"Cache-Control": "no-cache"})
