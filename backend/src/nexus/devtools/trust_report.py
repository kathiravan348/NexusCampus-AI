"""`uv run --project backend nexus-control-trust-report <certificate id> <file.pdf> --access public|nda` (D269).

Puts the auditor's report on a certificate of the public trust centre. Runs with the owner connection, because
`control_app` may read and remove report files but not add them. A `public` report can then be downloaded by anyone
while the certificate is valid; an `nda` report is never handed out by any route.
"""

import argparse
import sys
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import create_engine, delete, insert, select, update

from nexus.control.public_trust_tables import certificates, report_files
from nexus.control.settings import get_control_settings
from nexus.core.ids import new_id
from nexus.core.public_trust import MAX_REPORT_BYTES
from nexus.core.timing import utf8_console


def add_report(owner_url: str, certificate_id: str, content: bytes, access: str) -> str:
    """Stores the report and returns its file id; an earlier report of the certificate is replaced."""
    if access not in ("public", "nda"):
        raise ValueError("access is public or nda")
    if not content.startswith(b"%PDF-") or len(content) > MAX_REPORT_BYTES:
        raise ValueError("the report must be a PDF of at most 10 MB")
    file_id = new_id("fil")
    engine = create_engine(owner_url)
    try:
        with engine.begin() as conn:
            state = conn.scalar(select(certificates.c.status).where(certificates.c.id == certificate_id))
            if state is None:
                raise ValueError("no certificate with this id")
            if state != "certified":
                raise ValueError("only a certified record can have a report")
            conn.execute(delete(report_files).where(report_files.c.certificate_id == certificate_id))
            conn.execute(
                update(certificates)
                .where(certificates.c.id == certificate_id)
                .values(report_file_id=file_id, report_access=access)
            )
            row = {"id": file_id, "certificate_id": certificate_id, "content": content, "added_at": datetime.now(UTC)}
            conn.execute(insert(report_files).values(row))
    finally:
        engine.dispose()
    return file_id


def main() -> None:
    utf8_console()
    parser = argparse.ArgumentParser(description="Add an auditor's report to a public certificate.")
    parser.add_argument("certificate_id")
    parser.add_argument("file", type=Path)
    parser.add_argument("--access", choices=("public", "nda"), required=True)
    args = parser.parse_args()
    try:
        url = get_control_settings().owner_url()
        file_id = add_report(url, args.certificate_id, args.file.read_bytes(), args.access)
    except (OSError, ValueError) as exc:
        sys.exit(f"Not added: {exc}")
    print(f"Added {file_id} ({args.access}).")


if __name__ == "__main__":
    main()
