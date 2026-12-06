from __future__ import annotations

import logging
from typing import Any

from google.antigravity.hooks import hooks

logger = logging.getLogger(__name__)


class KinodocToolErrorHook(hooks.OnToolErrorHook):
    """Intercepts custom tool errors and guides the agent cleanly without leaking internals."""

    async def run(self, context: hooks.HookContext, data: Any) -> str | None:
        logger.warning("Agent tool execution raised %s", type(data).__name__)
        if isinstance(data, ValueError):
            return (
                "[Tool input validation failed. Check parameters and retry or explain limitation.]"
            )
        return "[Tool is temporarily unavailable. Explain clearly what could not be verified.]"
