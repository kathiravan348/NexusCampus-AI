# NexusCampus — self-hosted Kubernetes Helm chart

Installs the NexusCampus product stack on Kubernetes (DM-9, D48): `api`, `worker`, `web`, forward-only `migrate` hook
Job, and switchable `db` (PostgreSQL 16 + pgvector), `valkey`, `openbao`, and `keycloak`. Object storage is always
external (the chart ships no storage server, D137). No external chart dependencies are downloaded from the internet;
every third-party image is pinned by SHA-256 digest.

## Prerequisites

- Kubernetes 1.28+ with a CNI that enforces `NetworkPolicy` (e.g. Cilium, Calico) and a default `StorageClass` when
  using built-in StatefulSets.
- Helm 3.14+ / 4.x.
- An S3-compatible object store (with a private bucket, or credentials allowed to create it).
- Pre-created Kubernetes Secrets (never put secret values in `values.yaml` — `values.schema.json` rejects them).

## 1. Create Secrets

```bash
kubectl create namespace nexuscampus

kubectl -n nexuscampus create secret generic nexuscampus-app-secrets \
  --from-literal=NEXUS_DB_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=NEXUS_APP_DB_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=NEXUS_OIDC_CLIENT_SECRET="$(openssl rand -hex 24)" \
  --from-literal=NEXUS_GRANT_SIGNING_KEY="$(openssl rand -hex 32)" \
  --from-literal=NEXUS_VAULT_TOKEN="" \
  --from-literal=NEXUS_S3_ACCESS_KEY="<s3-access-key>" \
  --from-literal=NEXUS_S3_SECRET_KEY="<s3-secret-key>" \
  --from-literal=NEXUS_ANTHROPIC_API_KEY="" \
  --from-literal=NEXUS_CONTROL_AGENT_TOKEN=""

kubectl -n nexuscampus create secret generic nexuscampus-db-secrets \
  --from-literal=POSTGRES_PASSWORD="<same NEXUS_DB_PASSWORD>" \
  --from-literal=KEYCLOAK_DB_PASSWORD="$(openssl rand -hex 24)"

kubectl -n nexuscampus create secret generic nexuscampus-keycloak-secrets \
  --from-literal=KC_BOOTSTRAP_ADMIN_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=KEYCLOAK_DB_PASSWORD="<same KEYCLOAK_DB_PASSWORD>" \
  --from-literal=NEXUS_OIDC_CLIENT_SECRET="<same NEXUS_OIDC_CLIENT_SECRET>"
```

If enabling Ingress (`ingress.enabled=true`), also create the TLS Secret named in `ingress.tlsSecretName`.

**A school's own website name (M78):** point the name's DNS at your ingress, create a TLS Secret for it and add
`{ host, tlsSecretName }` to `ingress.siteHosts`. These names lead only to the website port (8081), never to the app. The
name works after `nexus-website names` has found its DNS record.

## 2. Install & upgrade

```bash
helm upgrade --install nexuscampus deploy/helm/nexuscampus \
  --namespace nexuscampus \
  --set publicUrl=https://campus.example.org \
  --set keycloakPublicUrl=https://login.example.org \
  --set storage.endpointUrl=https://s3.example.org \
  --set storage.bucket=nexus-files \
  --set storage.region=us-east-1
```

For production, pin released `images.api` and `images.web` digests (`registry/nexuscampus-api@sha256:…`). Every
install and upgrade runs the `migrate` pre-install / pre-upgrade Job (`alembic upgrade head`, forward-only, then
`nexus-sync-roles` gives the built-in roles of every institution the rights of this release, then `nexus-storage-init`
ensures the private bucket exists).

## 3. Initialise & unseal OpenBao (first install)

When `openbao.enabled=true`, OpenBao starts sealed (same as `deploy/compose/`):

```bash
kubectl -n nexuscampus exec -it nexuscampus-openbao-0 -- bao operator init -key-shares=1 -key-threshold=1
# Store the unseal key and root token offline immediately!
kubectl -n nexuscampus exec -it nexuscampus-openbao-0 -- bao operator unseal
```

Enable the `transit` engine, create a least-privilege token (denying `transit/export/*`, as the `nexus-app` policy in
`deploy/compose/scripts/install.sh`), store it in `nexuscampus-app-secrets` (`NEXUS_VAULT_TOKEN`), and restart `api`
and `worker`. Then revoke the root token (`bao token revoke -self` with it) and keep only the unseal key; when an
operator needs root again, create a new one with `bao operator generate-root` and the unseal key (as Compose). For HA clusters, configure KMS
auto-unseal or switch `openbao.enabled=false` and point `openbao.external.url` at your existing OpenBao/Vault.

## 4. Using external / managed services

Set `<service>.enabled=false` and configure `<service>.external.*` for any combination of PostgreSQL (`db`), Valkey
(`valkey`), OpenBao (`openbao`), and Keycloak (`keycloak`).

## 5. Object storage (external S3-compatible store)

The chart ships no storage server (D137): bring any S3-compatible store (e.g. AWS S3, Cloudflare R2, Ceph RGW, Garage,
or self-hosted SeaweedFS) and configure `storage.endpointUrl` (`https://`, or `http://` on loopback only),
`storage.bucket`, and `storage.region`. Put `NEXUS_S3_ACCESS_KEY` and `NEXUS_S3_SECRET_KEY` only in
`secrets.appExistingSecret` (`nexuscampus-app-secrets`).

- **Keep the bucket private:** never allow public read or write on the bucket. The API authorizes every access and
  issues short-lived signed `POST` upload policies and signed `GET` fetch links (D126). The `migrate` Job runs
  `nexus-storage-init` after migrations to create the bucket if missing.
- **Browser access — option A (CORS, different origin):** leave `storage.publicUrl` empty (uses `storage.endpointUrl`)
  or set it to the store's browser-facing URL, and allow your campus origin (`publicUrl`) for `POST` and `GET` in the
  bucket's CORS rules.
- **Browser access — option B (same origin via ingress, the Compose way; stores that serve path-style requests on any
  `Host`, such as SeaweedFS — not AWS S3):** set `storage.publicUrl` to the campus address (`publicUrl`) and route `/<bucket>/` (for example `/nexus-files/`) to the store at your ingress or reverse
  proxy with the `Host` header kept unchanged so SigV4 signatures match, the path passed unchanged, request buffering
  off, body size allowed up to the largest upload (`2100m`), `Cookie` stripped, and `Cache-Control: no-store`,
  `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` on responses.
- **NetworkPolicy (default on):** the chart's default-deny policy blocks the store, and it opens no outbound `443` on
  its own (only for Control). Before `helm install` or the upgrade that adds storage, apply a policy that lets `api`,
  `worker` and `migrate` reach your store's address and port; without it the `migrate` Job fails at
  `nexus-storage-init` and the install stops. Narrow `to` to your store:

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: nexuscampus-object-store
  namespace: nexuscampus
spec:
  podSelector:
    matchLabels:
      app.kubernetes.io/instance: nexuscampus   # the Helm release name
    matchExpressions:
      - key: app.kubernetes.io/component
        operator: In
        values: [api, worker, migrate]
  policyTypes: [Egress]
  egress:
    - to:
        - ipBlock:
            cidr: 10.20.0.0/24   # your object store's address range
      ports:
        - protocol: TCP
          port: 443              # your store's port (storage.endpointUrl)
```

- **Upgrading an install from before Stage 4:** add `NEXUS_S3_ACCESS_KEY` and `NEXUS_S3_SECRET_KEY` to the app Secret
  and set `storage.*` first; the `api`, `worker` and `migrate` pods do not start without the two keys.

## 6. Map data (optional)

Put `region.pmtiles` (see "Map data" in the [Compose README](../../compose/README.md)) at the root of a
PersistentVolumeClaim in the release namespace and set `web.mapsClaim` to its name. The `web` pods mount it read-only,
so with more than one replica the claim must allow reading from several nodes. Leave it empty for no map.

## Security defaults

- Every pod runs non-root with `seccompProfile.type: RuntimeDefault`, `automountServiceAccountToken: false`,
  `allowPrivilegeEscalation: false`, `capabilities.drop: ["ALL"]`, explicit CPU/memory requests and limits, no
  `hostPath`, and no `hostNetwork`.
- `readOnlyRootFilesystem: true` on `api`, `worker`, `migrate`, `web`, `db`, `valkey`, and `openbao` (matching
  `deploy/control/compose.yaml`; Keycloak keeps writable cache).
- Default-deny `NetworkPolicy` allows only `web → api`, `api/worker/migrate → db/valkey/openbao/keycloak`,
  `keycloak → db`, DNS, and (only when `control.url` is set and `control.airGapped: false`) outbound HTTPS (`443`) for
  the `agent` job.
- `cameraNetworks: ["192.168.10.0/24"]` lets the `worker`, and nothing else, reach the recorders of the school (M92,
  D348). Empty by default: no recorder is contacted. Never name a network of the cluster.
- `video.enabled: true` adds MediaMTX for the live view of cameras (M92, D350): off by default, keeps nothing, no access to
  the database or OpenBao. Set `video.host` to the private address of a node on the school network, open `video.port`
  (UDP, 30189) there for the school network only, and add a long random `NEXUS_VIDEO_PASSWORD` to
  `nexuscampus-app-secrets`: an empty one would let any password in. The API may then reach `cameraNetworks` too.
- With `control.url` set and not air-gapped, a `CronJob` (`agent.schedule`, every six hours) sends the launch progress of
  the institutions on this cell to Nexus Control: counts and days only, never names (D326).
