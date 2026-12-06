from __future__ import annotations

import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from functools import lru_cache
from typing import TypeVar

from app.core.config import get_settings
from app.core.state_machine import KEY_SLOT_SM

logger = logging.getLogger(__name__)

T = TypeVar("T")

WORKLOAD_PRIMARY_INDEX: dict[str, int] = {
    "extraction": 0,  # GEMINI_KEY_1 (Account 1) -> gemini-3.1-flash-lite
    "assistant": 1,  # GEMINI_KEY_2 (Account 2) -> gemini-3.5-flash-lite
    "copilot": 2,  # GEMINI_KEY_3 (Account 3) -> gemini-3.5-flash-lite
}


class NoGeminiKeysConfiguredError(RuntimeError):
    """Raised when no GEMINI_KEY_* credentials are available."""


@dataclass
class AccountKeySlot:
    label: str
    api_key: str
    cooldown_until: float = 0.0
    failures: int = 0

    def is_available(self, now: float | None = None) -> bool:
        t = time.monotonic() if now is None else now
        return t >= self.cooldown_until

    @property
    def state(self) -> str:
        return "HEALTHY" if self.is_available() else "COOLING_DOWN"


class GeminiKeyPool:
    """Multi-account Gemini API key router with quota/rate-limit failover."""

    def __init__(self, keys: list[str]) -> None:
        self._slots = [
            AccountKeySlot(label=f"account_{idx + 1}", api_key=key)
            for idx, key in enumerate(keys)
            if key and key.strip()
        ]

    @property
    def size(self) -> int:
        return len(self._slots)

    def ordered_slots(self, workload: str = "extraction") -> list[AccountKeySlot]:
        if not self._slots:
            raise NoGeminiKeysConfiguredError("No Gemini API keys configured (GEMINI_KEY_1..3).")
        start = WORKLOAD_PRIMARY_INDEX.get(workload, 0) % len(self._slots)
        rotated = self._slots[start:] + self._slots[:start]
        now = time.monotonic()
        available = [s for s in rotated if s.is_available(now)]
        cooling = sorted(
            [s for s in rotated if not s.is_available(now)],
            key=lambda s: s.cooldown_until,
        )
        return available + cooling

    def mark_cooldown(self, slot: AccountKeySlot, seconds: float = 60.0) -> None:
        prev = slot.state
        KEY_SLOT_SM.transition(
            entity_id=slot.label,
            current=prev,
            target="COOLING_DOWN",
            note=f"cooldown={seconds}s",
        )
        slot.failures += 1
        slot.cooldown_until = time.monotonic() + seconds

    def mark_success(self, slot: AccountKeySlot) -> None:
        prev = slot.state
        if prev != "HEALTHY" or slot.failures > 0:
            KEY_SLOT_SM.transition(entity_id=slot.label, current=prev, target="HEALTHY")
        slot.failures = 0
        slot.cooldown_until = 0.0

    def snapshot(self) -> list[dict[str, object]]:
        return [{"label": s.label, "state": s.state, "failures": s.failures} for s in self._slots]

    async def execute_with_failover(
        self,
        workload: str,
        fn: Callable[[str, str], Awaitable[T]],
    ) -> T:
        """Execute an async agent operation across separate-account keys on quota/API errors."""
        slots = self.ordered_slots(workload)
        last_exc: Exception | None = None
        for slot in slots:
            try:
                result = await fn(slot.api_key, slot.label)
                self.mark_success(slot)
                return result
            except Exception as exc:
                last_exc = exc
                msg = str(exc).lower()
                # Model-wide 503 outages fail across all keys; break early to allow model fallback.
                if any(
                    tok in msg for tok in ("503", "unavailable", "high demand", "model unreachable")
                ):
                    logger.warning(
                        "Model unavailable on %s for workload=%s (%s); skipping remaining keys.",
                        slot.label,
                        workload,
                        type(exc).__name__,
                    )
                    break
                is_quota_or_auth = any(
                    tok in msg
                    for tok in ("429", "quota", "rate", "resource_exhausted", "401", "403", "key")
                )
                cooldown = 120.0 if is_quota_or_auth else 20.0
                self.mark_cooldown(slot, seconds=cooldown)
                logger.warning(
                    "Gemini call failed on %s for workload=%s (%s); failing over if keys remain.",
                    slot.label,
                    workload,
                    type(exc).__name__,
                )
        assert last_exc is not None
        raise last_exc


@lru_cache(maxsize=1)
def get_gemini_key_pool() -> GeminiKeyPool:
    settings = get_settings()
    return GeminiKeyPool(settings.gemini_account_keys)
