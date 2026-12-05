# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS frontend
WORKDIR /work
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY frontend/ ./
RUN pnpm build

FROM ghcr.io/astral-sh/uv:0.13.6 AS uv
FROM python:3.12-slim-bookworm AS python-build
WORKDIR /app/backend
COPY --from=uv /uv /usr/local/bin/uv
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

FROM python:3.12-slim-bookworm
ENV PATH="/app/backend/.venv/bin:$PATH" PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 FRONTEND_DIST=/app/frontend/dist
WORKDIR /app/backend
RUN groupadd --gid 10001 weekscope && useradd --uid 10001 --gid weekscope --no-create-home weekscope
COPY --from=python-build /app/backend/.venv .venv
COPY backend/weekscope weekscope
COPY backend/alembic alembic
COPY backend/alembic.ini ./
COPY --from=frontend /work/dist /app/frontend/dist
USER 10001:10001
EXPOSE 8000
CMD ["uvicorn", "weekscope.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
