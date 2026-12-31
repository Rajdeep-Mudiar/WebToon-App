"""Simple idempotent database schema migrations runner."""

from __future__ import annotations

from sqlalchemy import inspect, text

from app.core.logging_utils import logger
from app.db.database import Base, engine
from app.db import models  # noqa: F401  Ensure models are registered


SCHEMA_VERSION = "2026.12.v1"


def run_migrations() -> None:
    """Create all tables and record migration version cleanly (PostgreSQL & SQLite safe)."""
    Base.metadata.create_all(bind=engine)

    with engine.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE IF NOT EXISTS schema_migrations (
                    version VARCHAR(64) PRIMARY KEY,
                    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
        )
        existing = conn.execute(
            text("SELECT version FROM schema_migrations WHERE version = :v"),
            {"v": SCHEMA_VERSION},
        ).fetchone()
        if not existing:
            conn.execute(
                text("INSERT INTO schema_migrations (version) VALUES (:v)"),
                {"v": SCHEMA_VERSION},
            )
            logger.info("Applied database migration version %s", SCHEMA_VERSION)

        # Forward-safe column checks can go here when evolving schema
        inspector = inspect(conn)
        tables = set(inspector.get_table_names())
        logger.info("Database ready with %d tables", len(tables))
