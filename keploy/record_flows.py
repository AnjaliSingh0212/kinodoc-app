"""Deterministic API traffic driver for Keploy record/replay runs."""

from __future__ import annotations

import os
import sys

import httpx

BASE_URL = os.environ.get("KINODOC_BASE_URL", "http://127.0.0.1:8000/api/v1").rstrip("/")


def main() -> int:
    os.environ["NO_PROXY"] = "127.0.0.1,localhost"
    with httpx.Client(timeout=30.0) as client:
        assert client.get(f"{BASE_URL}/health").status_code == 200
        assert client.get(f"{BASE_URL}/services").status_code == 200

        cit = client.post(
            f"{BASE_URL}/auth/login",
            json={"email": "asha.demo@demo.kinodoc.in", "password": "DemoCitizen@123"},
        )
        cit.raise_for_status()
        cit_hdr = {"Authorization": f"Bearer {cit.json()['access_token']}"}

        off = client.post(
            f"{BASE_URL}/auth/login",
            json={"email": "officer.demo@demo.kinodoc.in", "password": "DemoOfficer@123"},
        )
        off.raise_for_status()
        off_hdr = {"Authorization": f"Bearer {off.json()['access_token']}"}

        assert client.get(f"{BASE_URL}/profile", headers=cit_hdr).status_code == 200
        assert client.get(f"{BASE_URL}/services/readiness", headers=cit_hdr).status_code == 200
        assert client.get(f"{BASE_URL}/documents", headers=cit_hdr).status_code == 200
        assert client.get(f"{BASE_URL}/applications", headers=cit_hdr).status_code == 200
        assert client.get(f"{BASE_URL}/officer/dashboard", headers=off_hdr).status_code == 200
        assert client.get(f"{BASE_URL}/officer/applications", headers=off_hdr).status_code == 200
    print("KEPLOY_GOLDEN_FLOW_OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
