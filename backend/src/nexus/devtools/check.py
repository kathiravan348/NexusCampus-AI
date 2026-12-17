"""`uv run --project backend backend-check`: format, lint, strict types and tests, each timed, then the total
(`[timing] backend:check …`, AGENTS §8a). Runs every step; exits non-zero if any step failed.

Tests run on several pytest-xdist workers (D194, NEX-538), each with its own throwaway test database (the
session-scoped `test_db` fixture). `NEXUS_TEST_WORKERS` sets the count; `0` runs serially. Plain `pytest` stays serial.
"""

import os
import subprocess
import sys
import time

from nexus.core.timing import format_duration, timing_line, utf8_console
from nexus.devtools.dev import BACKEND_ROOT


def test_workers(env: dict[str, str] | None = None, cpus: int | None = None) -> int:
    """Worker count: `NEXUS_TEST_WORKERS`, else half the CPUs, at most 8 and at least 1."""
    raw = (os.environ if env is None else env).get("NEXUS_TEST_WORKERS", "").strip()
    if raw:
        return max(0, int(raw))
    return max(1, min(8, ((os.cpu_count() if cpus is None else cpus) or 2) // 2))


def pytest_command(workers: int) -> list[str]:
    command = [sys.executable, "-m", "pytest"]
    return command if workers == 0 else [*command, "-n", str(workers), "--dist", "loadfile"]


STEPS: list[tuple[str, list[str]]] = [
    ("format", [sys.executable, "-m", "ruff", "format", "--check", "."]),
    ("lint", [sys.executable, "-m", "ruff", "check", "."]),
    ("typecheck", [sys.executable, "-m", "mypy"]),
    ("test", pytest_command(test_workers())),
]


def main() -> None:
    utf8_console()
    total_start = time.perf_counter()
    rows: list[tuple[str, float, int]] = []
    for name, command in STEPS:
        print(f"\n$ backend-check {name}: {' '.join(command[2:])}", flush=True)
        start = time.perf_counter()
        code = subprocess.run(command, cwd=BACKEND_ROOT, check=False).returncode
        ms = (time.perf_counter() - start) * 1000
        rows.append((name, ms, code))
        print(timing_line(f"backend:check {name}", f"backend:check:{name}", ms), flush=True)

    print("\n[timing] backend:check steps")
    for name, ms, code in rows:
        print(f"  {name:<10} {format_duration(ms):>8}  {'ok' if code == 0 else 'FAILED'}")
    total_ms = (time.perf_counter() - total_start) * 1000
    print(timing_line("backend:check", "backend:check", total_ms), flush=True)
    sys.exit(0 if all(code == 0 for _, _, code in rows) else 1)


if __name__ == "__main__":
    main()
