"""Key store of the local demo (NEX-887, D356): initialise once, unseal at each start, one app token.

The steps are those of a real install (`deploy/compose/scripts/install.sh`), over HTTP so that no secret stands in a
command line. The unseal key and the app token are kept in `backend/.secrets-demo/` (git-ignored) and never printed.
"""

import json
import os
import time
from pathlib import Path
from typing import Any

import httpx2

POLICY = "nexus-app"
#: What encryption, signing, import and crypto-shred need; keys can never be exported (NEX-110, V-2).
POLICY_RULES = "\n".join(
    (
        'path "transit/export/*" { capabilities = ["deny"] }',
        'path "transit/keys/*" { capabilities = ["create", "read", "update", "delete", "list"] }',
        'path "transit/datakey/plaintext/*" { capabilities = ["update"] }',
        'path "transit/encrypt/*" { capabilities = ["update"] }',
        'path "transit/decrypt/*" { capabilities = ["update"] }',
        'path "transit/hmac/*" { capabilities = ["update"] }',
        'path "transit/sign/*" { capabilities = ["update"] }',
        'path "transit/verify/*" { capabilities = ["update"] }',
        'path "auth/token/renew-self" { capabilities = ["update"] }',
        'path "auth/token/lookup-self" { capabilities = ["read"] }',
    )
)
RENEWAL_PERIOD = "8760h"
#: A store that was just unsealed first takes the lead of its (one-node) cluster; until then it refuses every token.
READY_TRIES = 60
READY_PAUSE = 0.5


class DemoKeysError(Exception):
    """The demo key store cannot be opened; the message says what to do and holds no secret."""


def _save(path: Path, secrets: dict[str, str]) -> None:
    """Written beside the target first, so an interrupted write never leaves half a key file."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fresh = path.with_suffix(".new")
    with os.fdopen(os.open(fresh, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as file:
        json.dump(secrets, file)
    fresh.replace(path)


class DemoKeys:
    def __init__(self, url: str, http: httpx2.Client, path: Path) -> None:
        self._url = f"{url.rstrip('/')}/v1"
        self._http = http
        self._path = path

    def _call(self, method: str, route: str, token: str = "", body: dict[str, Any] | None = None) -> httpx2.Response:
        headers = {"X-Vault-Token": token} if token else {}
        try:
            return self._http.request(method, f"{self._url}/{route}", headers=headers, json=body)
        except httpx2.HTTPError as exc:
            raise DemoKeysError(f"The demo key store does not answer ({type(exc).__name__}).") from None

    def _must(self, method: str, route: str, token: str = "", body: dict[str, Any] | None = None) -> dict[str, Any]:
        res = self._call(method, route, token, body)
        if res.is_error:
            # The answer of the key store is left out: it may repeat what was sent.
            raise DemoKeysError(f"The demo key store refused {route.split('/', 1)[0]} ({res.status_code}).")
        data: dict[str, Any] = res.json() if res.content else {}
        return data

    def open(self) -> str:
        """Initialises when new, unseals, and returns the app token."""
        secrets = self._secrets()
        if not self._must("GET", "sys/seal-status")["sealed"]:
            pass
        elif self._must("PUT", "sys/unseal", body={"key": secrets["unseal_key"]})["sealed"]:
            raise DemoKeysError("The demo key store stays sealed: the saved unseal key does not fit it.")
        self._wait_until_active()
        if "root_token" in secrets:
            secrets = self._finish_setup(secrets)
        renewed = self._call("POST", "auth/token/renew-self", secrets["app_token"], {})
        if renewed.status_code == 403:
            raise DemoKeysError("The saved token of the demo key store is no longer valid.")
        if renewed.is_error:
            raise DemoKeysError(f"The demo key store did not renew its token ({renewed.status_code}).")
        return secrets["app_token"]

    def _wait_until_active(self) -> None:
        for _ in range(READY_TRIES):
            if self._call("GET", "sys/health").status_code == 200:
                return
            time.sleep(READY_PAUSE)
        raise DemoKeysError("The demo key store was unsealed but did not become ready.")

    def _secrets(self) -> dict[str, str]:
        initialised = bool(self._must("GET", "sys/init")["initialized"])
        saved = self._path.exists()
        if initialised and not saved:
            raise DemoKeysError(f"The demo key store exists but {self._path} is missing: put the file back.")
        if saved and not initialised:
            raise DemoKeysError(
                f"{self._path} exists but the demo key store is empty: its volume was removed. Sealed data cannot be "
                "read again. To start afresh, move that file away and remove the database nexus_demo."
            )
        if saved:
            secrets: dict[str, str] = json.loads(self._path.read_text(encoding="utf-8"))
            return secrets
        # Prove the folder is writable before the keys exist: they are shown only once.
        _save(self._path.with_name("write-test"), {})
        self._path.with_name("write-test").unlink()
        made = self._must("PUT", "sys/init", body={"secret_shares": 1, "secret_threshold": 1})
        secrets = {"unseal_key": made["keys_base64"][0], "root_token": made["root_token"]}
        _save(self._path, secrets)
        return secrets

    def _finish_setup(self, secrets: dict[str, str]) -> dict[str, str]:
        """Transit, the policy and the app token; then the root token is revoked and dropped. Safe to repeat."""
        root = secrets["root_token"]
        if "app_token" not in secrets:
            if "transit/" not in self._must("GET", "sys/mounts", root)["data"]:
                self._must("POST", "sys/mounts/transit", root, {"type": "transit"})
            self._must("PUT", f"sys/policies/acl/{POLICY}", root, {"policy": POLICY_RULES})
            made = self._must(
                "POST",
                "auth/token/create-orphan",
                root,
                {"policies": [POLICY], "no_default_policy": True, "period": RENEWAL_PERIOD},
            )
            secrets = {**secrets, "app_token": made["auth"]["client_token"]}
            _save(self._path, secrets)
        # 403 = already revoked by an interrupted run.
        if (gone := self._call("POST", "auth/token/revoke-self", root)).is_error and gone.status_code != 403:
            raise DemoKeysError(f"The setup token of the demo key store was not revoked ({gone.status_code}).")
        secrets = {k: v for k, v in secrets.items() if k != "root_token"}
        _save(self._path, secrets)
        return secrets
