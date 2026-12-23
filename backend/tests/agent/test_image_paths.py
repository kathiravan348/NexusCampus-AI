"""The installed package finds the migration files of the image (NEX-737): restore and diagnostics need them."""

import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

from nexus.settings import BACKEND_ROOT

ROOT = Path(BACKEND_ROOT)


def test_migrations_are_found_outside_the_source_tree(tmp_path: Path) -> None:
    for name in ("alembic.ini", "control_alembic.ini"):
        shutil.copy(ROOT / name, tmp_path / name)
    for name in ("migrations", "control_migrations"):
        shutil.copytree(ROOT / name, tmp_path / name, ignore=shutil.ignore_patterns("__pycache__"))
    code = "import nexus.settings as s, nexus.agent.jobs as j; print(s.BACKEND_ROOT); print(j.migration_heads())"
    run = subprocess.run(  # noqa: S603
        [sys.executable, "-c", code],
        env={**os.environ, "NEXUS_BACKEND_ROOT": str(tmp_path)},
        capture_output=True,
        text=True,
        check=True,
    )
    root, heads = run.stdout.strip().splitlines()
    assert Path(root) == tmp_path
    assert "product" in heads and "control" in heads


def test_the_image_names_the_folder_it_copies_them_to() -> None:
    dockerfile = (ROOT / "Dockerfile").read_text(encoding="utf-8")
    folder = re.search(r"NEXUS_BACKEND_ROOT=(\S+)", dockerfile)
    assert folder is not None
    assert f"WORKDIR {folder.group(1)}\n" in dockerfile
    for name in ("alembic.ini ./", "migrations ./migrations", "control_alembic.ini ./"):
        assert f"COPY --chown=nexus:nexus {name}" in dockerfile
