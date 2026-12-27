# NexusCampus self-hosted install / start / upgrade for Windows (NEX-064). Same steps as install.sh; idempotent.
#   powershell -File deploy/compose/scripts/install.ps1            # empty install
#   powershell -File deploy/compose/scripts/install.ps1 -Seed demo # with the demo institutions and users
param([string]$Seed = "")
# Native tools report on stderr; failures are checked by exit code (PowerShell 5.1 would stop on any stderr line).
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..")
$watch = [System.Diagnostics.Stopwatch]::StartNew()

function Invoke-Dc { & docker compose -f compose.yaml @args; if ($LASTEXITCODE -ne 0) { throw "docker compose $args failed" } }
function New-Secret {
  $bytes = New-Object byte[] 48
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  (([Convert]::ToBase64String($bytes)) -replace '[^A-Za-z0-9]', '').Substring(0, 40)
}
function Set-EnvValue([string]$Key, [string]$Value) {
  $lines = Get-Content .env
  if ($lines -match "^$Key=") { $lines = $lines -replace "^$Key=.*", "$Key=$Value" } else { $lines += "$Key=$Value" }
  [System.IO.File]::WriteAllLines((Join-Path (Get-Location) ".env"), $lines)
}
function Read-Env {
  foreach ($line in Get-Content .env) {
    if ($line -match '^([A-Z][A-Z0-9_]*)=(.*)$') { Set-Item -Path "env:$($Matches[1])" -Value $Matches[2] }
  }
}

# 1. Settings and secrets (.env is git-ignored; secrets are generated once).
if (-not (Test-Path .env)) {
  Copy-Item .env.example .env
  foreach ($line in Get-Content .env) { if ($line -match '^([A-Z][A-Z0-9_]*)=generate$') { Set-EnvValue $Matches[1] (New-Secret) } }
  Write-Output "created deploy/compose/.env with new secrets"
}
# Upgrades may predate the credentials of the storage and of the video server. Keep configured credentials on reruns.
foreach ($key in @("NEXUS_S3_ACCESS_KEY", "NEXUS_S3_SECRET_KEY", "NEXUS_VIDEO_PASSWORD")) {
  if (-not ((Get-Content .env) -match "^${key}=(?!generate$).+$")) { Set-EnvValue $key (New-Secret) }
}
if ($Seed) { Set-EnvValue NEXUS_SEED $Seed }
Read-Env
New-Item -ItemType Directory -Force .secrets | Out-Null

# 2. Images, 3. infrastructure.
Invoke-Dc build migrate web
Invoke-Dc up -d --wait db redis vault keycloak storage

# 4. OpenBao (the key vault, D48): initialise once (never overwriting the key file), unseal, Transit and a Transit-only app token.
function Get-VaultState { (& docker compose -f compose.yaml exec -T vault bao status -format=json 2>$null) -join "" }
if ((Get-VaultState) -notmatch '"initialized":\s*true') {
  if ((Test-Path .secrets/vault-init.json) -and (Get-Item .secrets/vault-init.json).Length -gt 0) {
    throw "Vault reports 'not initialised' but .secrets/vault-init.json exists: refusing to re-initialise."
  }
  $init = (& docker compose -f compose.yaml exec -T vault bao operator init -key-shares=1 -key-threshold=1 -format=json) -join "`n"
  if ($LASTEXITCODE -ne 0) { throw "bao operator init failed" }
  [System.IO.File]::WriteAllText((Join-Path (Get-Location) ".secrets/vault-init.json"), $init)
  Write-Output "Vault initialised: unseal key and root token in deploy/compose/.secrets/vault-init.json - back it up offline"
}
if (-not (Test-Path .secrets/vault-init.json)) { throw "Vault is initialised but .secrets/vault-init.json is missing: restore it from your backup." }
$keys = Get-Content .secrets/vault-init.json -Raw | ConvertFrom-Json
if ((Get-VaultState) -notmatch '"sealed":\s*false') { Invoke-Dc exec -T vault bao operator unseal $keys.unseal_keys_b64[0] | Out-Null }
$rootTok = if ($env:NEXUS_VAULT_ROOT_TOKEN) { $env:NEXUS_VAULT_ROOT_TOKEN } elseif ($keys.PSObject.Properties["root_token"]) { [string]$keys.root_token } else { "" }
$renewed = $false
if ($env:NEXUS_VAULT_TOKEN) {
  & docker compose -f compose.yaml exec -T -e "BAO_TOKEN=$env:NEXUS_VAULT_TOKEN" vault bao token renew 2>$null | Out-Null
  $renewed = ($LASTEXITCODE -eq 0)
}
if (-not $renewed -or $rootTok) {
  if (-not $rootTok) { throw "OpenBao app token expired and root token was revoked: regenerate one with 'bao operator generate-root' and set NEXUS_VAULT_ROOT_TOKEN." }
  function Invoke-RootVault { & docker compose -f compose.yaml exec -T -e "BAO_TOKEN=$rootTok" vault bao @args }
  if (-not ((Invoke-RootVault secrets list) -match '^transit/')) { Invoke-RootVault secrets enable transit | Out-Null }
  # Key custody (NEX-110, V-2): deny transit/export/* explicitly; allow only what encryption, keyed hashes, signing, backup,
  # import/export wrapping, and crypto-shred need.
  $policy = @(
    'path "transit/export/*" { capabilities = ["deny"] }',
    'path "transit/keys/*" { capabilities = ["create", "read", "update", "delete", "list"] }',
    'path "transit/datakey/plaintext/*" { capabilities = ["update"] }',
    'path "transit/encrypt/*" { capabilities = ["update"] }',
    'path "transit/decrypt/*" { capabilities = ["update"] }',
    'path "transit/hmac/*" { capabilities = ["update"] }',
    'path "transit/sign/*" { capabilities = ["update"] }',
    'path "transit/verify/*" { capabilities = ["update"] }',
    'path "auth/token/renew-self" { capabilities = ["update"] }',
    'path "auth/token/lookup-self" { capabilities = ["read"] }'
  ) -join "`n"
  # Passed base64-encoded, not piped: Windows PowerShell adds a byte-order mark to piped text, which OpenBao rejects.
  $policyB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($policy))
  & docker compose -f compose.yaml exec -T -e "BAO_TOKEN=$rootTok" vault sh -c "echo $policyB64 | base64 -d | bao policy write nexus-app -" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "bao policy write failed" }
  if (-not $renewed) {
    $token = (Invoke-RootVault token create -policy=nexus-app -no-default-policy -orphan -period=768h -field=token) -join ""
    Set-EnvValue NEXUS_VAULT_TOKEN $token
    $env:NEXUS_VAULT_TOKEN = $token
  }
  # Revoke the OpenBao root token once setup is complete and strip it from disk (NEX-110).
  & docker compose -f compose.yaml exec -T -e "BAO_TOKEN=$rootTok" vault bao token revoke -self 2>$null | Out-Null
  $slim = @{ unseal_keys_b64 = @($keys.unseal_keys_b64[0]) } | ConvertTo-Json -Compress
  [System.IO.File]::WriteAllText((Join-Path (Get-Location) ".secrets/vault-init.json"), $slim + "`n")
}
# An install made before NEX-913 keeps its old policy: only a root token may change it. The probe key does not exist.
$probe = & docker compose -f compose.yaml exec -T -e "BAO_TOKEN=$env:NEXUS_VAULT_TOKEN" vault sh -c "bao write transit/hmac/nexus-probe input=eA== 2>&1 || true"
if (($probe -join " ") -match 'permission denied') {
  Write-Warning "The app's key rights are from an older release: anonymous surveys and credentials will not work. Run this script once with NEXUS_VAULT_ROOT_TOKEN (README, 'Installs made before NEX-913')."
}

# 5. Forward-only migrations, then nexus-sync-roles and nexus-storage-init in migrate; demo data when asked.
Invoke-Dc run --rm migrate
if ($env:NEXUS_SEED -eq "demo") {
  $demo = @("-e", "NEXUS_ENVIRONMENT=dev", "-e", "NEXUS_KEYCLOAK_ADMIN_PASSWORD", "-e", "NEXUS_DEMO_USER_PASSWORD", "-e", "NEXUS_VAULT_TOKEN")
  Invoke-Dc run --rm @demo migrate nexus-seed
  Invoke-Dc run --rm @demo migrate nexus-keycloak-dev
  Invoke-Dc run --rm @demo migrate nexus-vault-dev
}

# 6. Application.
Invoke-Dc up -d --wait api worker agent web
if ($env:NEXUS_VIDEO_HOST) { Invoke-Dc up -d video } # live view of cameras (M92)
Write-Output ("[timing] compose:up: {0:N2}s" -f $watch.Elapsed.TotalSeconds)
Write-Output "NexusCampus is running at $env:NEXUS_PUBLIC_URL"
