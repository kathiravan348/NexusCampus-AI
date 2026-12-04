"""`uv run --project backend nexus-compose-up`: starts the dev services, waits for health checks,
and ensures the private object bucket exists. Stop with `docker compose -f backend/compose.yaml down`.
"""

import subprocess
import sys
import time

from nexus.core.errors import ApiError
from nexus.core.storage import S3Store
from nexus.core.timing import timing_line, utf8_console
from nexus.devtools.dev import BACKEND_ROOT
from nexus.settings import get_settings


def main() -> None:
    utf8_console()
    start = time.perf_counter()
    result = subprocess.run(
        ["docker", "compose", "-f", str(BACKEND_ROOT / "compose.yaml"), "up", "-d", "--wait"],
        cwd=BACKEND_ROOT,
        check=False,
    )
    status = result.returncode
    if status == 0:
        try:
            S3Store(get_settings()).ensure_bucket()
        except ApiError:
            print("Could not initialize the private object storage bucket.", file=sys.stderr)
            status = 1
    print(timing_line("compose:up", "compose:up", (time.perf_counter() - start) * 1000), flush=True)
    sys.exit(status)


if __name__ == "__main__":
    main()
