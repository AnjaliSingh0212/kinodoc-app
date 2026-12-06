from __future__ import annotations

import asyncio
from functools import lru_cache
from pathlib import Path
from typing import Protocol

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import get_settings


class StorageError(RuntimeError):
    """Raised when private document storage fails."""


class StorageBackend(Protocol):
    async def save_bytes(self, storage_key: str, data: bytes, content_type: str) -> None: ...

    async def read_bytes(self, storage_key: str) -> bytes: ...

    async def delete_bytes(self, storage_key: str) -> None: ...

    def resolve_local_path(self, storage_key: str) -> Path | None: ...


class LocalPrivateStorage:
    """Stores uploaded documents in a server-private local directory outside web roots."""

    def __init__(self, base_dir: str | Path) -> None:
        self.base_dir = Path(base_dir).resolve()
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def _safe_path(self, storage_key: str) -> Path:
        clean_key = storage_key.lstrip("/\\")
        target = (self.base_dir / clean_key).resolve()
        if not target.is_relative_to(self.base_dir):
            raise StorageError("Invalid storage key path traversal attempt.")
        return target

    async def save_bytes(self, storage_key: str, data: bytes, content_type: str) -> None:
        target = self._safe_path(storage_key)

        def _write() -> None:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)

        await asyncio.to_thread(_write)

    async def read_bytes(self, storage_key: str) -> bytes:
        target = self._safe_path(storage_key)
        if not target.exists():
            raise StorageError("Stored document file could not be found.")
        return await asyncio.to_thread(target.read_bytes)

    async def delete_bytes(self, storage_key: str) -> None:
        target = self._safe_path(storage_key)
        await asyncio.to_thread(lambda: target.unlink(missing_ok=True))

    def resolve_local_path(self, storage_key: str) -> Path | None:
        return self._safe_path(storage_key)


class S3PrivateStorage:
    """Stores uploaded documents in a private Amazon S3 bucket (AWS Free Tier)."""

    def __init__(self, bucket: str, region: str) -> None:
        self.bucket = bucket
        self.client = boto3.client("s3", region_name=region)

    async def save_bytes(self, storage_key: str, data: bytes, content_type: str) -> None:
        def _put() -> None:
            self.client.put_object(
                Bucket=self.bucket,
                Key=storage_key,
                Body=data,
                ContentType=content_type,
                ServerSideEncryption="AES256",
            )

        try:
            await asyncio.to_thread(_put)
        except (BotoCoreError, ClientError) as exc:
            raise StorageError(f"S3 upload failed: {exc}") from exc

    async def read_bytes(self, storage_key: str) -> bytes:
        def _get() -> bytes:
            resp = self.client.get_object(Bucket=self.bucket, Key=storage_key)
            return resp["Body"].read()

        try:
            return await asyncio.to_thread(_get)
        except (BotoCoreError, ClientError) as exc:
            raise StorageError(f"S3 read failed: {exc}") from exc

    async def delete_bytes(self, storage_key: str) -> None:
        def _delete() -> None:
            self.client.delete_object(Bucket=self.bucket, Key=storage_key)

        try:
            await asyncio.to_thread(_delete)
        except (BotoCoreError, ClientError) as exc:
            raise StorageError(f"S3 delete failed: {exc}") from exc

    def resolve_local_path(self, storage_key: str) -> Path | None:
        return None


@lru_cache(maxsize=1)
def get_storage_backend() -> StorageBackend:
    settings = get_settings()
    if settings.storage_backend.lower() == "s3":
        if not settings.aws_s3_bucket:
            raise StorageError("AWS_S3_BUCKET must be configured when STORAGE_BACKEND=s3.")
        return S3PrivateStorage(bucket=settings.aws_s3_bucket, region=settings.aws_region)
    return LocalPrivateStorage(settings.local_storage_dir)
