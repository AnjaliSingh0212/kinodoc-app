from __future__ import annotations

import asyncio
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_password
from app.db.session import AsyncSessionLocal
from app.models import (
    Citizen,
    CitizenProfile,
    ConsentRecord,
    KendraOperator,
    Officer,
    Service,
    ServiceRule,
    User,
)

SYNTHETIC_SERVICES = [
    {
        "slug": "income-certificate",
        "name": "Income Certificate (Synthetic Demo)",
        "department": "Revenue & Citizen Services",
        "category": "Certificates",
        "description": (
            "Fictional demonstration workflow for issuing an annual household income "
            "certificate used to verify financial thresholds for welfare schemes."
        ),
        "source_url": "https://aaplesarkar.mahaonline.gov.in/",
        "rule_version": "v1.0-demo",
        "required_documents": ["IDENTITY_PROOF", "ADDRESS_PROOF", "INCOME_PROOF"],
        "required_profile_fields": [
            "full_name",
            "date_of_birth",
            "annual_income_inr",
            "state",
            "district",
        ],
        "rules_definition": {
            "disclaimer": "Synthetic demonstration rule only — not an official government policy.",
            "predicates": [
                {
                    "id": "income_ceiling",
                    "label": "Annual household income must not exceed INR 8,00,000",
                    "field": "annual_income_inr",
                    "op": "lte",
                    "value": 800000,
                },
                {
                    "id": "age_minimum",
                    "label": "Applicant must be at least 18 years old",
                    "field": "date_of_birth",
                    "op": "age_gte",
                    "value": 18,
                },
            ],
        },
    },
    {
        "slug": "domicile-certificate",
        "name": "Domicile Certificate (Synthetic Demo)",
        "department": "District Administration",
        "category": "Certificates",
        "description": (
            "Fictional demonstration workflow establishing state residency duration for "
            "education and public-service applications."
        ),
        "source_url": "https://aaplesarkar.mahaonline.gov.in/",
        "rule_version": "v1.0-demo",
        "required_documents": ["IDENTITY_PROOF", "ADDRESS_PROOF"],
        "required_profile_fields": [
            "full_name",
            "date_of_birth",
            "state",
            "district",
            "residency_years",
        ],
        "rules_definition": {
            "disclaimer": "Synthetic demonstration rule only — not an official government policy.",
            "predicates": [
                {
                    "id": "residency_duration",
                    "label": "Applicant must have resided in the state for at least 15 years",
                    "field": "residency_years",
                    "op": "gte",
                    "value": 15,
                },
                {
                    "id": "age_minimum",
                    "label": "Applicant must be at least 18 years old",
                    "field": "date_of_birth",
                    "op": "age_gte",
                    "value": 18,
                },
            ],
        },
    },
    {
        "slug": "senior-citizen-card",
        "name": "Senior Citizen Assistance Card (Synthetic Demo)",
        "department": "Social Justice & Welfare",
        "category": "Benefits & Cards",
        "description": (
            "Fictional demonstration benefit card providing priority civic desk services "
            "and concessions for eligible senior citizens."
        ),
        "source_url": "https://services.india.gov.in/",
        "rule_version": "v1.0-demo",
        "required_documents": ["IDENTITY_PROOF", "AGE_PROOF", "INCOME_PROOF"],
        "required_profile_fields": ["full_name", "date_of_birth", "annual_income_inr", "state"],
        "rules_definition": {
            "disclaimer": "Synthetic demonstration rule only — not an official government policy.",
            "predicates": [
                {
                    "id": "senior_age",
                    "label": "Applicant must be 60 years or older",
                    "field": "date_of_birth",
                    "op": "age_gte",
                    "value": 60,
                },
                {
                    "id": "income_ceiling",
                    "label": "Annual household income must not exceed INR 2,50,000",
                    "field": "annual_income_inr",
                    "op": "lte",
                    "value": 250000,
                },
            ],
        },
    },
    {
        "slug": "ews-eligibility-certificate",
        "name": "EWS Eligibility Certificate (Synthetic Demo)",
        "department": "Revenue & Citizen Services",
        "category": "Certificates",
        "description": (
            "Economically Weaker Section certificate verifying annual household income and "
            "freshness of supporting income documentation."
        ),
        "source_url": "https://aaplesarkar.mahaonline.gov.in/",
        "rule_version": "v1.0-demo",
        "required_documents": ["IDENTITY_PROOF", "ADDRESS_PROOF", "INCOME_PROOF"],
        "required_profile_fields": [
            "full_name",
            "date_of_birth",
            "annual_income_inr",
            "state",
            "district",
        ],
        "rules_definition": {
            "disclaimer": "Synthetic demonstration rule only — not an official government policy.",
            "predicates": [
                {
                    "id": "ews_income_ceiling",
                    "label": "Annual family income must not exceed INR 8,00,000",
                    "field": "annual_income_inr",
                    "op": "lte",
                    "value": 800000,
                },
                {
                    "id": "income_doc_freshness",
                    "label": "Supporting income certificate must be issued within 365 days",
                    "field": "issue_date",
                    "doc_type": "INCOME_PROOF",
                    "op": "issued_within_days",
                    "value": 365,
                },
            ],
        },
    },
    {
        "slug": "trade-licence-renewal",
        "name": "Municipal Trade Licence Renewal (Synthetic Demo)",
        "department": "Urban Local Bodies",
        "category": "Licences",
        "description": (
            "Renewal workflow for local retail & civic micro-enterprise permits using verified "
            "identity and premises address proofs."
        ),
        "source_url": "https://services.india.gov.in/",
        "rule_version": "v1.0-demo",
        "required_documents": ["IDENTITY_PROOF", "ADDRESS_PROOF"],
        "required_profile_fields": [
            "full_name",
            "date_of_birth",
            "address_line",
            "state",
            "pincode",
        ],
        "rules_definition": {
            "disclaimer": "Synthetic demonstration rule only — not an official government policy.",
            "predicates": [
                {
                    "id": "applicant_adult",
                    "label": "Proprietor must be at least 18 years old",
                    "field": "date_of_birth",
                    "op": "age_gte",
                    "value": 18,
                },
            ],
        },
    },
    {
        "slug": "residential-building-permit",
        "name": "Residential Building Renovation Permit (Synthetic Demo)",
        "department": "Town Planning & Permits",
        "category": "Permits",
        "description": (
            "Fast-track permit workflow for minor residential structure renovations with reuse "
            "of verified identity and address records."
        ),
        "source_url": "https://services.india.gov.in/",
        "rule_version": "v1.0-demo",
        "required_documents": ["IDENTITY_PROOF", "ADDRESS_PROOF"],
        "required_profile_fields": ["full_name", "address_line", "district", "state", "pincode"],
        "rules_definition": {
            "disclaimer": "Synthetic demonstration rule only — not an official government policy.",
            "predicates": [
                {
                    "id": "owner_adult",
                    "label": "Permit holder must be at least 21 years old",
                    "field": "date_of_birth",
                    "op": "age_gte",
                    "value": 21,
                },
            ],
        },
    },
    {
        "slug": "welfare-pension-assistance",
        "name": "Widow & Destitute Pension Benefit (Synthetic Demo)",
        "department": "Social Justice & Welfare",
        "category": "Benefits & Cards",
        "description": (
            "Monthly social security benefit for low-income citizens residing in the state for "
            "at least 5 years."
        ),
        "source_url": "https://services.india.gov.in/",
        "rule_version": "v1.0-demo",
        "required_documents": ["IDENTITY_PROOF", "INCOME_PROOF", "ADDRESS_PROOF"],
        "required_profile_fields": [
            "full_name",
            "date_of_birth",
            "gender",
            "annual_income_inr",
            "residency_years",
        ],
        "rules_definition": {
            "disclaimer": "Synthetic demonstration rule only — not an official government policy.",
            "predicates": [
                {
                    "id": "income_cap",
                    "label": "Annual income must not exceed INR 1,50,000",
                    "field": "annual_income_inr",
                    "op": "lte",
                    "value": 150000,
                },
                {
                    "id": "residency_five_years",
                    "label": "Minimum 5 years residency required",
                    "field": "residency_years",
                    "op": "gte",
                    "value": 5,
                },
            ],
        },
    },
    {
        "slug": "public-record-age-correction",
        "name": "Public Record DOB & Age Verification Update (Synthetic Demo)",
        "department": "Civil Registration & Records",
        "category": "Public Records",
        "description": (
            "Update or verify date-of-birth records across municipal registries using verified ID "
            "and age proof documents."
        ),
        "source_url": "https://services.india.gov.in/",
        "rule_version": "v1.0-demo",
        "required_documents": ["IDENTITY_PROOF", "AGE_PROOF"],
        "required_profile_fields": ["full_name", "date_of_birth", "state"],
        "rules_definition": {
            "disclaimer": "Synthetic demonstration rule only — not an official government policy.",
            "predicates": [
                {
                    "id": "age_non_negative",
                    "label": "Applicant age must be under 120 years",
                    "field": "date_of_birth",
                    "op": "age_lte",
                    "value": 120,
                },
            ],
        },
    },
]


async def seed_database(db: AsyncSession) -> None:
    """Idempotently seed synthetic demo users, officer, and 3 sample services."""
    now = datetime.now(UTC)

    # 1. Seed Citizens
    demo_citizens = [
        {
            "email": "asha.demo@demo.kinodoc.in",
            "phone": "+919800000001",
            "password": "DemoCitizen@123",
            "profile": {
                "full_name": "Asha Deshmukh",
                "date_of_birth": date(1989, 5, 14),
                "gender": "Female",
                "annual_income_inr": Decimal("240000.00"),
                "state": "Maharashtra",
                "district": "Pune",
                "address_line": "42 Sample Civic Colony, Kothrud, Pune",
                "pincode": "411038",
                "residency_years": 22,
                "preferred_language": "en",
            },
        },
        {
            "email": "rohan.demo@demo.kinodoc.in",
            "phone": "+919800000002",
            "password": "DemoCitizen@123",
            "profile": {
                "full_name": "Rohan Kulkarni",
                "date_of_birth": None,
                "gender": None,
                "annual_income_inr": None,
                "state": None,
                "district": None,
                "address_line": None,
                "pincode": None,
                "residency_years": None,
                "preferred_language": "mr",
            },
        },
    ]

    for entry in demo_citizens:
        existing_user = await db.scalar(
            select(User).where(or_(User.email == entry["email"], User.phone == entry["phone"]))
        )
        if existing_user is not None:
            existing_user.email = entry["email"]
        else:
            user = User(
                email=entry["email"],
                phone=entry["phone"],
                password_hash=hash_password(entry["password"]),
                role="citizen",
                is_active=True,
            )
            db.add(user)
            await db.flush()

            citizen = Citizen(user_id=user.id)
            db.add(citizen)
            await db.flush()

            db.add(CitizenProfile(citizen_id=citizen.id, **entry["profile"]))
            db.add(
                ConsentRecord(
                    citizen_id=citizen.id,
                    scope="account_terms",
                    consent_text="Seeded synthetic demonstration citizen consent.",
                    channel="seed",
                )
            )

    # 2. Seed Officer
    officer_email = "officer.demo@demo.kinodoc.in"
    existing_officer = await db.scalar(
        select(User).where(or_(User.email == officer_email, User.phone == "+919800000099"))
    )
    if existing_officer is not None:
        existing_officer.email = officer_email
    else:
        off_user = User(
            email=officer_email,
            phone="+919800000099",
            password_hash=hash_password("DemoOfficer@123"),
            role="officer",
            is_active=True,
        )
        db.add(off_user)
        await db.flush()

        db.add(
            Officer(
                user_id=off_user.id,
                full_name="Meera Joshi",
                department="Revenue & Citizen Services",
                badge_code="KND-OFF-001",
                permissions_json={
                    "can_review": True,
                    "can_request_correction": True,
                    "can_decide": True,
                    "departments": ["*"],
                },
            )
        )

    # 2b. Seed CSC / Maha e-Seva Kendra Operator
    kendra_email = "kendra.demo@demo.kinodoc.in"
    existing_kendra = await db.scalar(
        select(User).where(or_(User.email == kendra_email, User.phone == "+919800000088"))
    )
    if existing_kendra is not None:
        existing_kendra.email = kendra_email
    else:
        kendra_user = User(
            email=kendra_email,
            phone="+919800000088",
            password_hash=hash_password("DemoKendra@123"),
            role="operator",
            is_active=True,
        )
        db.add(kendra_user)
        await db.flush()
        db.add(
            KendraOperator(
                user_id=kendra_user.id,
                full_name="Suresh Patil (VLE)",
                centre_name="Kothrud Maha e-Seva Kendra",
                csc_code="MH-PUN-CSC-042",
                district="Pune",
                state="Maharashtra",
                is_active=True,
            )
        )

    # 3. Seed Synthetic Services & Versioned Rules
    for svc_data in SYNTHETIC_SERVICES:
        svc = await db.scalar(select(Service).where(Service.slug == svc_data["slug"]))
        if svc is None:
            svc = Service(
                slug=svc_data["slug"],
                name=svc_data["name"],
                department=svc_data["department"],
                category=svc_data["category"],
                description=svc_data["description"],
                source_url=svc_data["source_url"],
                source_verified_at=now,
                is_synthetic_demo=True,
                is_active=True,
            )
            db.add(svc)
            await db.flush()

        existing_rule = await db.scalar(
            select(ServiceRule).where(
                ServiceRule.service_id == svc.id,
                ServiceRule.version == svc_data["rule_version"],
            )
        )
        if existing_rule is None:
            db.add(
                ServiceRule(
                    service_id=svc.id,
                    version=svc_data["rule_version"],
                    effective_from=date(2026, 1, 1),
                    required_documents_json=svc_data["required_documents"],
                    required_profile_fields_json=svc_data["required_profile_fields"],
                    rules_definition_json=svc_data["rules_definition"],
                    is_active=True,
                )
            )

    await db.commit()


async def main() -> None:
    async with AsyncSessionLocal() as session:
        await seed_database(session)
    print("Seed completed successfully.")


if __name__ == "__main__":
    asyncio.run(main())
