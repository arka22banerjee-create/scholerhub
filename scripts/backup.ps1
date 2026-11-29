param(
  [string]$OutDir = ("backups\" + (Get-Date -Format "yyyyMMdd_HHmmss")),
  [string]$ComposeFile = "docker-compose.prod.yml",
  [string]$EnvFile = ".env.prod",
  [string]$ProjectName = "",
  [string]$PostgresUser = "scholar",
  [string]$PostgresDb = "scholarhub"
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$composeArgs = @("-f", $ComposeFile)
if (Test-Path $EnvFile) { $composeArgs += @("--env-file", $EnvFile) }
if ($ProjectName) { $composeArgs += @("-p", $ProjectName) }

$dbOut = Join-Path $OutDir "db.sql"
Write-Host "Backing up PostgreSQL database '$PostgresDb' to $dbOut ..."
$composeStr = ($composeArgs | ForEach-Object { if ($_ -match '\s') { "`"$_`"" } else { $_ } }) -join ' '
cmd /c "docker compose $composeStr exec -T postgres pg_dump -U $PostgresUser -d $PostgresDb --no-owner --no-privileges > `"$dbOut`""
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }

$storageOut = Join-Path $OutDir "storage.tar.gz"
$services = (& docker compose @composeArgs config --services)
if ($services -contains "api") {
  $apiId = (& docker compose @composeArgs ps -q api)
} else {
  $apiId = $null
}
if ($apiId) {
  Write-Host "Backing up uploaded files from api:/app/storage to $storageOut ..."
  cmd /c "docker compose $composeStr exec -T api tar -czf - -C /app/storage . > `"$storageOut`""
  if ($LASTEXITCODE -ne 0) { throw "storage tar failed with exit code $LASTEXITCODE" }
} elseif (Test-Path "apps\api\storage") {
  Write-Host "Backing up local apps/api/storage to $storageOut ..."
  tar -czf $storageOut -C apps\api\storage .
  if ($LASTEXITCODE -ne 0) { throw "local storage tar failed with exit code $LASTEXITCODE" }
}

Write-Host "Backup written to $OutDir"
