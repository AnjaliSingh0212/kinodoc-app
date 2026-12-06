from __future__ import annotations

import json
import logging
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from google.antigravity import Agent
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.config import build_hardened_agent_config
from app.agents.key_pool import get_gemini_key_pool
from app.core.config import get_settings
from app.integrations.olostep import get_cached_or_fetch, search_public_guidance
from app.models.governance import AssistantSession
from app.schemas.assistant import (
    AssistantActionChip,
    AssistantChatResponse,
    AssistantCitation,
    AssistantSessionSummary,
    AssistantStructuredOutput,
    AssistantTurnRecord,
)

logger = logging.getLogger(__name__)

LANGUAGE_LABELS = {
    "en": "English",
    "hi": "Hindi (Devanagari script)",
    "mr": "Marathi (Devanagari script)",
}

ASSISTANT_SYSTEM_INSTRUCTIONS = """
You are Kinodoc Assistant, a helpful citizen guide for government services and applications.
Rules:
1. Ground every answer in the configured services catalog, the authenticated citizen's own
   context, or official sources returned by `search_official_guidance`.
2. NEVER invent eligibility thresholds, URLs, or legal rules. If a question cannot be verified
   from tools, clearly state so in `cannot_verify_notice` and `answer`.
3. NEVER present preliminary eligibility or AI guidance as an official government approval or
   decision (FR-051). Always include `preliminary_disclaimer`.
4. Respond in the citizen's requested language (English, Hindi, or Marathi).
5. Include concrete citations in `citations` whenever you reference a service or external source.
6. Whenever the citizen can act now, include 1-3 `suggested_actions` with exact in-app
   `/citizen/...` routes from `check_scheme_readiness` or `diagnose_application_blockers`
   (never external URLs).
7. Speak strictly in plain, friendly everyday language for citizens: NEVER print internal slugs,
   snake_case field names, uppercase codes, or version strings (say "EWS Eligibility Certificate",
   "Income Proof", and "issue date" — never "ews-eligibility-certificate", "INCOME_PROOF", or "issue_date").
""".strip()


async def load_citizen_sessions(
    db: AsyncSession, citizen_id: UUID
) -> list[AssistantSessionSummary]:
    rows = (
        await db.scalars(
            select(AssistantSession)
            .where(AssistantSession.citizen_id == citizen_id)
            .order_by(desc(AssistantSession.updated_at))
            .limit(20)
        )
    ).all()
    summaries: list[AssistantSessionSummary] = []
    for row in rows:
        turns = [AssistantTurnRecord.model_validate(t) for t in (row.turns_json or [])]
        summaries.append(
            AssistantSessionSummary(
                conversation_id=row.conversation_id,
                title=row.title,
                language=row.language,
                updated_at=row.updated_at,
                turns=turns,
            )
        )
    return summaries


async def _save_turn_to_session(
    db: AsyncSession | None,
    citizen_id: UUID,
    *,
    conversation_id: str,
    language: str,
    user_message: str,
    assistant_reply: AssistantChatResponse,
) -> None:
    if db is None:
        return
    now = datetime.now(UTC)
    row = await db.scalar(
        select(AssistantSession).where(
            AssistantSession.citizen_id == citizen_id,
            AssistantSession.conversation_id == conversation_id,
        )
    )
    user_turn = AssistantTurnRecord(
        role="user",
        content=user_message,
        language=language,
        created_at=now,
    ).model_dump(mode="json")
    assistant_turn = AssistantTurnRecord(
        role="assistant",
        content=assistant_reply.answer,
        language=language,
        citations=assistant_reply.citations,
        suggested_actions=assistant_reply.suggested_actions,
        created_at=now,
    ).model_dump(mode="json")

    if row is None:
        title = user_message.strip()[:60] or "Kinodoc Guidance"
        row = AssistantSession(
            citizen_id=citizen_id,
            conversation_id=conversation_id,
            title=title,
            language=language,
            turns_json=[user_turn, assistant_turn],
            updated_at=now,
        )
        db.add(row)
    else:
        existing_turns = list(row.turns_json or [])
        row.turns_json = [*existing_turns[-38:], user_turn, assistant_turn]
        row.language = language
        row.updated_at = now
    await db.flush()


def _match_readiness_entry(
    citizen_context_snapshot: dict[str, Any],
    *,
    service_slug: str = "",
    message: str = "",
) -> dict[str, Any] | None:
    readiness = list(citizen_context_snapshot.get("readiness_summary") or [])
    if not readiness:
        return None
    screen = citizen_context_snapshot.get("screen_context") or {}
    slug_query = (service_slug or "").strip().lower()
    if slug_query:
        for item in readiness:
            if (
                slug_query == str(item.get("slug", "")).lower()
                or slug_query in str(item.get("name", "")).lower()
                or slug_query in str(item.get("slug", "")).lower()
            ):
                return item
    msg_tokens = [tok for tok in message.lower().split() if len(tok) > 3]
    for item in readiness:
        name_l = str(item.get("name", "")).lower()
        slug_l = str(item.get("slug", "")).lower()
        if any(tok in name_l or tok in slug_l for tok in msg_tokens):
            return item
    active_slug = str(screen.get("active_service_slug") or "").lower()
    if active_slug:
        for item in readiness:
            if str(item.get("slug", "")).lower() == active_slug:
                return item
    return None


def _match_application_entry(
    citizen_context_snapshot: dict[str, Any],
    *,
    reference_or_id: str = "",
) -> dict[str, Any] | None:
    apps = list(citizen_context_snapshot.get("applications") or [])
    if not apps:
        return None
    screen = citizen_context_snapshot.get("screen_context") or {}
    needle = (reference_or_id or str(screen.get("active_application_id") or "")).strip().lower()
    if needle:
        for app_item in apps:
            if needle in (
                str(app_item.get("id", "")).lower(),
                str(app_item.get("reference_number", "")).lower(),
                str(app_item.get("service_slug", "")).lower(),
            ):
                return app_item
    for app_item in apps:
        if app_item.get("status") == "Action Required":
            return app_item
    return apps[0]


def _derive_action_chips(
    services_snapshot: list[dict[str, Any]],
    citizen_context_snapshot: dict[str, Any],
    *,
    message: str = "",
    limit: int = 3,
) -> list[AssistantActionChip]:
    q = message.lower()
    screen = citizen_context_snapshot.get("screen_context") or {}
    chips: list[AssistantActionChip] = []
    seen_routes: set[str] = set()

    def _add(label: str, route: str, kind: str) -> None:
        if route in seen_routes or len(chips) >= limit:
            return
        seen_routes.add(route)
        chips.append(AssistantActionChip(label=label, route=route, kind=kind))

    blocker_app = _match_application_entry(citizen_context_snapshot)
    asks_application = any(
        kw in q
        for kw in ("action required", "correction", "remark", "status", "blocker", "fix", "reject")
    ) or bool(screen.get("active_application_id"))
    if blocker_app and (asks_application or blocker_app.get("status") == "Action Required"):
        app_id = blocker_app.get("id")
        ref = blocker_app.get("reference_number") or "Application"
        if app_id:
            kind = (
                "fix_correction"
                if blocker_app.get("status") == "Action Required"
                else "explore"
            )
            label = f"Fix {ref}" if kind == "fix_correction" else f"View {ref}"
            _add(label, f"/citizen/applications/{app_id}", kind)

    matched_readiness = _match_readiness_entry(citizen_context_snapshot, message=message)
    if matched_readiness is None and any(
        kw in q for kw in ("ready", "eligible", "apply", "scheme", "document", "upload", "locker")
    ):
        readiness_all = list(citizen_context_snapshot.get("readiness_summary") or [])
        matched_readiness = next(
            (r for r in readiness_all if r.get("ready_to_apply")),
            readiness_all[0] if readiness_all else None,
        )

    if matched_readiness:
        slug = matched_readiness["slug"]
        name = matched_readiness["name"]
        for req_key in [
            *(matched_readiness.get("missing_documents") or []),
            *(matched_readiness.get("expired_documents") or []),
        ][:2]:
            pretty = str(req_key).replace("_", " ").title()
            _add(f"Upload {pretty}", f"/citizen/vault?preset={req_key}", "upload")
        apply_label = (
            f"1-Tap Apply: {name}"
            if matched_readiness.get("ready_to_apply")
            else f"Open {name} Apply"
        )
        _add(apply_label, f"/citizen/apply?service={slug}", "apply")
    elif not chips and services_snapshot:
        svc = services_snapshot[0]
        _add(f"Open {svc['name']} Apply", f"/citizen/apply?service={svc['slug']}", "apply")
        _add("Browse Schemes", "/citizen/services", "explore")

    return chips[:limit]


def _sanitize_action_chips(
    raw_chips: list[AssistantActionChip],
    fallback_chips: list[AssistantActionChip],
    *,
    limit: int = 3,
) -> list[AssistantActionChip]:
    valid: list[AssistantActionChip] = []
    seen: set[str] = set()
    for chip in [*raw_chips, *fallback_chips]:
        route = (chip.route or "").strip()
        label = (chip.label or "").strip()
        if not label or not route.startswith("/citizen/") or route in seen:
            continue
        seen.add(route)
        allowed_kinds = ("apply", "upload", "fix_correction", "explore")
        valid.append(
            AssistantActionChip(
                label=label[:60],
                route=route,
                kind=chip.kind if chip.kind in allowed_kinds else "explore",
            )
        )
        if len(valid) >= limit:
            break
    return valid


def build_citizen_assistant_tools(
    *,
    services_snapshot: list[dict[str, Any]],
    citizen_context_snapshot: dict[str, Any],
) -> list:
    """Create strictly tenant-scoped domain tools for the Citizen Guide Assistant."""

    def get_configured_services(query: str = "") -> str:
        """Returns configured Kinodoc government services, rules, required docs, and source URLs.

        Args:
            query: Optional keyword to filter services by name, category, or description.
        """
        q = query.strip().lower()
        matches = [
            svc
            for svc in services_snapshot
            if not q
            or q in svc.get("name", "").lower()
            or q in svc.get("description", "").lower()
            or q in svc.get("slug", "").lower()
        ]
        return json.dumps(matches or services_snapshot, default=str)

    def get_citizen_application_context() -> str:
        """Returns the authenticated citizen's own profile summary, documents, and applications."""
        return json.dumps(citizen_context_snapshot, default=str)

    async def search_official_guidance(query: str) -> str:
        """Searches official public government guidance via Olostep without sending citizen PII.

        Args:
            query: Public government service question (must not contain personal data).
        """
        res = await get_cached_or_fetch(
            None,
            kind="answer",
            target=query,
            fetcher=search_public_guidance,
        )
        return json.dumps(
            {
                "ok": res.ok,
                "content": res.content,
                "sources": res.sources,
                "retrieved_at": res.retrieved_at.isoformat(),
                "error": res.error,
            }
        )

    def check_scheme_readiness(service_slug: str = "") -> str:
        """Checks which schemes the citizen matches right now and which vault docs are missing.

        Args:
            service_slug: Optional scheme slug or name keyword; empty returns top scheme matches.
        """
        readiness = list(citizen_context_snapshot.get("readiness_summary") or [])
        if service_slug.strip():
            matched = _match_readiness_entry(
                citizen_context_snapshot, service_slug=service_slug
            )
            items = [matched] if matched else readiness[:3]
        else:
            items = readiness[:5]
        enriched = [
            {
                **item,
                "apply_route": f"/citizen/apply?service={item['slug']}",
                "upload_routes": {
                    req: f"/citizen/vault?preset={req}"
                    for req in [
                        *(item.get("missing_documents") or []),
                        *(item.get("expired_documents") or []),
                    ]
                },
            }
            for item in items
        ]
        return json.dumps(enriched, default=str)

    def diagnose_application_blockers(reference_or_id: str = "") -> str:
        """Explains why an application is pending correction or what officer remarks requested.

        Args:
            reference_or_id: Optional application UUID, reference number, or service slug.
        """
        app_item = _match_application_entry(
            citizen_context_snapshot, reference_or_id=reference_or_id
        )
        if not app_item:
            return json.dumps({"found": False, "message": "No submitted applications found."})
        linked_readiness = _match_readiness_entry(
            citizen_context_snapshot,
            service_slug=str(app_item.get("service_slug") or ""),
        )
        return json.dumps(
            {
                "found": True,
                "application": app_item,
                "fix_route": f"/citizen/applications/{app_item['id']}",
                "scheme_readiness": linked_readiness,
            },
            default=str,
        )

    return [
        get_configured_services,
        get_citizen_application_context,
        search_official_guidance,
        check_scheme_readiness,
        diagnose_application_blockers,
    ]


def _deterministic_fallback_answer(
    *,
    message: str,
    language: str,
    conversation_id: str,
    services_snapshot: list[dict[str, Any]],
    citizen_context_snapshot: dict[str, Any] | None = None,
) -> AssistantChatResponse:
    ctx = citizen_context_snapshot or {}
    q = message.lower()
    suggested_actions = _derive_action_chips(services_snapshot, ctx, message=message)

    app_blocker = _match_application_entry(ctx)
    asks_application = any(
        kw in q
        for kw in ("action required", "correction", "remark", "status", "blocker", "fix", "why")
    )
    if app_blocker and asks_application and (
        app_blocker.get("decision_remarks") or app_blocker.get("status") == "Action Required"
    ):
        remark = app_blocker.get("decision_remarks") or "Officer review note attached."
        answer = (
            f"Application {app_blocker['reference_number']} is currently "
            f"{app_blocker['status']}. Officer note: {remark}. "
            "Open the application thread below to respond and resubmit."
        )
        citations = [
            AssistantCitation(
                title=f"Application {app_blocker['reference_number']}",
                url=None,
                source_type="citizen_context",
            )
        ]
        cannot_verify = None
    else:
        matched = [
            s
            for s in services_snapshot
            if any(
                tok in s.get("name", "").lower() or tok in s.get("slug", "").lower()
                for tok in q.split()
                if len(tok) > 3
            )
        ] or services_snapshot[:1]
        readiness_item = _match_readiness_entry(
            ctx,
            service_slug=matched[0]["slug"] if matched else "",
            message=message,
        )

        if matched:
            svc = matched[0]
            reqs = ", ".join(svc.get("required_documents", []))
            if readiness_item is not None:
                missing_docs = readiness_item.get("missing_documents") or []
                expired_docs = readiness_item.get("expired_documents") or []
                if readiness_item.get("ready_to_apply"):
                    readiness_note = "Your Digital Locker matches all required documents."
                else:
                    gaps = [*missing_docs, *[f"{d} (expired)" for d in expired_docs]]
                    readiness_note = (
                        f"Readiness check: {readiness_item.get('outcome')}. "
                        f"Missing or expired documents: {', '.join(gaps) or 'none'}."
                    )
                answer = (
                    f"For {svc['name']}, "
                    f"required documents are: {reqs or 'see service catalog'}. {readiness_note}"
                )
            else:
                answer = (
                    f"For {svc['name']}, "
                    f"required documents are: {reqs or 'see service catalog'}. "
                    "Use the Eligibility Checker in Kinodoc to review each requirement."
                )
            citations = [
                AssistantCitation(
                    title=svc["name"],
                    url=svc.get("source_url"),
                    source_type="configured_catalog",
                )
            ]
            cannot_verify = None
        else:
            answer = (
                "I could not verify that question against configured Kinodoc services right now."
            )
            citations = []
            cannot_verify = "No matching configured service or live retrieval source available."

    return AssistantChatResponse(
        conversation_id=conversation_id,
        language=language,
        answer=answer,
        citations=citations,
        cannot_verify_notice=cannot_verify,
        preliminary_disclaimer=(
            "This guidance is informational only and does not constitute an official "
            "government eligibility verdict or approval."
        ),
        suggested_followups=[
            "What documents are required for Income Certificate?",
            "Check my profile completeness",
        ],
        suggested_actions=suggested_actions,
        model="catalog-fallback",
        account_slot=None,
        fallback_used=True,
        created_at=datetime.now(UTC),
    )


async def run_citizen_assistant_chat(
    *,
    citizen_id: UUID,
    message: str,
    language: str,
    conversation_id: str | None,
    services_snapshot: list[dict[str, Any]],
    citizen_context_snapshot: dict[str, Any],
    db: AsyncSession | None = None,
) -> AssistantChatResponse:
    """Run persistent multilingual Citizen Guide Assistant via gemini-3.5-flash-lite."""
    settings = get_settings()
    pool = get_gemini_key_pool()
    save_dir = Path(settings.agy_state_dir).resolve() / "agy_conversations" / str(citizen_id)
    save_dir.mkdir(parents=True, exist_ok=True)
    fallback_chips = _derive_action_chips(
        services_snapshot, citizen_context_snapshot, message=message
    )

    if not pool.size:
        cid = conversation_id or f"local-{uuid4().hex[:12]}"
        reply = _deterministic_fallback_answer(
            message=message,
            language=language,
            conversation_id=cid,
            services_snapshot=services_snapshot,
            citizen_context_snapshot=citizen_context_snapshot,
        )
        await _save_turn_to_session(
            db,
            citizen_id,
            conversation_id=cid,
            language=language,
            user_message=message,
            assistant_reply=reply,
        )
        return reply

    tools = build_citizen_assistant_tools(
        services_snapshot=services_snapshot,
        citizen_context_snapshot=citizen_context_snapshot,
    )
    screen = citizen_context_snapshot.get("screen_context") or {}
    screen_note = (
        f"Active screen context: route={screen.get('current_route') or 'unknown'}, "
        f"service={screen.get('active_service_slug') or 'none'}, "
        f"application={screen.get('active_application_id') or 'none'}."
    )
    lang_label = LANGUAGE_LABELS.get(language, "English")
    prompt = (
        f"Preferred response language: {lang_label} ({language}).\n"
        f"{screen_note}\n"
        f"Citizen message: {message}\n\n"
        "Use your tools (`check_scheme_readiness`, `diagnose_application_blockers`, "
        "`get_configured_services`, `get_citizen_application_context`, or "
        "`search_official_guidance`) before answering. Return AssistantStructuredOutput JSON."
    )

    async def _invoke(api_key: str, account_slot: str) -> AssistantChatResponse:
        config = build_hardened_agent_config(
            model=settings.assistant_model,
            api_key=api_key,
            system_instructions=ASSISTANT_SYSTEM_INSTRUCTIONS,
            tools=tools,
            response_schema=AssistantStructuredOutput,
            save_dir=save_dir,
            conversation_id=conversation_id,
        )
        async with Agent(config) as agent:
            resp = await agent.chat(prompt)
            data = await resp.structured_output()
            if not isinstance(data, dict):
                raise ValueError("Assistant returned non-dict structured output.")
            structured = AssistantStructuredOutput.model_validate(data)
            resolved_cid = agent.conversation_id or conversation_id or f"agy-{uuid4().hex[:12]}"
            chips = _sanitize_action_chips(structured.suggested_actions, fallback_chips)
            return AssistantChatResponse(
                conversation_id=resolved_cid,
                language=language,
                answer=structured.answer,
                citations=structured.citations,
                cannot_verify_notice=structured.cannot_verify_notice,
                preliminary_disclaimer=structured.preliminary_disclaimer,
                suggested_followups=structured.suggested_followups,
                suggested_actions=chips,
                model=settings.assistant_model,
                account_slot=account_slot,
                fallback_used=False,
                created_at=datetime.now(UTC),
            )

    try:
        reply = await pool.execute_with_failover("assistant", _invoke)
    except Exception as exc:
        logger.warning("Citizen Assistant falling back to catalog: %s", type(exc).__name__)
        cid = conversation_id or f"local-{uuid4().hex[:12]}"
        reply = _deterministic_fallback_answer(
            message=message,
            language=language,
            conversation_id=cid,
            services_snapshot=services_snapshot,
            citizen_context_snapshot=citizen_context_snapshot,
        )

    await _save_turn_to_session(
        db,
        citizen_id,
        conversation_id=reply.conversation_id,
        language=language,
        user_message=message,
        assistant_reply=reply,
    )
    return reply
