"""UsageAnalyticsService: honest, transparent usage metrics distinguishing official vs observed vs unknown quotas."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List

from sqlalchemy.orm import Session

from app.db.models import TranslationCache, TranslationUsage, UserAIProvider, UserAPIKey
from app.providers.registry import list_registered_providers


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class UsageAnalyticsService:
    def record_usage(
        self,
        db: Session,
        user_id: str,
        provider: str,
        model: str | None,
        key_id: str | None,
        status: str,
        input_tokens: int = 0,
        output_tokens: int = 0,
        translated_pages: int = 0,
        cache_hit: bool = False,
        is_local: bool = False,
        latency_ms: int = 0,
        error_code: str | None = None,
    ) -> None:
        db.add(
            TranslationUsage(
                user_id=user_id,
                provider=provider,
                model=model,
                key_id=key_id,
                request_count=1,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                translated_pages=translated_pages,
                cache_hit=cache_hit,
                is_local=is_local,
                latency_ms=latency_ms,
                status=status,
                error_code=error_code,
            )
        )
        db.commit()

    def build_dashboard(self, db: Session, user_id: str) -> Dict[str, Any]:
        rows = (
            db.query(TranslationUsage)
            .filter(TranslationUsage.user_id == user_id)
            .order_by(TranslationUsage.created_at.desc())
            .all()
        )
        keys = (
            db.query(UserAPIKey)
            .join(UserAIProvider, UserAPIKey.provider_id == UserAIProvider.id)
            .filter(UserAPIKey.user_id == user_id)
            .order_by(UserAIProvider.priority.asc(), UserAPIKey.priority.asc())
            .all()
        )

        total_requests = len(rows)
        successful = sum(1 for r in rows if r.status == "success")
        failed = sum(1 for r in rows if r.status == "failed")
        cache_hits = sum(1 for r in rows if r.cache_hit or r.status == "cache_hit")
        cache_misses = max(0, total_requests - cache_hits)
        translated_pages = sum(r.translated_pages for r in rows)
        input_tokens = sum(r.input_tokens for r in rows)
        output_tokens = sum(r.output_tokens for r in rows)
        local_completed = sum(1 for r in rows if r.is_local and r.status == "success")

        provider_stats: Dict[str, Dict[str, Any]] = {}
        for p in list_registered_providers():
            provider_stats[p.provider_id] = {
                "provider": p.provider_id,
                "display_name": p.display_name,
                "requests": 0,
                "successful": 0,
                "failed": 0,
                "input_tokens": 0,
                "output_tokens": 0,
                "translated_pages": 0,
                "quota_source": "unknown",
                "quota_note": "Quota information unavailable.",
            }
        provider_stats["local"] = {
            "provider": "local",
            "display_name": "Local Offline Engine",
            "requests": 0,
            "successful": 0,
            "failed": 0,
            "input_tokens": 0,
            "output_tokens": 0,
            "translated_pages": 0,
            "quota_source": "local_observed",
            "quota_note": "Runs locally on your server; no cloud API quota used.",
        }

        for r in rows:
            pid = "local" if r.is_local else r.provider
            if pid not in provider_stats:
                provider_stats[pid] = {
                    "provider": pid,
                    "display_name": pid.title(),
                    "requests": 0,
                    "successful": 0,
                    "failed": 0,
                    "input_tokens": 0,
                    "output_tokens": 0,
                    "translated_pages": 0,
                    "quota_source": "local_observed",
                    "quota_note": "Locally observed usage.",
                }
            ps = provider_stats[pid]
            ps["requests"] += r.request_count
            if r.status == "success":
                ps["successful"] += 1
            elif r.status == "failed":
                ps["failed"] += 1
            ps["input_tokens"] += r.input_tokens
            ps["output_tokens"] += r.output_tokens
            ps["translated_pages"] += r.translated_pages

        now = _utcnow()
        key_stats: List[Dict[str, Any]] = []
        last_err_by_prov: Dict[str, str] = {}
        for k in keys:
            cd = _as_utc(k.cooldown_until)
            in_cooldown = bool(cd and now < cd)
            prov_id = k.provider_config.provider
            if k.last_error and prov_id not in last_err_by_prov:
                last_err_by_prov[prov_id] = k.last_error
            if not k.is_enabled:
                health_status = "disabled"
            elif k.status in ("invalid", "forbidden", "rate_limited"):
                health_status = k.status
            elif k.requests_count > 0 and k.success_count == 0 and k.failure_count > 0:
                health_status = "error"
            elif k.failure_count > 0 and k.last_error:
                health_status = "degraded"
            else:
                health_status = "active"
            key_stats.append(
                {
                    "id": k.id,
                    "provider": prov_id,
                    "key_name": k.key_name,
                    "masked_key": k.masked_key,
                    "status": health_status,
                    "priority": k.priority,
                    "requests_made": k.requests_count,
                    "successful_requests": k.success_count,
                    "failed_requests": k.failure_count,
                    "last_used_at": k.last_used_at.isoformat() if k.last_used_at else None,
                    "last_error": k.last_error,
                    "cooldown_active": in_cooldown,
                    "cooldown_until": cd.isoformat() if in_cooldown and cd else None,
                    "quota_group_label": k.quota_group.display_label if k.quota_group else None,
                    "quota_group_status": k.quota_group.quota_status if k.quota_group else "unknown",
                    "quota_source": "local_observed",
                    "quota_note": "Cooling down" if in_cooldown else "Observed locally",
                }
            )
        for pid, ps in provider_stats.items():
            if pid in last_err_by_prov:
                ps["last_error"] = last_err_by_prov[pid]

        # Build rolling 7-day trend for dashboard charts
        from datetime import timedelta
        daily_buckets: Dict[str, Dict[str, int]] = {}
        for r in rows[:250]:
            if not r.created_at:
                continue
            day = r.created_at.strftime("%m/%d")
            bucket = daily_buckets.setdefault(day, {"pages": 0, "cache_hits": 0, "failed": 0, "tokens": 0})
            bucket["pages"] += r.translated_pages
            bucket["cache_hits"] += 1 if r.cache_hit else 0
            bucket["failed"] += 1 if r.status == "failed" else 0
            bucket["tokens"] += r.input_tokens + r.output_tokens

        trend = []
        for offset in range(6, -1, -1):
            day = (now - timedelta(days=offset)).strftime("%m/%d")
            vals = daily_buckets.get(day, {"pages": 0, "cache_hits": 0, "failed": 0, "tokens": 0})
            trend.append({"day": day, **vals})
        total_cached_entries = db.query(TranslationCache).count()

        return {
            "summary": {
                "total_translated_pages": translated_pages,
                "total_requests": total_requests,
                "successful_requests": successful,
                "failed_requests": failed,
                "cache_hits": cache_hits,
                "cache_misses": cache_misses,
                "cache_hit_rate": round((cache_hits / total_requests) * 100, 1) if total_requests else 0.0,
                "estimated_input_tokens": input_tokens,
                "estimated_output_tokens": output_tokens,
                "estimated_total_tokens": input_tokens + output_tokens,
                "local_translations_completed": local_completed,
                "shared_cache_entries": total_cached_entries,
            },
            "quota_transparency": {
                "has_official_quota": False,
                "label": "Locally observed usage",
                "message": "Quota information unavailable for providers that do not expose remaining limits programmatically. OpenRouter balances can be checked per key on demand.",
            },
            "providers": list(provider_stats.values()),
            "keys": key_stats,
            "daily_trend": trend,
        }


usage_analytics_service = UsageAnalyticsService()
