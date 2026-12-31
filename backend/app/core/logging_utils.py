"""Logging utility that automatically scrubs API keys and secrets."""

from __future__ import annotations

import logging
from app.core.security import scrub_secrets


class SecretScrubbingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = scrub_secrets(record.msg)
        if record.args:
            if isinstance(record.args, tuple):
                record.args = tuple(
                    scrub_secrets(str(a)) if isinstance(a, str) else a for a in record.args
                )
            elif isinstance(record.args, dict):
                record.args = {
                    k: scrub_secrets(str(v)) if isinstance(v, str) else v
                    for k, v in record.args.items()
                }
        return True


def configure_logging() -> logging.Logger:
    root = logging.getLogger("kawaiitoon")
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(
            logging.Formatter("%(asctime)s | %(levelname)s | %(name)s | %(message)s")
        )
        handler.addFilter(SecretScrubbingFilter())
        root.addHandler(handler)
        root.setLevel(logging.INFO)
    return root


logger = configure_logging()
