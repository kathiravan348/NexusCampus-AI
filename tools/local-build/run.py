"""Local-build runner (D142, docs/LOCAL-BUILDS.md). Dev tool only: never shipped.

Builds the subtasks of one task with local Ollama models through Aider, one at a time:
builder edits -> scope check -> subtask check -> checker model -> `wip: NEX-### S#` commit.
After the attempt limit a subtask is marked `blocked`. Standard library only.

    uv run --no-project --python 3.12 tools/local-build/run.py NEX-123 [--dry-run]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

OLLAMA = os.environ.get("OLLAMA_API_BASE", "http://127.0.0.1:11434").rstrip("/")
LOG_DIR = Path.home() / ".aider-logs"
AIDER_TIMEOUT_S = 90 * 60
CHECK_TIMEOUT_S = 30 * 60
CHECKER_TIMEOUT_S = 20 * 60
MAX_ERROR_CHARS = 6000
MAX_DIFF_CHARS = 60000

RULES = (
    "Project rules: TypeScript strict, no `any`, named exports, one component per file, files <= 300 lines. "
    "Every visible string, label, aria-label and placeholder uses a message key; never hardcode text. "
    "No hex colours or font names (tokens only). Logical CSS only (ms-/me-/ps-/pe-/start/end), never left/right. "
    "No new dependencies. No secrets, keys or personal data in code, mocks or logs. Never delete or weaken a test. "
    "Never game a test: no special-casing test inputs, call counters or hidden state just to make tests pass; "
    "if the spec and the tests disagree, implement the spec. Replace code, never leave a second copy behind."
)

# Checked on every subtask, before the subtask's own checker list
DEFAULT_CHECKS = [
    "The code really implements what the names and the subtask ask for. It does not special-case test inputs, "
    "count calls or keep hidden state only to make tests pass.",
    "No duplicate definitions, leftover placeholder code or commented-out old code.",
]


@dataclass
class Subtask:
    sid: str
    path: Path
    text: str
    status: str
    attempts: int
    max_attempts: int
    depends: list[str]
    reads: list[str]
    changes: list[str]
    test_file: str | None
    check: str | None
    checker_lines: list[str]
    problems: list[str] = field(default_factory=list)


# ---------- helpers ----------

def log(msg: str) -> None:
    line = f"[{datetime.now():%Y-%m-%d %H:%M:%S}] {msg}"
    print(line, flush=True)
    if RUN_LOG is not None:
        with RUN_LOG.open("a", encoding="utf-8") as fh:
            fh.write(line + "\n")


RUN_LOG: Path | None = None


def run(cmd: list[str], cwd: Path, timeout: int = 600, env: dict[str, str] | None = None) -> tuple[int, str]:
    try:
        p = subprocess.run(
            cmd, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace",
            timeout=timeout, env=env,
        )
        return p.returncode, (p.stdout or "") + (p.stderr or "")
    except subprocess.TimeoutExpired:
        return 124, f"timed out after {timeout} s: {' '.join(cmd)}"


def git(root: Path, *args: str) -> str:
    code, out = run(["git", *args], root)
    if code != 0:
        raise RuntimeError(f"git {' '.join(args)} failed:\n{out}")
    return out


def tail(text: str, limit: int = MAX_ERROR_CHARS) -> str:
    text = text.strip()
    return text if len(text) <= limit else "...\n" + text[-limit:]


# ---------- subtask parsing ----------

def sections(text: str) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    current = "_head"
    for line in text.splitlines():
        if line.startswith("## "):
            current = line[3:].strip().lower()
            out[current] = []
        else:
            out.setdefault(current, []).append(line)
    return out


def section(secs: dict[str, list[str]], prefix: str) -> list[str]:
    for name, lines in secs.items():
        if name.startswith(prefix):
            return lines
    return []


def first_path(line: str) -> str | None:
    for token in re.findall(r"`([^`]+)`", line):
        if " " not in token and ("/" in token or "." in token):
            return str(token)
    return None


def parse_subtask(path: Path) -> Subtask:
    text = path.read_text(encoding="utf-8")
    secs = sections(text)
    head = "\n".join(secs.get("_head", []))
    status_m = re.search(r"\*\*Status:\*\*\s*([\w-]+)", head)
    att_m = re.search(r"\*\*Attempts:\*\*\s*(\d+)\s*/\s*(\d+)", head)
    dep_m = re.search(r"\*\*Depends on:\*\*([^·\n]*)", head)
    reads = [p for line in section(secs, "read") if line.lstrip().startswith("-") and (p := first_path(line))]
    changes = [p for line in section(secs, "change") if line.lstrip().startswith("-") and (p := first_path(line))]
    test_file = next((p for line in section(secs, "test") if (p := first_path(line))), None)
    check: str | None = None
    for name, lines in secs.items():
        if name.startswith("check") and not name.startswith("checker"):
            check = next((m.group(1) for line in lines if (m := re.search(r"`([^`]+)`", line))), None)
            break
    checker = [ln.lstrip()[2:].strip() for ln in section(secs, "checker") if ln.lstrip().startswith("- ")]
    st = Subtask(
        sid=path.stem, path=path, text=text,
        status=status_m.group(1) if status_m else "?",
        attempts=int(att_m.group(1)) if att_m else 0,
        max_attempts=int(att_m.group(2)) if att_m else 3,
        depends=re.findall(r"\bS\d+\b", dep_m.group(1)) if dep_m else [],
        reads=reads, changes=changes, test_file=test_file, check=check, checker_lines=checker,
    )
    if not status_m:
        st.problems.append("no **Status:**")
    if not changes:
        st.problems.append("no files under ## Change")
    if len(changes) > 2:
        st.problems.append(f"{len(changes)} files under ## Change (D142 allows 2 plus shared list files)")
    if not check:
        st.problems.append("no command under ## Check")
    if any("<" in c or "path/to" in c for c in changes + reads):
        st.problems.append("template placeholders left in file paths")
    return st


def set_header(st: Subtask, status: str | None = None, attempts: int | None = None) -> None:
    text = st.path.read_text(encoding="utf-8")
    if status is not None:
        text = re.sub(r"(\*\*Status:\*\*\s*)[\w-]+", lambda m: m.group(1) + status, text, count=1)
        st.status = status
    if attempts is not None:
        text = re.sub(r"(\*\*Attempts:\*\*\s*)\d+(\s*/\s*\d+)", lambda m: f"{m.group(1)}{attempts}{m.group(2)}",
                      text, count=1)
        st.attempts = attempts
    st.path.write_text(text, encoding="utf-8", newline="\n")


def append_log(st: Subtask, line: str) -> None:
    text = st.path.read_text(encoding="utf-8").rstrip("\n")
    st.path.write_text(text + "\n" + line + "\n", encoding="utf-8", newline="\n")


# ---------- steps ----------

def find_task(root: Path, task: str) -> tuple[Path, list[Path]]:
    parents = sorted((root / "docs" / "tasks").glob(f"stage-*/{task}.md"))
    if len(parents) != 1:
        raise SystemExit(f"{task}: expected one task file under docs/tasks/stage-*/, found {len(parents)}")
    sub_dir = parents[0].with_suffix("")
    subs = sorted(sub_dir.glob("S*.md"), key=lambda p: int(re.sub(r"\D", "", p.stem) or 0))
    if not subs:
        raise SystemExit(f"{task}: no subtasks in {sub_dir.relative_to(root)} (split first, docs/LOCAL-BUILDS.md)")
    return parents[0], subs


def changed_paths(root: Path) -> list[str]:
    out = git(root, "status", "--porcelain=v1", "-uall")
    paths = []
    for line in out.splitlines():
        p = line[3:].strip().strip('"')
        if " -> " in p:
            p = p.split(" -> ", 1)[1]
        paths.append(p.replace("\\", "/"))
    return paths


def revert_paths(root: Path, paths: list[str]) -> None:
    tracked = set(git(root, "ls-files").splitlines())
    for p in paths:
        if p in tracked:
            git(root, "checkout", "--", p)
        else:
            f = root / p
            if f.is_file():
                f.unlink()


def run_aider(root: Path, model: str, editable: list[str], readonly: list[str], message: str) -> str:
    aider = shutil.which("aider") or str(Path.home() / ".local" / "bin" / "aider.exe")
    with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False, encoding="utf-8") as fh:
        fh.write(message)
        msg_file = fh.name
    cmd = [aider, "--model", f"ollama_chat/{model}", "--yes-always", "--no-auto-commits", "--no-dirty-commits",
           "--no-auto-lint", "--no-suggest-shell-commands", "--no-detect-urls", "--no-pretty", "--no-stream",
           "--message-file", msg_file]
    for r in readonly:
        cmd += ["--read", r]
    cmd += editable
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
    try:
        _code, out = run(cmd, root, timeout=AIDER_TIMEOUT_S, env=env)
    finally:
        os.unlink(msg_file)
    return out


def run_check(root: Path, command: str) -> tuple[bool, str]:
    shell = ["powershell", "-NoProfile", "-NonInteractive", "-Command", command] if os.name == "nt" \
        else ["bash", "-lc", command]
    code, out = run(shell, root, timeout=CHECK_TIMEOUT_S)
    if code != 0:
        out = f"{out.rstrip()}\nCheck `{command}` failed with exit code {code}."
    return code == 0, out


def run_checker(root: Path, st: Subtask, model: str, paths: list[str]) -> tuple[bool, str]:
    rules = DEFAULT_CHECKS + st.checker_lines
    untracked = [p for p in paths if p not in set(git(root, "ls-files").splitlines())]
    if untracked:
        git(root, "add", "-N", "--", *untracked)
    try:
        diff = git(root, "diff", "--", *paths)[:MAX_DIFF_CHARS]
    finally:
        if untracked:
            git(root, "reset", "-q", "--", *untracked)
    numbered = "\n".join(f"{i}. {line}" for i, line in enumerate(rules, 1))
    prompt = (
        "You review a code change. For each numbered rule, answer pass or fail for THIS diff only, "
        "with a one-line reason. Fail only when the diff clearly breaks the rule.\n\n"
        f"Rules:\n{numbered}\n\nAllowed files: {', '.join(st.changes)}\n\nDiff:\n```diff\n{diff}\n```"
    )
    schema = {
        "type": "object",
        "properties": {"results": {"type": "array", "items": {
            "type": "object",
            "properties": {"rule": {"type": "integer"}, "pass": {"type": "boolean"}, "reason": {"type": "string"}},
            "required": ["rule", "pass", "reason"]}}},
        "required": ["results"],
    }
    body = json.dumps({
        "model": model, "stream": False, "format": schema,
        "messages": [{"role": "user", "content": prompt}],
        "options": {"temperature": 0, "num_ctx": 32768},
    }).encode()
    req = urllib.request.Request(f"{OLLAMA}/api/chat", data=body, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=CHECKER_TIMEOUT_S) as resp:
            content = json.loads(resp.read())["message"]["content"]
        results = json.loads(content)["results"]
    except (urllib.error.URLError, KeyError, ValueError, TimeoutError) as exc:
        return False, f"checker error: {exc}"
    fails = [r for r in results if not r.get("pass")]
    if not fails:
        return True, f"checker: {len(results)} rules pass"
    lines = []
    for r in fails:
        n = r.get("rule", 0)
        rule = rules[n - 1] if isinstance(n, int) and 0 < n <= len(rules) else "?"
        lines.append(f"rule {n}: {rule} -> FAIL: {r.get('reason', '')}")
    return False, "Checker found problems:\n" + "\n".join(lines)


def build_message(task: str, st: Subtask, editable: list[str], attempt: int, error: str | None) -> str:
    msg = (
        f"You are building subtask {st.sid} of NexusCampus task {task}. The subtask file "
        f"`{st.path.as_posix()}` is the full specification: follow it exactly and do nothing else.\n"
        f"Edit only these files: {', '.join(f'`{p}`' for p in editable)}.\n"
        f"The read-only files show the pattern to copy and the types to use.\n{RULES}\n"
        f"This check must pass afterwards: `{st.check}`\n"
    )
    if error:
        msg += f"\nThis is attempt {attempt}. The previous attempt failed with:\n```\n{error}\n```\nFix the cause.\n"
    return msg


def ollama_up() -> bool:
    try:
        with urllib.request.urlopen(f"{OLLAMA}/api/version", timeout=5):
            return True
    except (urllib.error.URLError, TimeoutError):
        return False


# ---------- main ----------

def build_subtask(root: Path, task: str, st: Subtask, args: argparse.Namespace, stats: dict[str, int]) -> None:
    def rel(p: Path) -> str:
        return p.relative_to(root).as_posix()

    test_protected = bool(st.test_file and (root / st.test_file).exists() and st.test_file not in st.changes)
    editable = list(st.changes)
    if st.test_file and not test_protected and st.test_file not in editable:
        editable.append(st.test_file)
    readonly = [p for p in st.reads if p not in editable] + [rel(st.path)]
    if test_protected and st.test_file:
        readonly.append(st.test_file)
    error: str | None = None
    while st.attempts < st.max_attempts:
        attempt = st.attempts + 1
        start = time.monotonic()
        log(f"{st.sid}: attempt {attempt}/{st.max_attempts} with {args.builder}")
        message = build_message(task, st, editable, attempt, error)
        aider_out = run_aider(root, args.builder, editable, readonly, message)
        (LOG_DIR / f"{task}-{st.sid}-a{attempt}.aider.log").write_text(aider_out, encoding="utf-8")
        stats["attempts"] += 1
        sub_rel = rel(st.path)
        touched = [p for p in changed_paths(root) if p != sub_rel]
        outside = [p for p in touched if p not in editable]
        ok, check_res, checker_res = True, "-", "-"
        if outside:
            revert_paths(root, outside)
            ok, error = False, "You changed files outside the allowed list (reverted): " + ", ".join(outside)
            check_res = "scope fail"
        elif not [p for p in touched if p in editable]:
            ok, error, check_res = False, "No file was changed. Make the edits the subtask asks for.", "no change"
        elif test_protected and st.test_file in touched:
            revert_paths(root, [st.test_file])
            ok, error, check_res = False, f"You changed the read-only test {st.test_file} (reverted).", "test touched"
        if ok:
            passed, out = run_check(root, st.check or "")
            check_res = "pass" if passed else "fail"
            if not passed:
                ok, error = False, tail(out)
        if ok and not args.no_checker:
            passed, out = run_checker(root, st, args.checker, [p for p in touched if p in editable])
            checker_res = "pass" if passed else "fail"
            if not passed:
                ok, error = False, out
        mins = (time.monotonic() - start) / 60
        last = "" if ok else " · " + " / ".join((error or "").strip().splitlines()[-3:])[:300]
        set_header(st, attempts=attempt)
        append_log(st, f"- {attempt} · {args.builder} · check {check_res} · checker {checker_res}"
                       f" · {mins:.0f} min{last}")
        if ok:
            set_header(st, status="built")
            files = [p for p in touched if p in editable] + [sub_rel]
            git(root, "add", "--", *files)
            git(root, "commit", "-q", "-m", f"wip: {task} {st.sid}")
            stats["built"] += 1
            if attempt == 1:
                stats["first_try"] += 1
            log(f"{st.sid}: built on attempt {attempt}")
            return
        log(f"{st.sid}: attempt {attempt} failed ({check_res}, checker {checker_res})")
    # attempts used up
    revert_paths(root, [p for p in changed_paths(root) if p != rel(st.path)])
    set_header(st, status="blocked")
    append_log(st, "- **Blocked** — last error:\n```\n" + "\n".join((error or "").strip().splitlines()[-10:]) + "\n```")
    git(root, "add", "--", rel(st.path))
    git(root, "commit", "-q", "-m", f"wip: {task} {st.sid} blocked")
    stats["blocked"] += 1
    log(f"{st.sid}: blocked after {st.max_attempts} attempts")


def main() -> int:
    global RUN_LOG
    ap = argparse.ArgumentParser(description="Local-build runner (D142)")
    ap.add_argument("task", help="task id, e.g. NEX-360")
    ap.add_argument("--builder", default="qwen3-coder:30b")
    ap.add_argument("--checker", default="mimo-v2.6:9b-q4_K_M")
    ap.add_argument("--only", help="build only this subtask, e.g. S2")
    ap.add_argument("--retry-blocked", action="store_true", help="give blocked subtasks a fresh attempt budget")
    ap.add_argument("--no-checker", action="store_true")
    ap.add_argument("--dry-run", action="store_true", help="parse and show the plan only")
    args = ap.parse_args()
    task = args.task.upper()
    if not re.fullmatch(r"NEX-\d{3,4}", task):
        raise SystemExit("task must look like NEX-123")

    root = Path(subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True,
                               check=True).stdout.strip())
    parent, sub_paths = find_task(root, task)
    subs = [parse_subtask(p) for p in sub_paths]
    by_id = {s.sid: s for s in subs}

    print(f"{task}: {parent.relative_to(root).as_posix()} · {len(subs)} subtasks")
    for s in subs:
        flag = " · PROBLEMS: " + "; ".join(s.problems) if s.problems else ""
        print(f"  {s.sid} [{s.status} {s.attempts}/{s.max_attempts}] change={s.changes} test={s.test_file} "
              f"deps={s.depends} check={s.check!r}{flag}")
    bad = [s for s in subs if s.problems]
    if args.only and args.only.upper() not in by_id:
        raise SystemExit(f"--only {args.only}: no such subtask (have {', '.join(by_id)})")
    args.only = args.only.upper() if args.only else None
    if args.dry_run:
        return 1 if bad else 0
    if bad:
        raise SystemExit("fix the subtask problems above first (the splitter's job)")

    branch = git(root, "rev-parse", "--abbrev-ref", "HEAD").strip()
    if branch != f"task/{task}":
        raise SystemExit(f"on branch {branch}; switch to task/{task} (worktree ../NexusCampus-AI-local)")
    if changed_paths(root):
        raise SystemExit("working tree not clean; commit the split first (`wip: NEX-### split`)")
    if not ollama_up():
        raise SystemExit(f"Ollama is not answering at {OLLAMA}")

    git_dir = Path(git(root, "rev-parse", "--absolute-git-dir").strip())
    lock = git_dir / "local-build.lock"
    try:
        fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError:
        raise SystemExit(f"another runner holds {lock}; delete it only if no runner is running") from None
    os.write(fd, f"{os.getpid()} {task} {datetime.now():%Y-%m-%d %H:%M}".encode())
    os.close(fd)

    LOG_DIR.mkdir(parents=True, exist_ok=True)
    RUN_LOG = LOG_DIR / f"{task}-{datetime.now():%Y%m%d-%H%M%S}.log"
    stats = {"attempts": 0, "built": 0, "first_try": 0, "blocked": 0}
    t0 = time.monotonic()
    try:
        for st in subs:
            if args.only and st.sid != args.only:
                continue
            if st.status == "blocked" and args.retry_blocked:
                set_header(st, status="ready", attempts=0)
            if st.status != "ready":
                log(f"{st.sid}: {st.status}, skipped")
                continue
            waiting = [d for d in st.depends if by_id.get(d) is None or by_id[d].status != "built"]
            if waiting:
                log(f"{st.sid}: waits for {', '.join(waiting)}, skipped")
                continue
            build_subtask(root, task, st, args, stats)
    except KeyboardInterrupt:
        log("stopped by user; uncommitted changes of the current attempt are left in the working tree")
    finally:
        lock.unlink(missing_ok=True)
    wall = time.monotonic() - t0
    left = [s.sid for s in subs if s.status not in ("built", "blocked")]
    log(f"done: built {stats['built']} · blocked {stats['blocked']} · not built {len(left)} {left}")
    log(f"Local stats (this run): subtasks {len(subs)} · green first try {stats['first_try']} · attempts "
        f"{stats['attempts']} · blocked {stats['blocked']} · builder {args.builder} · "
        f"wall time {int(wall // 3600)}:{int(wall % 3600 // 60):02d}")
    log(f"run log: {RUN_LOG}")
    return 0 if stats["blocked"] == 0 and not left else 2


if __name__ == "__main__":
    sys.exit(main())
