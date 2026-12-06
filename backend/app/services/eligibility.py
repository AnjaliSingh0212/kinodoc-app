from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import Any

from app.models import CitizenProfile, Document, Service, ServiceRule

# Maps a required document category to acceptable uploaded document types.
DOCUMENT_EQUIVALENTS: dict[str, set[str]] = {
    "IDENTITY_PROOF": {"IDENTITY_PROOF"},
    "ADDRESS_PROOF": {"ADDRESS_PROOF", "DOMICILE_CERTIFICATE", "RESIDENCY_PROOF"},
    "INCOME_PROOF": {"INCOME_PROOF", "INCOME_CERTIFICATE", "SALARY_SLIP"},
    "AGE_PROOF": {"AGE_PROOF"},
    "INCOME_CERTIFICATE": {"INCOME_CERTIFICATE", "INCOME_PROOF"},
    "DOMICILE_CERTIFICATE": {"DOMICILE_CERTIFICATE"},
}


@dataclass(slots=True)
class RuleCheckItem:
    id: str
    label: str
    status: str  # PASS | FAIL | MISSING
    actual_summary: str | None = None
    detail: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "label": self.label,
            "status": self.status,
            "actual_summary": self.actual_summary,
            "detail": self.detail,
        }


@dataclass(slots=True)
class MissingItem:
    kind: str  # profile_field | document
    key: str
    reason: str

    def to_dict(self) -> dict[str, str]:
        return {"kind": self.kind, "key": self.key, "reason": self.reason}


@dataclass(slots=True)
class EligibilityEvaluation:
    outcome: str  # Eligible | Not Eligible | Undetermined
    rule_version: str
    source_url: str | None
    rule_breakdown: list[dict[str, Any]] = field(default_factory=list)
    missing_items: list[dict[str, str]] = field(default_factory=list)
    summary: str = ""


def _compute_age(dob: date, ref_today: date) -> int:
    had_birthday = (ref_today.month, ref_today.day) >= (dob.month, dob.day)
    return ref_today.year - dob.year - (0 if had_birthday else 1)


def _coerce_date(val: Any) -> date | None:
    if isinstance(val, date):
        return val
    if isinstance(val, str) and val.strip():
        try:
            return date.fromisoformat(val.strip()[:10])
        except ValueError:
            return None
    return None


def _coerce_float(val: Any) -> float | None:
    if val is None or val == "":
        return None
    if isinstance(val, (int, float, Decimal)):
        return float(val)
    try:
        return float(str(val).strip())
    except ValueError:
        return None


def _eval_lte(actual: Any, target: Any, _today: date) -> tuple[str, str]:
    num = _coerce_float(actual)
    limit = _coerce_float(target)
    if num is None or limit is None:
        return "MISSING", "Numeric value is missing."
    ok = num <= limit
    return ("PASS" if ok else "FAIL"), f"Value {num:g} vs maximum {limit:g}"


def _eval_gte(actual: Any, target: Any, _today: date) -> tuple[str, str]:
    num = _coerce_float(actual)
    minimum = _coerce_float(target)
    if num is None or minimum is None:
        return "MISSING", "Numeric value is missing."
    ok = num >= minimum
    return ("PASS" if ok else "FAIL"), f"Value {num:g} vs minimum {minimum:g}"


def _eval_eq(actual: Any, target: Any, _today: date) -> tuple[str, str]:
    if actual is None or str(actual).strip() == "":
        return "MISSING", "Value is missing."
    ok = str(actual).strip().lower() == str(target).strip().lower()
    return ("PASS" if ok else "FAIL"), f"Value '{actual}' vs expected '{target}'"


def _eval_in(actual: Any, target: Any, _today: date) -> tuple[str, str]:
    if actual is None or str(actual).strip() == "":
        return "MISSING", "Value is missing."
    allowed = {str(x).strip().lower() for x in (target or [])}
    ok = str(actual).strip().lower() in allowed
    return ("PASS" if ok else "FAIL"), f"Value '{actual}' vs allowed {sorted(allowed)}"


def _eval_age_gte(actual: Any, target: Any, today: date) -> tuple[str, str]:
    dob = _coerce_date(actual)
    min_age = int(target)
    if dob is None:
        return "MISSING", "Date of birth is missing."
    age = _compute_age(dob, today)
    ok = age >= min_age
    return ("PASS" if ok else "FAIL"), f"Computed age {age} vs minimum {min_age}"


def _eval_age_lte(actual: Any, target: Any, today: date) -> tuple[str, str]:
    dob = _coerce_date(actual)
    max_age = int(target)
    if dob is None:
        return "MISSING", "Date of birth is missing."
    age = _compute_age(dob, today)
    ok = age <= max_age
    return ("PASS" if ok else "FAIL"), f"Computed age {age} vs maximum {max_age}"


def _eval_issued_within_days(actual: Any, target: Any, today: date) -> tuple[str, str]:
    issued = _coerce_date(actual)
    max_days = int(target)
    if issued is None:
        return "MISSING", "Document issue date is missing."
    age_days = (today - issued).days
    ok = 0 <= age_days <= max_days
    return ("PASS" if ok else "FAIL"), f"Issued {age_days} day(s) ago vs max {max_days} days"


def _eval_not_expired(actual: Any, _target: Any, today: date) -> tuple[str, str]:
    exp = _coerce_date(actual)
    if exp is None:
        return "PASS", "No expiry date printed; treated as active."
    ok = exp >= today
    return ("PASS" if ok else "FAIL"), f"Expiry {exp.isoformat()} vs today {today.isoformat()}"


OPERATOR_TABLE: dict[str, Callable[[Any, Any, date], tuple[str, str]]] = {
    "lte": _eval_lte,
    "gte": _eval_gte,
    "eq": _eval_eq,
    "in": _eval_in,
    "age_gte": _eval_age_gte,
    "age_lte": _eval_age_lte,
    "issued_within_days": _eval_issued_within_days,
    "not_expired": _eval_not_expired,
}


def match_best_vault_documents(
    required_docs: list[str],
    documents: list[Document],
    ref_today: date | None = None,
) -> dict[str, Document | None]:
    """Select the highest-trust non-expired vault document for each scheme requirement."""
    today_date = ref_today or date.today()
    matched: dict[str, Document | None] = {}
    for req_key in required_docs:
        accepted_types = DOCUMENT_EQUIVALENTS.get(req_key, {req_key})
        candidates = [
            d
            for d in documents
            if d.document_type in accepted_types and not _document_is_expired(d, today_date)
        ]
        if not candidates:
            matched[req_key] = None
            continue
        candidates.sort(
            key=lambda d: (
                d.verified_by_application_id is not None,
                d.extraction is not None
                and d.extraction.review_status in ("CONFIRMED", "CORRECTED"),
                d.processing_status == "COMPLETED",
                d.created_at.timestamp() if d.created_at else 0.0,
            ),
            reverse=True,
        )
        matched[req_key] = candidates[0]
    return matched


def _collect_profile_dict(
    profile: CitizenProfile | None, overrides: dict[str, Any] | None
) -> dict[str, Any]:
    data: dict[str, Any] = {}
    if profile is not None:
        data = {
            "full_name": profile.full_name,
            "date_of_birth": profile.date_of_birth,
            "gender": profile.gender,
            "annual_income_inr": (
                float(profile.annual_income_inr) if profile.annual_income_inr is not None else None
            ),
            "state": profile.state,
            "district": profile.district,
            "address_line": profile.address_line,
            "pincode": profile.pincode,
            "residency_years": profile.residency_years,
            **(profile.extra_attributes_json or {}),
        }
    if overrides:
        for k, v in overrides.items():
            if v is not None and v != "":
                data[k] = v
    return data


def detect_document_value_conflicts(
    values: dict[str, Any],
    documents: list[Document],
    ref_today: date | None = None,
) -> dict[str, dict[str, Any]]:
    """Detect conflicts between declared/profile values and extracted vault documents."""
    conflicts: dict[str, dict[str, Any]] = {}
    today_date = ref_today or date.today()
    best_by_req = match_best_vault_documents(
        ["IDENTITY_PROOF", "ADDRESS_PROOF", "INCOME_PROOF", "AGE_PROOF"],
        documents,
        ref_today=today_date,
    )
    candidates = [d for d in best_by_req.values() if d is not None and d.extraction is not None]
    if not candidates:
        candidates = [d for d in documents if d.extraction is not None]

    for doc in candidates:
        assert doc.extraction is not None
        norm = doc.extraction.normalized_data_json or {}
        fname = doc.original_filename

        prof_income = values.get("annual_income_inr")
        doc_income = norm.get("annual_income_inr")
        if (
            "annual_income_inr" not in conflicts
            and prof_income is not None
            and doc_income is not None
        ):
            try:
                if abs(float(prof_income) - float(doc_income)) > 1.0:
                    conflicts["annual_income_inr"] = {
                        "profile_value": prof_income,
                        "document_value": doc_income,
                        "document_name": fname,
                    }
            except (TypeError, ValueError):
                pass

        prof_dob = _coerce_date(values.get("date_of_birth"))
        doc_dob = _coerce_date(norm.get("date_of_birth"))
        if "date_of_birth" not in conflicts and prof_dob is not None and doc_dob is not None:
            if prof_dob != doc_dob:
                conflicts["date_of_birth"] = {
                    "profile_value": prof_dob.isoformat(),
                    "document_value": doc_dob.isoformat(),
                    "document_name": fname,
                }

        prof_res = values.get("residency_years")
        doc_res = norm.get("residency_years")
        if "residency_years" not in conflicts and prof_res is not None and doc_res is not None:
            try:
                if int(prof_res) != int(doc_res):
                    conflicts["residency_years"] = {
                        "profile_value": int(prof_res),
                        "document_value": int(doc_res),
                        "document_name": fname,
                    }
            except (TypeError, ValueError):
                pass

    return conflicts


def _document_is_expired(doc: Document, ref_today: date) -> bool:
    if doc.extraction is None:
        return False
    norm = doc.extraction.normalized_data_json or {}
    exp = _coerce_date(norm.get("expiry_date"))
    return exp is not None and exp < ref_today


def evaluate_eligibility(
    *,
    service: Service,
    rule: ServiceRule,
    profile: CitizenProfile | None,
    documents: list[Document],
    overrides: dict[str, Any] | None = None,
    today: date | None = None,
) -> EligibilityEvaluation:
    """Deterministically evaluate citizen eligibility against a versioned ServiceRule."""
    ref_today = today or date.today()
    values = _collect_profile_dict(profile, overrides)

    breakdown: list[RuleCheckItem] = []
    missing: list[MissingItem] = []

    # 1. Check required profile fields
    for field_key in rule.required_profile_fields_json or []:
        val = values.get(field_key)
        if val is None or str(val).strip() == "":
            missing.append(
                MissingItem(
                    kind="profile_field",
                    key=field_key,
                    reason=f"Required profile field '{field_key}' is missing.",
                )
            )

    # 2. Evaluate deterministic predicates (+ cross-check declared values vs vault docs)
    predicates = (rule.rules_definition_json or {}).get("predicates", [])
    doc_conflicts = detect_document_value_conflicts(values, documents, ref_today=ref_today)
    has_failure = False
    has_missing = len(missing) > 0

    for pred in predicates:
        op_name = str(pred.get("op", ""))
        field_name = str(pred.get("field", ""))
        label = str(pred.get("label", pred.get("id", "Rule")))
        pred_id = str(pred.get("id", field_name))
        target = pred.get("value")

        evaluator = OPERATOR_TABLE.get(op_name)
        if evaluator is None:
            breakdown.append(
                RuleCheckItem(
                    id=pred_id,
                    label=label,
                    status="MISSING",
                    detail=f"Unsupported operator '{op_name}'.",
                )
            )
            has_missing = True
            continue

        doc_req = pred.get("doc_type")
        if doc_req:
            req_str = str(doc_req)
            accepted = DOCUMENT_EQUIVALENTS.get(req_str, {req_str})
            best_doc = match_best_vault_documents(
                [req_str], documents, ref_today=ref_today
            ).get(req_str)
            matching_docs = [
                d
                for d in documents
                if d.document_type in accepted and d.extraction is not None
            ]
            matching_docs.sort(
                key=lambda d: d.created_at.timestamp() if d.created_at else 0.0,
                reverse=True,
            )
            chosen_doc = (
                best_doc
                if best_doc is not None and best_doc.extraction is not None
                else (matching_docs[0] if matching_docs else None)
            )
            actual = (
                (chosen_doc.extraction.normalized_data_json or {}).get(field_name)
                if chosen_doc and chosen_doc.extraction
                else None
            )
        else:
            actual = values.get(field_name)
        status_code, detail = evaluator(actual, target, ref_today)

        # Cross-check conflict: an attached/vault document contradicts declared value & fails rule
        conflict = doc_conflicts.get(field_name) if not doc_req else None
        if conflict is not None:
            doc_status, doc_detail = evaluator(conflict["document_value"], target, ref_today)
            if doc_status == "FAIL":
                status_code = "FAIL"
                detail = (
                    f"Declared {field_name}={conflict['profile_value']} conflicts with "
                    f"{conflict['document_name']} ({conflict['document_value']}): {doc_detail}"
                )
            else:
                detail = (
                    f"{detail} [Note: conflicts with {conflict['document_name']} "
                    f"value {conflict['document_value']}]"
                )
        if status_code == "FAIL":
            has_failure = True
        elif status_code == "MISSING":
            has_missing = True
            if not any(m.kind == "profile_field" and m.key == field_name for m in missing):
                missing.append(
                    MissingItem(
                        kind="profile_field",
                        key=field_name,
                        reason=f"Missing input '{field_name}' required to evaluate '{label}'.",
                    )
                )

        breakdown.append(
            RuleCheckItem(
                id=pred_id,
                label=label,
                status=status_code,
                actual_summary=str(actual) if actual is not None else None,
                detail=detail,
            )
        )

    # 3. Check required document categories
    for req_doc in rule.required_documents_json or []:
        accepted_types = DOCUMENT_EQUIVALENTS.get(req_doc, {req_doc})
        matching = [d for d in documents if d.document_type in accepted_types]
        if not matching:
            has_missing = True
            missing.append(
                MissingItem(
                    kind="document",
                    key=req_doc,
                    reason=f"Required document '{req_doc}' is not present in your vault.",
                )
            )
            breakdown.append(
                RuleCheckItem(
                    id=f"doc_{req_doc.lower()}",
                    label=f"Document required: {req_doc}",
                    status="MISSING",
                    detail="No matching document uploaded in vault.",
                )
            )
            continue

        valid_non_expired = [d for d in matching if not _document_is_expired(d, ref_today)]
        if not valid_non_expired:
            has_missing = True
            missing.append(
                MissingItem(
                    kind="document",
                    key=req_doc,
                    reason=f"Uploaded '{req_doc}' appears expired; upload a current document.",
                )
            )
            breakdown.append(
                RuleCheckItem(
                    id=f"doc_{req_doc.lower()}",
                    label=f"Document required: {req_doc}",
                    status="MISSING",
                    detail="Matching document in vault is expired.",
                )
            )
        else:
            breakdown.append(
                RuleCheckItem(
                    id=f"doc_{req_doc.lower()}",
                    label=f"Document required: {req_doc}",
                    status="PASS",
                    actual_summary=valid_non_expired[0].original_filename,
                    detail="Valid document available in vault.",
                )
            )

    # 4. Final deterministic outcome (BR-005, BR-007)
    if has_failure:
        outcome = "Not Eligible"
        summary = (
            f"Not eligible under {service.name} ({rule.version}) because one or more "
            "configured criteria were not met."
        )
    elif has_missing:
        outcome = "Undetermined"
        summary = (
            f"Eligibility for {service.name} ({rule.version}) is undetermined due to "
            f"{len(missing)} missing profile field(s) or document(s)."
        )
    else:
        outcome = "Eligible"
        summary = (
            f"Preliminary check passed all configured rules for {service.name} ({rule.version}). "
            "Final approval remains with an authorized officer."
        )

    return EligibilityEvaluation(
        outcome=outcome,
        rule_version=rule.version,
        source_url=service.source_url,
        rule_breakdown=[item.to_dict() for item in breakdown],
        missing_items=[item.to_dict() for item in missing],
        summary=summary,
    )
