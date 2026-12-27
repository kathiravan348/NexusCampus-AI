"""No demo command writes anywhere but to `nexus_demo`, and a saved copy never meets foreign keys (NEX-888)."""

import json
import subprocess
from pathlib import Path
from typing import Any

import pytest

from nexus.demo import run, snapshot
from nexus.demo.load import DemoFailed
from nexus.devtools.demo_stack import DemoRefused
from nexus.settings import Settings


@pytest.mark.parametrize(
    "command", [["create", "matric"], ["reset", "matric"], ["reset", "--all"], ["save"], ["restore"]]
)
def test_every_command_stops_when_the_demo_is_refused(monkeypatch: pytest.MonkeyPatch, command: list[str]) -> None:
    def refuse() -> Settings:
        raise DemoRefused("not the demo")

    def never(*_: Any, **__: Any) -> None:
        raise AssertionError("must not run")

    monkeypatch.setattr(run, "use_demo", refuse)
    for name in ("create", "save", "restore", "create_engine"):
        monkeypatch.setattr(run, name, never)
    monkeypatch.setattr("sys.argv", ["nexus-demo", *command])
    with pytest.raises(SystemExit) as stopped:
        run.main()
    assert stopped.value.code == "not the demo"


def test_restore_refuses_a_copy_of_another_key_store(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setattr(snapshot, "key_store_id", lambda _: "this-one")
    monkeypatch.setattr(snapshot, "create_engine", lambda *_, **__: pytest.fail("must not run"))
    with pytest.raises(DemoFailed, match="no saved copy"):
        snapshot.restore(Settings(), tmp_path)
    (tmp_path / "demo.dump").write_bytes(b"x")
    (tmp_path / "demo.json").write_text(json.dumps({"keyStore": "another"}))
    with pytest.raises(DemoFailed, match="another key store"):
        snapshot.restore(Settings(), tmp_path)


def test_a_failed_save_keeps_the_earlier_copy(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setattr(snapshot, "key_store_id", lambda _: "this-one")
    monkeypatch.setattr(subprocess, "run", lambda *_, **__: subprocess.CompletedProcess([], 1))
    (tmp_path / "demo.dump").write_bytes(b"earlier")
    with pytest.raises(DemoFailed):
        snapshot.save(Settings(), tmp_path)
    assert (tmp_path / "demo.dump").read_bytes() == b"earlier"


def test_nothing_is_replaced_without_a_yes(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("builtins.input", lambda _: "y")
    assert not run._agreed("Replace?", False)
    assert run._agreed("Replace?", True)
