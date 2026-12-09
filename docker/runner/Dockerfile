# Pinned Python environment for run containers. Built by the `runner` Compose service.
FROM python:3.12-slim-bookworm AS build
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/opt/venv UV_PYTHON_DOWNLOADS=never
WORKDIR /build
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

FROM python:3.12-slim-bookworm
# Clear the base image's environment; run containers get nothing else.
ENV PYTHON_VERSION= PYTHON_SHA256= GPG_KEY= LANG=C.UTF-8 \
    HOME=/tmp \
    PATH=/opt/venv/bin:/usr/local/bin:/usr/bin:/bin \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONHASHSEED=0
COPY --from=build /opt/venv /opt/venv
COPY fde_sim/ /opt/fde-sim/
RUN python -m compileall -q /opt/fde-sim && mkdir -p /work && command -v timeout
LABEL fde-sim.runner-version="3"
WORKDIR /work
CMD ["python", "-c", "pass"]
