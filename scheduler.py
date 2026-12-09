import json
import time
import urllib.error
import urllib.request

METRICS_RECORD_URL = "http://127.0.0.1:8000/metrics/record"
INTERVAL_SECONDS = 30
REQUEST_TIMEOUT_SECONDS = 15


def record_once():
    request = urllib.request.Request(
        METRICS_RECORD_URL,
        data=b"",
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
            http_status = response.status
            payload = json.loads(response.read().decode("utf-8"))
            record_id = payload.get("id")
            print(f"HTTP {http_status} | Saved record ID: {record_id}")
    except urllib.error.HTTPError as exc:
        error_body = exc.read().decode("utf-8", errors="replace")
        print(f"API error: HTTP {exc.code} | {error_body}")
    except urllib.error.URLError as exc:
        print(f"Connection error: {exc.reason}")
    except (TimeoutError, OSError, json.JSONDecodeError) as exc:
        print(f"Request failed: {exc}")


def main():
    print(f"Starting scheduler (POST {METRICS_RECORD_URL} every {INTERVAL_SECONDS}s). Press Ctrl+C to stop.")
    try:
        while True:
            cycle_start = time.monotonic()
            record_once()
            elapsed = time.monotonic() - cycle_start
            sleep_time = max(0.0, INTERVAL_SECONDS - elapsed)
            time.sleep(sleep_time)
    except KeyboardInterrupt:
        print("\nScheduler stopped gracefully.")


if __name__ == "__main__":
    main()
