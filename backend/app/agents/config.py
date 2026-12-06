from __future__ import annotations

import os
from collections.abc import Callable
from pathlib import Path
from typing import Any

from google.antigravity import LocalAgentConfig, types
from google.antigravity.hooks import policy

from app.agents.hooks import KinodocToolErrorHook
from app.core.config import get_settings

ALLOWED_GEMINI_MODELS = frozenset({"gemini-3.1-flash-lite", "gemini-3.5-flash-lite"})

BACKEND_DISABLED_BUILTIN_TOOLS = [
    types.BuiltinTools.LIST_DIR,
    types.BuiltinTools.SEARCH_DIR,
    types.BuiltinTools.FIND_FILE,
    types.BuiltinTools.VIEW_FILE,
    types.BuiltinTools.CREATE_FILE,
    types.BuiltinTools.EDIT_FILE,
    types.BuiltinTools.RUN_COMMAND,
    types.BuiltinTools.ASK_QUESTION,
    types.BuiltinTools.GENERATE_IMAGE,
    types.BuiltinTools.SEARCH_WEB,
    types.BuiltinTools.READ_URL_CONTENT,
    types.BuiltinTools.SCHEDULE,
]


def validate_allowed_model(model_name: str) -> str:
    if model_name not in ALLOWED_GEMINI_MODELS:
        allowed = sorted(ALLOWED_GEMINI_MODELS)
        raise ValueError(f"Model '{model_name}' is not permitted. Allowed models: {allowed}")
    return model_name


def _ensure_loopback_no_proxy() -> None:
    """Ensure localharness WebSocket loopback (127.0.0.1/localhost) bypasses HTTP proxies."""
    existing = os.environ.get("NO_PROXY", "")
    parts = [p.strip() for p in existing.split(",") if p.strip()]
    for host in ("127.0.0.1", "localhost"):
        if host not in parts:
            parts.append(host)
    os.environ["NO_PROXY"] = ",".join(parts)


def build_hardened_agent_config(
    *,
    model: str,
    api_key: str,
    system_instructions: str,
    tools: list[Callable[..., Any]] | None = None,
    response_schema: type | None = None,
    save_dir: str | Path | None = None,
    conversation_id: str | None = None,
    subagents: list[types.SubagentConfig] | None = None,
) -> LocalAgentConfig:
    """Create a sandboxed LocalAgentConfig with strict model & tool-policy controls."""
    _ensure_loopback_no_proxy()
    validated_model = validate_allowed_model(model)
    settings = get_settings()

    app_data_path = Path(settings.agy_state_dir).resolve() / "appdata"
    app_data_path.mkdir(parents=True, exist_ok=True)

    custom_tools = tools or []
    allowed_policies = [policy.allow("finish")] + [policy.allow(fn.__name__) for fn in custom_tools]

    disabled = list(BACKEND_DISABLED_BUILTIN_TOOLS)
    if not subagents:
        disabled.append(types.BuiltinTools.INVOKE_SUBAGENT)
        disabled.append(types.BuiltinTools.RUN_WORKFLOW)

    resolved_save_dir: str | None = None
    if save_dir is not None:
        save_path = Path(save_dir).resolve()
        save_path.mkdir(parents=True, exist_ok=True)
        resolved_save_dir = str(save_path)

    return LocalAgentConfig(
        model=validated_model,
        api_key=api_key,
        system_instructions=system_instructions,
        tools=custom_tools,
        response_schema=response_schema,
        save_dir=resolved_save_dir,
        conversation_id=conversation_id,
        app_data_dir=str(app_data_path),
        subagents=subagents or [],
        hooks=[KinodocToolErrorHook()],
        capabilities=types.CapabilitiesConfig(
            agent_behavior=types.AgentBehavior.AUTONOMOUS,
            disabled_tools=disabled,
            enable_subagents=bool(subagents),
        ),
        policies=[policy.deny_all(), *allowed_policies],
        retry_config=types.RetryConfig(
            api_retry=types.ModelAPIRetryConfig(
                max_retries=1,
                initial_sleep_duration_ms=500,
                exponential_multiplier=2.0,
            ),
            model_output_retry=types.ModelOutputRetryConfig(max_retries=2),
        ),
    )
