import os
import psycopg


def get_db_connection():
    db_password = os.getenv("DB_PASSWORD")
    if not db_password:
        raise RuntimeError("DB_PASSWORD environment variable is not set")

    return psycopg.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "5432")),
        dbname=os.getenv("DB_NAME", "linux_monitoring"),
        user=os.getenv("DB_USER", "monitor_app"),
        password=db_password,
        connect_timeout=5,
    )
