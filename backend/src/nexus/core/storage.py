"""Private S3 storage (D126). Callers authorize the tenant and the item's visibility before using the store."""

import hashlib
import logging
import re
import unicodedata
from collections.abc import Iterator
from contextlib import closing, contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from io import BytesIO
from typing import BinaryIO, Protocol, TypedDict, cast, overload
from urllib.parse import urlencode

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from nexus.core.errors import ApiError
from nexus.core.ids import new_id
from nexus.settings import Settings, get_settings

_TENANT = re.compile(r"[A-Za-z0-9_-]{1,128}")
_MODULE = re.compile(r"m[0-9]{2}")
_OBJECT_ID = re.compile(r"obj_[0-9A-HJKMNP-TV-Z]{26}")
_MISSING_OBJECT = {"404", "NoSuchKey", "NotFound"}
_CHUNK_SIZE = 64 * 1024


@dataclass(frozen=True)
class UploadLink:
    url: str = field(repr=False)
    fields: dict[str, str] = field(repr=False)
    expires_at: datetime


@dataclass(frozen=True)
class FetchLink:
    url: str = field(repr=False)
    expires_at: datetime


@dataclass(frozen=True)
class ObjectStat:
    size_bytes: int
    content_type: str


class ObjectStore(Protocol):
    def new_key(self, tenant_id: str, module: str) -> str: ...
    def presign_upload(self, tenant_id: str, key: str, content_type: str, size_bytes: int) -> UploadLink: ...
    def presign_fetch(self, tenant_id: str, key: str, content_type: str, download_name: str) -> FetchLink: ...
    def promote(self, tenant_id: str, src_key: str) -> str: ...
    def stat(self, tenant_id: str, key: str) -> ObjectStat | None: ...
    def open_read(self, tenant_id: str, key: str) -> BinaryIO: ...
    def put(self, tenant_id: str, key: str, fileobj: BinaryIO, content_type: str) -> None: ...
    def sha256(self, tenant_id: str, key: str) -> str: ...
    def delete(self, tenant_id: str, key: str) -> None: ...
    def ensure_bucket(self) -> None: ...


def _check_key(tenant_id: str, key: str) -> None:
    parts = key.split("/")
    if (
        not _TENANT.fullmatch(tenant_id)
        or len(parts) != 4
        or parts[:2] != ["t", tenant_id]
        or not _MODULE.fullmatch(parts[2])
        or not _OBJECT_ID.fullmatch(parts[3])
    ):
        raise ApiError(403, "forbidden", "Object access is forbidden.")


def _check_content_type(content_type: str) -> None:
    if not content_type or content_type != content_type.strip() or not re.fullmatch(r"[ -~]+", content_type):
        raise ApiError(400, "invalid_request", "Invalid object content type.")


def _attachment(download_name: str) -> str:
    ascii_name = unicodedata.normalize("NFKD", download_name).encode("ascii", "ignore").decode("ascii")
    safe_name = re.sub(r"[^A-Za-z0-9 ._-]", "_", ascii_name)[:200].strip(" .")
    return f'attachment; filename="{safe_name or "download"}"'


def _unavailable() -> ApiError:
    return ApiError(503, "internal", "The object store could not complete the request.")


def _not_found() -> ApiError:
    return ApiError(404, "not_found", "The object was not found.")


@contextmanager
def _storage_errors() -> Iterator[None]:
    try:
        yield
    except (BotoCoreError, ClientError):
        raise _unavailable() from None


class _Store:
    def __init__(self, settings: Settings) -> None:
        self._upload_ttl = settings.s3_upload_ttl_seconds
        self._fetch_ttl = settings.s3_fetch_ttl_seconds

    def new_key(self, tenant_id: str, module: str) -> str:
        if not _TENANT.fullmatch(tenant_id) or not _MODULE.fullmatch(module):
            raise ApiError(400, "invalid_request", "Invalid object scope.")
        return f"t/{tenant_id}/{module}/{new_id('obj')}"

    def _upload_expiry(self, tenant_id: str, key: str, content_type: str, size_bytes: int) -> datetime:
        _check_key(tenant_id, key)
        _check_content_type(content_type)
        if size_bytes < 0:
            raise ApiError(400, "invalid_request", "Invalid object size.")
        return datetime.now(UTC).replace(microsecond=0) + timedelta(seconds=self._upload_ttl)

    def _fetch_expiry(self, tenant_id: str, key: str, content_type: str) -> datetime:
        _check_key(tenant_id, key)
        _check_content_type(content_type)
        return datetime.now(UTC).replace(microsecond=0) + timedelta(seconds=self._fetch_ttl)


class _PresignedPost(TypedDict):
    url: str
    fields: dict[str, str]


class S3Store(_Store):
    """Synchronous SDK adapter. Run network operations in a worker thread from async callers."""

    def __init__(self, settings: Settings) -> None:
        super().__init__(settings)
        self._bucket = settings.s3_bucket
        self._region = settings.s3_region
        access_key = settings.s3_access_key.get_secret_value()
        secret_key = settings.s3_secret_key.get_secret_value()
        if not access_key or not secret_key:
            raise _unavailable()
        # SDK diagnostics can include request paths, signing material and response bodies.
        for name in ("boto3", "botocore", "s3transfer", "urllib3.connectionpool"):
            logging.getLogger(name).setLevel(logging.CRITICAL + 1)
        try:
            session = boto3.session.Session(
                region_name=self._region,
                aws_access_key_id=access_key,
                aws_secret_access_key=secret_key,
            )
            config = Config(signature_version="s3v4", s3={"addressing_style": "path"})
            self._client = session.client("s3", endpoint_url=settings.s3_endpoint_url, config=config)
            self._signer = (
                session.client("s3", endpoint_url=settings.s3_public_url, config=config)
                if settings.s3_public_url
                else self._client
            )
        except (BotoCoreError, ClientError, ValueError):
            raise _unavailable() from None

    def presign_upload(self, tenant_id: str, key: str, content_type: str, size_bytes: int) -> UploadLink:
        expires_at = self._upload_expiry(tenant_id, key, content_type, size_bytes)
        with _storage_errors():
            post = cast(
                _PresignedPost,
                self._signer.generate_presigned_post(
                    Bucket=self._bucket,
                    Key=key,  # The SDK adds the exact key and bucket conditions to the policy.
                    Fields={"Content-Type": content_type},
                    Conditions=[{"Content-Type": content_type}, ["content-length-range", size_bytes, size_bytes]],
                    ExpiresIn=self._upload_ttl,
                ),
            )
        url = post["url"]
        if self._signer is not self._client:
            # The POST policy signs the bucket and form fields, so use the public proxy's bucket path.
            url = f"{url.rstrip('/')}/"
        return UploadLink(url, post["fields"], expires_at)

    def presign_fetch(self, tenant_id: str, key: str, content_type: str, download_name: str) -> FetchLink:
        expires_at = self._fetch_expiry(tenant_id, key, content_type)
        with _storage_errors():
            url = cast(
                str,
                self._signer.generate_presigned_url(
                    "get_object",
                    Params={
                        "Bucket": self._bucket,
                        "Key": key,
                        "ResponseContentType": content_type,
                        "ResponseContentDisposition": _attachment(download_name),
                    },
                    ExpiresIn=self._fetch_ttl,
                ),
            )
        return FetchLink(url, expires_at)

    def stat(self, tenant_id: str, key: str) -> ObjectStat | None:
        _check_key(tenant_id, key)
        with _storage_errors():
            try:
                response = self._client.head_object(Bucket=self._bucket, Key=key)
            except ClientError as exc:
                if exc.response["Error"]["Code"] in _MISSING_OBJECT:
                    return None
                raise
        return ObjectStat(response["ContentLength"], response.get("ContentType", "application/octet-stream"))

    def open_read(self, tenant_id: str, key: str) -> BinaryIO:
        _check_key(tenant_id, key)
        with _storage_errors():
            try:
                response = self._client.get_object(Bucket=self._bucket, Key=key)
            except ClientError as exc:
                if exc.response["Error"]["Code"] in _MISSING_OBJECT:
                    raise _not_found() from None
                raise
        return cast(BinaryIO, response["Body"])

    def put(self, tenant_id: str, key: str, fileobj: BinaryIO, content_type: str) -> None:
        _check_key(tenant_id, key)
        _check_content_type(content_type)
        with _storage_errors():
            self._client.upload_fileobj(fileobj, self._bucket, key, ExtraArgs={"ContentType": content_type})

    def promote(self, tenant_id: str, src_key: str) -> str:
        _check_key(tenant_id, src_key)
        key = self.new_key(tenant_id, src_key.split("/")[2])
        with _storage_errors():
            try:
                self._client.copy_object(
                    Bucket=self._bucket, Key=key, CopySource={"Bucket": self._bucket, "Key": src_key}
                )
            except ClientError as exc:
                if exc.response["Error"]["Code"] in _MISSING_OBJECT:
                    raise _not_found() from None
                raise
        return key

    def sha256(self, tenant_id: str, key: str) -> str:
        _check_key(tenant_id, key)
        digest = hashlib.sha256()
        with _storage_errors():
            try:
                response = self._client.get_object(Bucket=self._bucket, Key=key)
            except ClientError as exc:
                if exc.response["Error"]["Code"] in _MISSING_OBJECT:
                    raise _not_found() from None
                raise
            with closing(response["Body"]) as body:
                for chunk in body.iter_chunks(chunk_size=_CHUNK_SIZE):
                    digest.update(chunk)
        return digest.hexdigest()

    def delete(self, tenant_id: str, key: str) -> None:
        _check_key(tenant_id, key)
        with _storage_errors():
            self._client.delete_object(Bucket=self._bucket, Key=key)

    def ensure_bucket(self) -> None:
        with _storage_errors():
            try:
                self._client.head_bucket(Bucket=self._bucket)
            except ClientError as exc:
                if exc.response["Error"]["Code"] not in {"404", "NoSuchBucket", "NotFound"}:
                    raise
            else:
                return

            options = {}
            if self._region != "us-east-1":
                options["CreateBucketConfiguration"] = {"LocationConstraint": self._region}
            try:
                # A newly created bucket is private by default.
                self._client.create_bucket(Bucket=self._bucket, **options)
            except ClientError as exc:
                if exc.response["Error"]["Code"] != "BucketAlreadyOwnedByYou":
                    raise


def init_main() -> None:
    try:
        S3Store(get_settings()).ensure_bucket()
    except ApiError as exc:
        raise SystemExit(exc.message) from None
    print("bucket ready")


class FakeStore(_Store):
    """In-memory objects and inert links for tests. Use put() to simulate a completed client upload."""

    def __init__(self, settings: Settings) -> None:
        super().__init__(settings)
        self._objects: dict[str, tuple[bytes, str]] = {}

    def presign_upload(self, tenant_id: str, key: str, content_type: str, size_bytes: int) -> UploadLink:
        expires_at = self._upload_expiry(tenant_id, key, content_type, size_bytes)
        return UploadLink("https://storage.invalid", {"key": key, "Content-Type": content_type}, expires_at)

    def presign_fetch(self, tenant_id: str, key: str, content_type: str, download_name: str) -> FetchLink:
        expires_at = self._fetch_expiry(tenant_id, key, content_type)
        query = urlencode(
            {"response-content-type": content_type, "response-content-disposition": _attachment(download_name)}
        )
        return FetchLink(f"https://storage.invalid/{key}?{query}", expires_at)

    def open_read(self, tenant_id: str, key: str) -> BinaryIO:
        _check_key(tenant_id, key)
        if (obj := self._objects.get(key)) is None:
            raise _not_found()
        return BytesIO(obj[0])

    @overload
    def put(self, tenant_id: str, key: str, fileobj: BinaryIO, content_type: str) -> None: ...
    @overload
    def put(self, tenant_id: str, key: str, content_type: str, data: bytes) -> None: ...

    def put(
        self,
        tenant_id: str,
        key: str,
        *args: BinaryIO | str | bytes,
        fileobj: BinaryIO | None = None,
        content_type: str | None = None,
        data: bytes | None = None,
    ) -> None:
        # Keep the test helper's bytes form for callers simulating a client upload.
        _check_key(tenant_id, key)
        source = args[0] if args else fileobj
        value = args[1] if len(args) > 1 else content_type
        if isinstance(source, str):
            data = value if isinstance(value, bytes) else data
            value = source
        assert isinstance(value, str)
        _check_content_type(value)
        if data is None:
            assert source is not None and not isinstance(source, (str, bytes))
            data = source.read()
        self._objects[key] = (data, value)

    def promote(self, tenant_id: str, src_key: str) -> str:
        _check_key(tenant_id, src_key)
        if (obj := self._objects.get(src_key)) is None:
            raise _not_found()
        key = self.new_key(tenant_id, src_key.split("/")[2])
        self._objects[key] = obj
        return key

    def stat(self, tenant_id: str, key: str) -> ObjectStat | None:
        _check_key(tenant_id, key)
        if (obj := self._objects.get(key)) is None:
            return None
        return ObjectStat(len(obj[0]), obj[1])

    def sha256(self, tenant_id: str, key: str) -> str:
        _check_key(tenant_id, key)
        if (obj := self._objects.get(key)) is None:
            raise _not_found()
        return hashlib.sha256(obj[0]).hexdigest()

    def delete(self, tenant_id: str, key: str) -> None:
        _check_key(tenant_id, key)
        self._objects.pop(key, None)

    def ensure_bucket(self) -> None:
        pass
