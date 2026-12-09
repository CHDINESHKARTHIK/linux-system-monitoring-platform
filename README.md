# Linux Monitoring Platform

A full-stack Linux system telemetry platform built with **Python**, **psutil**, **FastAPI**, **PostgreSQL (Psycopg 3)**, and a responsive **HTML/CSS/JavaScript + Chart.js** dashboard. It collects real-time CPU, memory, root disk, per-interface network, and top-process metrics, persists periodic snapshots to PostgreSQL, and visualizes both live and historical resource utilization.

> **Environment Scope Note:** Because `monitor.py` and the FastAPI backend run inside **WSL2 Ubuntu**, all collected CPU, RAM, `/` disk, network interface, and process metrics represent the **WSL2 Linux environment**, not the complete Windows host.

---

## Implemented Features

- **Real-Time Linux Telemetry (`monitor.py`)**
  - **System CPU**: Overall CPU utilization percentage over a 1-second sampling interval.
  - **Memory (RAM)**: Total GB, used GB, and usage percentage via `psutil.virtual_memory()`.
  - **Root Filesystem Disk (`/`)**: Total GB, used GB, free GB, and usage percentage via `psutil.disk_usage('/')`.
  - **Network Monitoring**: Per-interface cumulative counters (`MiB` sent/received, packet counts) and 1-second calculated download/upload speeds (`MiB/s`), safely handling interfaces that disappear between samples.
  - **Process Monitoring**: Top 10 processes by physical RAM (`RSS` in `MiB`) and top 10 processes by CPU utilization (`%`) from a single `psutil.process_iter()` scan, safely handling `AccessDenied`, `NoSuchProcess`, and `ZombieProcess`.
  - **Dual Mode**: Can run standalone in the terminal (`python monitor.py`) or be imported by FastAPI without auto-executing (`if __name__ == "__main__":`).

- **FastAPI Backend & PostgreSQL Persistence (`main.py`, `db.py`)**
  - Exposes live JSON metrics (`GET /metrics`), historical time-range queries (`GET /metrics/history`), database recording (`POST /metrics/record`), health/status routes (`GET /`, `GET /health`), and the web dashboard (`GET /dashboard`, `/static`).
  - Uses parameterized SQL queries with Psycopg 3 and environment-variable-based database credentials (no hardcoded passwords).
  - Enforces UTC session semantics (`SET TIME ZONE 'UTC';`) for newly inserted records in `POST /metrics/record`.
  - Handles database connection, authentication, configuration, and query errors cleanly with HTTP `503` / `500` responses without exposing secrets.

- **Automated Metric Scheduler (`scheduler.py`)**
  - Standard-library-only (`urllib.request`, `json`, `time`) worker that sends `POST http://127.0.0.1:8000/metrics/record` every 30 seconds with a 15-second HTTP request timeout (`REQUEST_TIMEOUT_SECONDS = 15`).
  - Logs HTTP status and saved database record ID, recovers from transient API/connection errors, and supports graceful shutdown with `Ctrl+C`.

- **Interactive Web Dashboard (`static/`)**
  - **Primary Light Theme with Blue Accent + Dark Theme Toggle** persisted in `localStorage`.
  - **Responsive Layout** with collapsible sidebar navigation (`Overview`, `CPU`, `Memory`, `Storage`, `Network`, `Processes`) and clickable overview cards.
  - **Separated Status Indicators**: Tracks FastAPI reachability (`API: Online` / `Unreachable`) separately from overall resource health (`Healthy`, `Warning`, `Critical`, `Unavailable`), derived from CPU (`70%` / `90%`), RAM (`75%` / `90%`), and Disk (`80%` / `90%`). Missing metrics render as `Unavailable` (never `Healthy` or `0%`).
  - **Interactive Historical Charts (Chart.js 4.4.7)**: Hover tooltips and time-range filters (`1h`, `6h`, `24h`, `7d`) for CPU, RAM, and Disk history, plus honest empty states when database records are unavailable or unsupported.
  - **Live Network & Process Tables**: Displays per-interface live speeds/counters and Top 10 CPU/RAM processes.
  - **Overlap-Safe Refresh**: Manual refresh button and toggleable 30-second auto-refresh guarded against concurrent overlapping requests, using `AbortController` timeouts (`12s` for `/metrics`, `8s` for `/metrics/history`, `5s` for `/health`; API availability in the UI is tracked directly from `/metrics`).

---

## Technology Stack

- **Runtime Environment**: WSL2 Ubuntu, Python 3.12
- **System Telemetry**: `psutil` (`7.2.2`)
- **Backend API**: FastAPI (`0.165.2`), Uvicorn (`0.56.0`)
- **Database & Driver**: PostgreSQL, `psycopg[binary]` (`3.3.9`)
- **Scheduler**: Python Standard Library (`urllib.request`, `json`, `time`)
- **Frontend**: HTML5, CSS3 (CSS Variables, Grid/Flexbox), Vanilla JavaScript, Chart.js (`4.4.7` via jsDelivr CDN)

---

## Architecture & Data Flow

```text
+-----------------------+       every 30s        +-----------------------------+
|     scheduler.py      | --- POST /metrics/ --->|          main.py            |
| (Python stdlib loop)  |        record          |     (FastAPI + Uvicorn)     |
+-----------------------+                        +--------------+--------------+
                                                                |
                         +--------------------------------------+--------------------------------------+
                         |                                                                             |
                         v                                                                             v
          +--------------+--------------+                                               +--------------+--------------+
          |         monitor.py          |                                               |            db.py            |
          |  collect_metrics() / psutil |                                               |  psycopg.connect() via env  |
          |  (WSL2 Linux CPU/RAM/Disk/  |                                               +--------------+--------------+
          |   Network/Top-10 Processes) |                                                              |
          +-----------------------------+                                                              v
                                                                                        +--------------+--------------+
+-----------------------+   GET /dashboard, /metrics, /metrics/history                  |         PostgreSQL          |
|    Browser UI         | <-----------------------------------------------------------> |   DB: linux_monitoring      |
|     (static/*)        |                    (via FastAPI endpoints)                    |   Table: system_metrics     |
+-----------+-----------+                                                               +-----------------------------+
            |
            | loads Chart.js 4.4.7 script
            v
+-----------------------+
|   cdn.jsdelivr.net    |
|  (External CDN only)  |
+-----------------------+
```

1. **Live Telemetry**: Calling `GET /metrics` triggers `collect_metrics()` in `monitor.py` and returns live WSL2 Linux metrics alongside the hostname and UTC `collected_at` timestamp.
2. **Scheduled Persistence**: `scheduler.py` calls `POST /metrics/record` (15-second timeout) every 30 seconds. FastAPI collects fresh metrics, sets `SET TIME ZONE 'UTC';` on the PostgreSQL session, inserts the scalar CPU/RAM/disk snapshot into `system_metrics`, and returns the saved `id` and UTC `recorded_at`.
3. **Dashboard Visualization**: Visiting `http://127.0.0.1:8000/dashboard` serves the HTML/CSS/JS files from FastAPI, while the browser loads the Chart.js `4.4.7` library externally from `cdn.jsdelivr.net`. All live telemetry and historical metric data come exclusively from the FastAPI backend (`app.js` and `api.js` poll `/metrics` with a 12-second timeout and `/metrics/history` with an 8-second timeout every 30 seconds without overlapping requests).

---

## Project Folder Structure

```text
linux-montoring/
├── db.py                   # PostgreSQL connection helper using environment variables
├── main.py                 # FastAPI app, API endpoints, static & dashboard serving
├── monitor.py              # psutil telemetry collector and standalone CLI display
├── requirements.txt        # Pinned Python dependencies
├── scheduler.py            # 30-second HTTP polling loop to POST /metrics/record
├── README.md               # Project documentation
└── static/
    ├── index.html          # Dashboard markup and Chart.js CDN script
    ├── css/
    │   └── styles.css      # Light/Dark themes, responsive layout, status badges
    └── js/
        ├── api.js          # Same-origin fetch wrappers with AbortController timeouts
        ├── charts.js       # Chart.js setup, tooltips, empty states, theme sync
        ├── theme.js        # Light/Dark toggle and localStorage persistence
        └── app.js          # View switching, health rules, tables, refresh loop
```

---

## Prerequisites & Installation (WSL2 Ubuntu)

### Prerequisites

- Windows with **WSL2 Ubuntu**
- **Python 3.12+** (`python3`, `python3-venv`)
- **PostgreSQL** running inside WSL2 Ubuntu
- Internet access in the browser on page load (required for the pinned Chart.js `4.4.7` CDN)

### Virtual Environment & Package Installation

Inside WSL2 Ubuntu from the project directory:

```bash
cd /mnt/d/google-projects/linux-montoring
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

---

## PostgreSQL Configuration

The backend expects an existing database named `linux_monitoring`, application user `monitor_app`, and table `system_metrics`. *(No SQL migration file is included in this repository; the `CREATE TABLE` statement below documents the expected schema to run directly in PostgreSQL if the table does not already exist.)*

```sql
CREATE TABLE IF NOT EXISTS system_metrics (
    id BIGSERIAL PRIMARY KEY,
    hostname VARCHAR(100) NOT NULL,
    cpu_usage_percent DECIMAL(5,2),
    ram_usage_percent DECIMAL(5,2),
    ram_total_gb DECIMAL(10,2),
    ram_used_gb DECIMAL(10,2),
    disk_usage_percent DECIMAL(5,2),
    disk_total_gb DECIMAL(10,2),
    disk_used_gb DECIMAL(10,2),
    recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

Database credentials are loaded from environment variables in `db.py` (never hardcoded in Python or frontend files, with `connect_timeout=5`):

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `DB_PASSWORD` | **Yes** | *(none)* | Password for the PostgreSQL user |
| `DB_HOST` | No | `localhost` | PostgreSQL host |
| `DB_PORT` | No | `5432` | PostgreSQL port |
| `DB_NAME` | No | `linux_monitoring` | Target PostgreSQL database |
| `DB_USER` | No | `monitor_app` | PostgreSQL username |

Set `DB_PASSWORD` in your WSL2 shell before starting FastAPI:

```bash
export DB_PASSWORD="<your-monitor-app-password>"
```

*(Optional: export `DB_HOST`, `DB_PORT`, `DB_NAME`, and `DB_USER` if using non-default values.)*

---

## Running the Application

### 1. Start the FastAPI Backend

In WSL2 Terminal 1 (with `.venv` activated and `DB_PASSWORD` exported):

```bash
cd /mnt/d/google-projects/linux-montoring
source .venv/bin/activate
export DB_PASSWORD="<your-monitor-app-password>"
uvicorn main:app --host 127.0.0.1 --port 8000
```

### 2. Start the Automated Metric Scheduler (Optional, Recommended for History)

In WSL2 Terminal 2 (the scheduler does not need `DB_PASSWORD` because it communicates only via HTTP):

```bash
cd /mnt/d/google-projects/linux-montoring
source .venv/bin/activate
python scheduler.py
```

Press `Ctrl+C` to stop the scheduler gracefully.

### 3. Run Standalone CLI Monitoring (Optional)

```bash
cd /mnt/d/google-projects/linux-montoring
source .venv/bin/activate
python monitor.py
```

---

## API Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/` | Returns API status message (`{"message": "Linux Monitoring API is running", "status": "healthy"}`). |
| `GET` | `/health` | Basic API health check (`{"status": "healthy"}`). |
| `GET` | `/dashboard` | Serves the HTML/CSS/JS monitoring dashboard (`static/index.html`). |
| `GET` | `/metrics` | Collects and returns live CPU, RAM, `/` disk, network counters/speeds, top-10 processes, `hostname`, and UTC `collected_at`. |
| `GET` | `/metrics/history` | Queries `system_metrics` for `range` (`1h`, `6h`, `24h`, `7d`; default `1h`) and `limit` (default `1000`, max `5000`), returning the newest `N` matching records in ascending `recorded_at` order along with `timezone`, `timestamp_provenance_verified`, `timestamp_note`, and `count`. Returns `422` for invalid query parameters, `503` if PostgreSQL connection/authentication fails, and `500` on SQL/configuration errors. |
| `POST` | `/metrics/record` | Collects live metrics, forces `SET TIME ZONE 'UTC'` on the DB session, inserts a row into `system_metrics`, and returns HTTP `201` with `status`, `id`, `hostname`, UTC `recorded_at`, and `metrics` (or `503`/`500` on DB/config errors). |

---

## Accessing the Dashboard

1. Ensure the FastAPI server is running on `127.0.0.1:8000`.
2. Open **`http://127.0.0.1:8000/dashboard`** in your browser.
   *(Do not open `static/index.html` directly via `file://`, as relative `fetch('/metrics')` calls require serving through FastAPI.)*
3. Historical charts populate automatically as `POST /metrics/record` (via `scheduler.py` or manual calls) writes rows to `system_metrics`.

---

## Current Limitations & Future Enhancements

### Current Limitations

- **WSL2 Scope**: Telemetry reflects the WSL2 Ubuntu Linux VM/container rather than the full Windows host hardware and processes.
- **Single-Host Only**: Monitors only the local host running `main.py`; multi-machine monitoring, remote agents, user authentication, and alert notifications are **not** implemented.
- **No Historical Network or Process Storage**: `system_metrics` stores CPU, RAM, and Disk snapshots only. Network counters/speeds and Top 10 processes are displayed live from `GET /metrics`, while the historical network trends chart shows an empty state.
- **Historical Timestamp Limitation**: `system_metrics.recorded_at` is `TIMESTAMP WITHOUT TIME ZONE` without per-row insertion timezone metadata. While `POST /metrics/record` sets `SET TIME ZONE 'UTC'` for new inserts, `GET /metrics/history` queries using PostgreSQL `LOCALTIMESTAMP` without forcing the session timezone to `UTC`, returns historical `recorded_at` values **without** an explicit UTC offset, and sets `timestamp_provenance_verified: false`. In the dashboard, browser JavaScript (`new Date(...)`) parses these naive timestamps in the **browser's local timezone**; therefore, historical timestamps are not guaranteed to be timezone-correct across differing client/server timezones or unverified pre-existing rows.
- **Synchronous Collection & Query Limits**: `GET /metrics` and `POST /metrics/record` take ~3 seconds per request due to three sequential 1-second `psutil` sampling intervals (frontend `/metrics` requests time out after `12s`; `scheduler.py` requests time out after `15s`). In `GET /metrics/history`, `limit` defaults to `1000` (max `5000`), so a `7d` window at 30-second intervals returns only the newest `1000` records rather than the full 7 days.
- **Chart.js CDN Dependency**: Chart rendering requires browser internet access to `cdn.jsdelivr.net`. Without internet access, charts will not render, though overview cards, live tables, and dashboard controls still function as long as local access to the FastAPI backend (`http://127.0.0.1:8000`) remains available.

### Planned Future Enhancements *(Not Yet Implemented)*

- Migrate `system_metrics.recorded_at` to `TIMESTAMPTZ` for unambiguous historical timezone storage.
- Persist historical network throughput and top-process snapshots in PostgreSQL.
- Add configurable alerting (thresholds, webhooks/email notifications).
- Add authentication/authorization for API endpoints and dashboard access.
- Support multi-node monitoring via lightweight remote agents.
