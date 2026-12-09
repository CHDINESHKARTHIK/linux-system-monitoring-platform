from datetime import datetime, timezone
from pathlib import Path
import socket
from typing import Literal

from fastapi import FastAPI, HTTPException, Query, status
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
import psycopg

from db import get_db_connection
from monitor import collect_metrics

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

RANGE_HOURS = {
    "1h": 1,
    "6h": 6,
    "24h": 24,
    "7d": 168,
}

app = FastAPI()
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

INSERT_METRICS_SQL = """
    INSERT INTO system_metrics (
        hostname,
        cpu_usage_percent,
        ram_usage_percent,
        ram_total_gb,
        ram_used_gb,
        disk_usage_percent,
        disk_total_gb,
        disk_used_gb
    )
    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
    RETURNING id, recorded_at;
"""

SELECT_HISTORY_SQL = """
    SELECT
        id,
        hostname,
        cpu_usage_percent,
        ram_usage_percent,
        ram_total_gb,
        ram_used_gb,
        disk_usage_percent,
        disk_total_gb,
        disk_used_gb,
        recorded_at
    FROM (
        SELECT
            id,
            hostname,
            cpu_usage_percent,
            ram_usage_percent,
            ram_total_gb,
            ram_used_gb,
            disk_usage_percent,
            disk_total_gb,
            disk_used_gb,
            recorded_at
        FROM system_metrics
        WHERE recorded_at >= LOCALTIMESTAMP - make_interval(hours => %s)
        ORDER BY recorded_at DESC, id DESC
        LIMIT %s
    ) AS recent_metrics
    ORDER BY recorded_at ASC, id ASC;
"""


@app.get("/")
def root():
    return {
        "message": "Linux Monitoring API is running",
        "status": "healthy",
    }


@app.get("/health")
def health():
    return {
        "status": "healthy",
    }


@app.get("/dashboard")
def dashboard():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/metrics")
def metrics():
    current_metrics = collect_metrics()
    current_metrics["hostname"] = socket.gethostname()[:100]
    current_metrics["collected_at"] = datetime.now(timezone.utc).isoformat()
    return current_metrics


@app.get("/metrics/history")
def metrics_history(
    range: Literal["1h", "6h", "24h", "7d"] = Query(default="1h"),
    limit: int = Query(default=1000, ge=1, le=5000),
):
    hours = RANGE_HOURS[range]

    try:
        with get_db_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT current_setting('TIMEZONE');")
                session_timezone = cur.fetchone()[0]
                cur.execute(SELECT_HISTORY_SQL, (hours, limit))
                rows = cur.fetchall()
    except psycopg.OperationalError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to connect to or authenticate with PostgreSQL database.",
        )
    except psycopg.Error:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to retrieve historical metrics from PostgreSQL.",
        )
    except (RuntimeError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Database configuration error: check required environment variables.",
        )

    records = [
        {
            "id": row[0],
            "hostname": row[1],
            "cpu_usage_percent": float(row[2]) if row[2] is not None else None,
            "ram_usage_percent": float(row[3]) if row[3] is not None else None,
            "ram_total_gb": float(row[4]) if row[4] is not None else None,
            "ram_used_gb": float(row[5]) if row[5] is not None else None,
            "disk_usage_percent": float(row[6]) if row[6] is not None else None,
            "disk_total_gb": float(row[7]) if row[7] is not None else None,
            "disk_used_gb": float(row[8]) if row[8] is not None else None,
            "recorded_at": row[9].isoformat() if row[9] is not None else None,
        }
        for row in rows
    ]

    return {
        "range": range,
        "timezone": session_timezone,
        "timestamp_provenance_verified": False,
        "timestamp_note": (
            "system_metrics.recorded_at is TIMESTAMP WITHOUT TIME ZONE with no per-row "
            "insertion timezone metadata; timestamps are returned without a UTC offset "
            "rather than assuming all historical rows were inserted in UTC."
        ),
        "count": len(records),
        "records": records,
    }


@app.post("/metrics/record", status_code=status.HTTP_201_CREATED)
def record_metrics():
    current_metrics = collect_metrics()
    hostname = socket.gethostname()[:100]

    params = (
        hostname,
        current_metrics["cpu_usage_percent"],
        current_metrics["ram"]["usage_percent"],
        current_metrics["ram"]["total_gb"],
        current_metrics["ram"]["used_gb"],
        current_metrics["disk"]["usage_percent"],
        current_metrics["disk"]["total_gb"],
        current_metrics["disk"]["used_gb"],
    )

    try:
        with get_db_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SET TIME ZONE 'UTC';")
                cur.execute(INSERT_METRICS_SQL, params)
                row_id, saved_at = cur.fetchone()
    except psycopg.OperationalError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to connect to or authenticate with PostgreSQL database.",
        )
    except psycopg.Error:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to save metrics to PostgreSQL.",
        )
    except (RuntimeError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Database configuration error: check required environment variables.",
        )

    return {
        "status": "recorded",
        "id": row_id,
        "hostname": hostname,
        "recorded_at": (
            saved_at.astimezone(timezone.utc).isoformat()
            if saved_at.tzinfo is not None
            else saved_at.replace(tzinfo=timezone.utc).isoformat()
        ),
        "metrics": current_metrics,
    }
