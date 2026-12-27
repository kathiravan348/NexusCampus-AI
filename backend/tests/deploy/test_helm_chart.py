"""Helm chart checks (NEX-120, NEX-348): lint, schema, storage, pod hardening, NetworkPolicy, and image parity."""

import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest

REPO = Path(__file__).resolve().parents[3]
CHART = REPO / "deploy" / "helm" / "nexuscampus"
COMPOSE = REPO / "deploy" / "compose" / "compose.yaml"

SECRET_ENV_VARS = {
    "NEXUS_DB_PASSWORD",
    "NEXUS_APP_DB_PASSWORD",
    "NEXUS_OIDC_CLIENT_SECRET",
    "NEXUS_GRANT_SIGNING_KEY",
    "NEXUS_VAULT_TOKEN",
    "NEXUS_S3_ACCESS_KEY",
    "NEXUS_S3_SECRET_KEY",
    "NEXUS_ANTHROPIC_API_KEY",
    "NEXUS_CONTROL_AGENT_TOKEN",
    "POSTGRES_PASSWORD",
    "KEYCLOAK_DB_PASSWORD",
    "KC_BOOTSTRAP_ADMIN_PASSWORD",
    "MTX_AUTHINTERNALUSERS_0_PASS",
}


def _find_helm() -> str | None:
    if found := shutil.which("helm"):
        return found
    local = Path(os.environ.get("LOCALAPPDATA", ""))
    for candidate in (
        local / "Microsoft" / "WinGet" / "Links" / "helm.exe",
        *local.glob("Microsoft/WinGet/Packages/Helm.Helm_*/windows-amd64/helm.exe"),
    ):
        if candidate.is_file():
            return str(candidate)
    return None


HELM = _find_helm()
pytestmark = pytest.mark.skipif(HELM is None, reason="helm binary not installed")


def _run_helm(*args: str) -> subprocess.CompletedProcess[str]:
    assert HELM is not None
    return subprocess.run([HELM, *args], capture_output=True, text=True, check=False)  # noqa: S603


def _scalar(raw: str) -> Any:
    s = raw.strip()
    if s in ("null", "~", ""):
        return None
    if s in ("true", "false"):
        return s == "true"
    if s in ("{}", "[]"):
        return {} if s == "{}" else []
    if len(s) >= 2 and s[0] == s[-1] and s[0] in ("'", '"'):
        return s[1:-1]
    return int(s) if re.fullmatch(r"-?\d+", s) else s


def _parse_yaml_val(v_s: str, lines: list[tuple[int, str]], idx: int, min_indent: int) -> tuple[Any, int]:
    if v_s in ("|", "|-", ">", ">-"):
        block: list[str] = []
        while idx < len(lines) and lines[idx][0] > min_indent:
            block.append(lines[idx][1])
            idx += 1
        return "\n".join(block), idx
    if v_s:
        return _scalar(v_s), idx
    if idx < len(lines) and lines[idx][0] > min_indent:
        return _parse_yaml_block(lines, idx, lines[idx][0])
    return None, idx


def _parse_yaml_block(lines: list[tuple[int, str]], idx: int, indent: int) -> tuple[Any, int]:
    """Minimal indent-aware YAML parser for Helm-rendered Kubernetes manifests (stdlib only)."""
    if lines[idx][1].startswith("- ") or lines[idx][1] == "-":
        items: list[Any] = []
        while idx < len(lines) and lines[idx][0] == indent and (lines[idx][1].startswith("- ") or lines[idx][1] == "-"):
            rest = lines[idx][1][2:].strip() if lines[idx][1].startswith("- ") else ""
            idx += 1
            if not rest:
                val, idx = _parse_yaml_val("", lines, idx, indent)
                items.append(val)
            elif ":" in rest and not rest.startswith(("'", '"')):
                k, _, v = rest.partition(":")
                val, idx = _parse_yaml_val(v.strip(), lines, idx, indent + 2)
                item: dict[str, Any] = {k.strip(): val}
                if idx < len(lines) and lines[idx][0] == indent + 2 and not lines[idx][1].startswith("- "):
                    extra, idx = _parse_yaml_block(lines, idx, indent + 2)
                    if isinstance(extra, dict):
                        item.update(extra)
                items.append(item)
            else:
                items.append(_scalar(rest))
        return items, idx

    mapping: dict[str, Any] = {}
    while idx < len(lines) and lines[idx][0] == indent and not lines[idx][1].startswith("- "):
        k, _, v = lines[idx][1].partition(":")
        mapping[str(_scalar(k.strip()))], idx = _parse_yaml_val(v.strip(), lines, idx + 1, indent)
    return mapping, idx


def _load_k8s_docs(rendered: str) -> list[dict[str, Any]]:
    docs: list[dict[str, Any]] = []
    for raw_doc in re.split(r"(?m)^---\s*$", rendered):
        lines: list[tuple[int, str]] = []
        for line in raw_doc.splitlines():
            stripped = line.lstrip(" ")
            if not stripped or stripped.startswith("#"):
                continue
            lines.append((len(line) - len(stripped), stripped))
        if not lines:
            continue
        parsed, _ = _parse_yaml_block(lines, 0, lines[0][0])
        if isinstance(parsed, dict) and "kind" in parsed:
            docs.append(parsed)
    return docs


def _compose_images() -> dict[str, str]:
    out: dict[str, str] = {}
    service: str | None = None
    for line in COMPOSE.read_text(encoding="utf-8").splitlines():
        if m := re.match(r"^  ([a-z0-9_-]+):\s*$", line):
            service = m.group(1)
        elif service and (m := re.match(r"^\s+image:\s+(.+?)\s*$", line)):
            raw = m.group(1).strip()
            # Resolve ${NEXUS_IMAGE_API:-nexuscampus-api:dev} -> nexuscampus-api:dev
            if dm := re.match(r"^\$\{[^:}]+:-([^}]+)\}$", raw):
                raw = dm.group(1)
            out[service] = raw
    return out


def _pod_spec(doc: dict[str, Any]) -> dict[str, Any] | None:
    if doc.get("kind") == "CronJob":
        return doc["spec"]["jobTemplate"]["spec"]["template"]["spec"]  # type: ignore[no-any-return]
    if doc.get("kind") in ("Deployment", "StatefulSet", "Job"):
        return doc["spec"]["template"]["spec"]  # type: ignore[no-any-return]
    return None


def _assert_storage_env(comps: dict[str, dict[str, Any]], endpoint: str, public: str, bucket: str, region: str) -> None:
    expected = {
        "NEXUS_S3_ENDPOINT_URL": endpoint,
        "NEXUS_S3_PUBLIC_URL": public,
        "NEXUS_S3_BUCKET": bucket,
        "NEXUS_S3_REGION": region,
    }
    for comp in ("api", "worker", "migrate"):
        pod = _pod_spec(comps[comp])
        assert pod is not None
        envs = {e["name"]: e for e in pod["containers"][0].get("env") or []}
        for name, val in expected.items():
            assert envs[name].get("value") == val, (comp, name)
        for key in ("NEXUS_S3_ACCESS_KEY", "NEXUS_S3_SECRET_KEY"):
            assert "value" not in envs[key], (comp, key)
            assert envs[key]["valueFrom"]["secretKeyRef"] == {"name": "nexuscampus-app-secrets", "key": key}, (
                comp,
                key,
            )


def test_helm_lint_and_schema_rejects_unknown_keys_and_plaintext_secrets(tmp_path: Path) -> None:
    lint = _run_helm("lint", "--strict", str(CHART))
    assert lint.returncode == 0, lint.stdout + lint.stderr

    # No external chart dependencies.
    assert "dependencies:" not in (CHART / "Chart.yaml").read_text(encoding="utf-8")

    # Unknown keys, plaintext secrets, and missing/insecure storage URLs are rejected by values.schema.json.
    invalid_cases = (
        "unexpectedOption: true\n",
        "secrets:\n  password: plain\n",
        "db:\n  password: plain\n",
        "api:\n  vaultToken: s.abc\n",
        "storage:\n  accessKey: plain\n",
        "storage:\n  secretKey: plain\n",
        "storage: null\n",
        "storage:\n  endpointUrl: null\n",
        'storage:\n  endpointUrl: ""\n',
        "storage:\n  endpointUrl: http://s3.example.org\n",
        "storage:\n  endpointUrl: http://localhost.evil.example\n",
        "storage:\n  publicUrl: http://s3.example.org\n",
    )
    for bad_yaml in invalid_cases:
        f = tmp_path / "bad.yaml"
        f.write_text(bad_yaml, encoding="utf-8")
        res = _run_helm("template", "rel", str(CHART), "-f", str(f))
        assert res.returncode != 0, bad_yaml
        assert "schema" in (res.stdout + res.stderr).lower(), (bad_yaml, res.stderr)


def test_default_render_pod_security_network_policies_and_compose_image_parity() -> None:
    res = _run_helm("template", "campus", str(CHART))
    assert res.returncode == 0, res.stderr
    docs = _load_k8s_docs(res.stdout)
    assert not any(d.get("kind") == "Secret" for d in docs)

    workloads = [d for d in docs if _pod_spec(d) is not None]
    comps = {d["metadata"]["labels"]["app.kubernetes.io/component"]: d for d in workloads}
    assert set(comps) == {"api", "worker", "web", "migrate", "db", "valkey", "openbao", "keycloak"}

    # Migrate job is a forward-only pre-install / pre-upgrade hook running migrations then bucket init.
    mig_ann = comps["migrate"]["metadata"]["annotations"]
    assert mig_ann["helm.sh/hook"] == "pre-install,pre-upgrade"
    mig_pod = _pod_spec(comps["migrate"])
    assert mig_pod is not None
    mig_cmd = " ".join(mig_pod["containers"][0]["command"])
    assert "alembic upgrade head" in mig_cmd and "nexus-storage-init" in mig_cmd
    assert mig_cmd.index("alembic upgrade head") < mig_cmd.index("nexus-storage-init")
    assert mig_cmd.index("alembic upgrade head") < mig_cmd.index("nexus-sync-roles")

    _assert_storage_env(comps, "https://s3.example.org", "", "nexus-files", "us-east-1")

    # Every rendered pod meets step 3 hardening rules & no plain secrets in env.
    for comp, doc in comps.items():
        pod = _pod_spec(doc)
        assert pod is not None and pod.get("automountServiceAccountToken") is False, comp
        assert not any(pod.get(k) for k in ("hostNetwork", "hostPID", "hostIPC")), comp
        assert all("hostPath" not in vol for vol in pod.get("volumes") or []), comp
        psc = pod.get("securityContext") or {}
        assert psc.get("runAsNonRoot") is True and (psc.get("seccompProfile") or {}).get("type") == "RuntimeDefault", (
            comp
        )
        for c in pod["containers"]:
            csc = c.get("securityContext") or {}
            assert csc.get("allowPrivilegeEscalation") is False and csc.get("runAsNonRoot") is True, comp
            assert (csc.get("capabilities") or {}).get("drop") == ["ALL"], comp
            assert comp == "keycloak" or csc.get("readOnlyRootFilesystem") is True, comp
            resources = c.get("resources") or {}
            assert resources.get("requests") and resources.get("limits"), comp
            assert comp == "migrate" or (c.get("livenessProbe") and c.get("readinessProbe")), comp
            for env in c.get("env") or []:
                if env["name"] in SECRET_ENV_VARS or env["name"].endswith(("_KEY", "_SECRET", "_PASSWORD", "_TOKEN")):
                    assert "value" not in env and "secretKeyRef" in (env.get("valueFrom") or {}), (comp, env["name"])

    # Every rendered image matches deploy/compose/compose.yaml verbatim (including sha256 digests).
    c_img = _compose_images()
    for comp in comps:
        pod = _pod_spec(comps[comp])
        svc = {"valkey": "redis", "openbao": "vault"}.get(comp, comp)
        assert pod is not None and pod["containers"][0]["image"] == c_img[svc], comp

    # NetworkPolicies: default-deny + web -> api + backing services; no outbound 443 when control.url is empty.
    netpols = {d["metadata"]["name"]: d for d in docs if d.get("kind") == "NetworkPolicy"}
    dd = netpols["campus-nexuscampus-default-deny"]["spec"]
    assert dd["policyTypes"] == ["Ingress", "Egress"]
    assert "ingress" not in dd and "egress" not in dd
    web_egress = netpols["campus-nexuscampus-web"]["spec"]["egress"]
    assert web_egress[0]["ports"][0]["port"] == 8000
    assert web_egress[0]["to"][0]["podSelector"]["matchLabels"]["app.kubernetes.io/component"] == "api"
    api_ports = [p["port"] for rule in netpols["campus-nexuscampus-api"]["spec"]["egress"] for p in rule["ports"]]
    assert {5432, 6379, 8200, 8080} <= set(api_ports)
    assert 443 not in api_ports


def test_external_services_ingress_and_air_gapped_control_egress(tmp_path: Path) -> None:
    ext = tmp_path / "external.yaml"
    ext.write_text(
        "db:\n  enabled: false\n  external:\n    host: pg.internal.example\n"
        "valkey:\n  enabled: false\n  external:\n    host: valkey.internal.example\n"
        "openbao:\n  enabled: false\n  external:\n    url: https://openbao.internal.example\n"
        "keycloak:\n  enabled: false\n  external:\n    url: https://sso.internal.example\n"
        "storage:\n  endpointUrl: http://127.0.0.1:8333\n  publicUrl: https://campus.example.org\n"
        "  bucket: campus-media\n  region: ap-south-1\n"
        "control:\n  url: https://control.nexuscampus.example\n  airGapped: false\n"
        "ingress:\n  enabled: true\n  tlsSecretName: campus-tls\n"
        "  siteHosts:\n    - { host: www.school.example, tlsSecretName: school-tls }\n",
        encoding="utf-8",
    )
    for extra in ((), ("--set", "control.airGapped=true")):
        lint = _run_helm("lint", "--strict", str(CHART), "-f", str(ext), *extra)
        assert lint.returncode == 0, lint.stdout + lint.stderr
    res = _run_helm("template", "campus", str(CHART), "-f", str(ext))
    assert res.returncode == 0, res.stderr
    docs = _load_k8s_docs(res.stdout)
    comps = {d["metadata"]["labels"]["app.kubernetes.io/component"]: d for d in docs if _pod_spec(d) is not None}
    assert set(comps) == {"api", "worker", "web", "migrate", "agent"}
    # The launch progress goes out on a schedule, with the same limits as every other pod (D326).
    agent = _pod_spec(comps["agent"])
    assert agent is not None and agent["restartPolicy"] == "Never"
    assert agent["containers"][0]["command"] == ["nexus-agent", "launch"]
    assert agent["containers"][0]["securityContext"]["readOnlyRootFilesystem"] is True
    assert "NEXUS_CONTROL_URL" in {row["name"] for row in agent["containers"][0]["env"]}
    _assert_storage_env(comps, "http://127.0.0.1:8333", "https://campus.example.org", "campus-media", "ap-south-1")

    # Ingress uses the named TLS Secret.
    ing = next(d for d in docs if d.get("kind") == "Ingress")
    assert ing["spec"]["tls"][0]["secretName"] == "campus-tls"
    # A school's own website name leads to the website port only (D297).
    own = next(rule for rule in ing["spec"]["rules"] if rule["host"] == "www.school.example")
    assert [path["backend"]["service"]["port"]["number"] for path in own["http"]["paths"]] == [8081]

    # Control URL enabled & not air-gapped -> outbound 443 allowed for api & worker.
    netpols = {d["metadata"]["name"]: d for d in docs if d.get("kind") == "NetworkPolicy"}
    api_ports = [p["port"] for rule in netpols["campus-nexuscampus-api"]["spec"]["egress"] for p in rule["ports"]]
    assert 443 in api_ports

    # Air-gapped=true -> outbound 443 removed even if control.url is set.
    res_air = _run_helm("template", "campus", str(CHART), "-f", str(ext), "--set", "control.airGapped=true")
    assert res_air.returncode == 0, res_air.stderr
    air_docs = _load_k8s_docs(res_air.stdout)
    assert not any(d.get("kind") == "CronJob" for d in air_docs)
    air_netpols = {d["metadata"]["name"]: d for d in air_docs if d.get("kind") == "NetworkPolicy"}
    air_ports = [p["port"] for rule in air_netpols["campus-nexuscampus-api"]["spec"]["egress"] for p in rule["ports"]]
    assert 443 not in air_ports


def test_map_claim_is_mounted_read_only_only_when_set() -> None:
    for claim in ("", "campus-maps"):
        res = _run_helm("template", "campus", str(CHART), "--set", f"web.mapsClaim={claim}")
        assert res.returncode == 0, res.stderr
        web = next(
            spec
            for doc in _load_k8s_docs(res.stdout)
            if (spec := _pod_spec(doc)) and doc["metadata"]["labels"]["app.kubernetes.io/component"] == "web"
        )
        mounts = [m for m in web["containers"][0]["volumeMounts"] if m["name"] == "maps"]
        volumes = [v for v in web["volumes"] if v["name"] == "maps"]
        if not claim:
            assert mounts == volumes == []
            continue
        assert mounts[0]["mountPath"] == "/usr/share/nginx/maps" and mounts[0]["readOnly"] is True
        assert volumes[0]["persistentVolumeClaim"] == {"claimName": claim, "readOnly": True}


def test_only_the_worker_reaches_the_camera_networks() -> None:
    name = "campus-nexuscampus-worker-cameras"
    for more in ((), ("--set", "db.enabled=false", "--set", "db.external.host=db.example")):
        res = _run_helm("template", "campus", str(CHART), "--set", "cameraNetworks={192.168.10.0/24}", *more)
        assert res.returncode == 0, res.stderr
        docs = _load_k8s_docs(res.stdout)
        (rule,) = [d for d in docs if d.get("kind") == "NetworkPolicy" and d["metadata"]["name"] == name]
        assert rule["spec"]["podSelector"]["matchLabels"]["app.kubernetes.io/component"] == "worker"
        assert rule["spec"]["egress"][0]["to"] == [{"ipBlock": {"cidr": "192.168.10.0/24"}}]
        assert 'value: "[\\"192.168.10.0/24\\"]"' in res.stdout
    plain = _run_helm("template", "campus", str(CHART))
    assert plain.returncode == 0 and name not in plain.stdout
    assert _run_helm("template", "campus", str(CHART), "--set", "cameraNetworks={everywhere}").returncode != 0


def test_the_video_server_is_off_and_then_stays_in_its_place() -> None:
    plain = _run_helm("template", "campus", str(CHART))
    assert plain.returncode == 0 and "mediamtx" not in plain.stdout and "NEXUS_VIDEO" not in plain.stdout
    on = ("--set", "video.enabled=true", "--set", "cameraNetworks={192.168.10.0/24}")
    for wrong in (on, (*on, "--set", "video.host=8.8.8.8"), (*on[:2], "--set", "video.host=192.168.10.5")):
        assert _run_helm("template", "campus", str(CHART), *wrong).returncode != 0, wrong
    res = _run_helm("template", "campus", str(CHART), *on, "--set", "video.host=192.168.10.5")
    assert res.returncode == 0, res.stderr
    docs = _load_k8s_docs(res.stdout)
    named = {(doc["kind"], doc["metadata"]["name"].removeprefix("campus-nexuscampus-")): doc for doc in docs}
    pod = _pod_spec(named["Deployment", "video"])
    assert pod is not None and pod["automountServiceAccountToken"] is False
    assert pod["securityContext"]["runAsNonRoot"] is True
    box = pod["containers"][0]
    assert box["image"] == _compose_images()["video"]
    assert box["securityContext"]["readOnlyRootFilesystem"] is True
    assert box["securityContext"]["capabilities"]["drop"] == ["ALL"]
    envs = {row["name"]: row for row in box["env"]}
    assert "value" not in envs["MTX_AUTHINTERNALUSERS_0_PASS"]
    # It hears the API and the worker, and reaches the recorders: nothing else of the installation.
    own = named["NetworkPolicy", "video"]["spec"]
    assert own["egress"] == [{"to": [{"ipBlock": {"cidr": "192.168.10.0/24"}}], "ports": [{"protocol": "TCP"}]}]
    assert own["ingress"][0]["from"][0]["podSelector"]["matchExpressions"][0]["values"] == ["api", "worker"]
    assert own["ingress"][1] == {"ports": [{"protocol": "UDP", "port": 30189}]}
    assert named["Service", "video"]["spec"]["type"] == "ClusterIP"
    (port,) = named["Service", "video-pictures"]["spec"]["ports"]
    assert (port["protocol"], port["nodePort"]) == ("UDP", 30189)


def test_the_video_server_never_takes_an_empty_password_and_keeps_nothing() -> None:
    settings = (COMPOSE.parent / "video" / "mediamtx.yml").read_text(encoding="utf-8")
    assert settings == (CHART / "files" / "mediamtx.yml").read_text(encoding="utf-8")
    assert "user: any" not in settings and "record: false" in settings and "publish" not in settings
    for closed in ("rtsp", "rtmp", "hls", "srt", "moq", "playback", "metrics", "pprof", "ui"):
        assert f"\n{closed}: false\n" in settings, closed
    compose = COMPOSE.read_text(encoding="utf-8")
    assert re.search(r"MTX_AUTHINTERNALUSERS_0_PASS: \$\{NEXUS_VIDEO_PASSWORD:-sha256:[A-Za-z0-9+/]{43}=\}", compose)
    assert 'profiles: ["cameras"]' in compose and ":8189:8189/udp" in compose
