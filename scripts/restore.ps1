param(
  [Parameter(Mandatory=$true)][string]$BackupDir,
  [string]$TargetDb = "scholarhub",
  [string]$ComposeFile = "docker-compose.prod.yml",
  [string]$EnvFile = ".env.prod",
  [string]$ProjectName = "",
  [string]$PostgresUser = "scholar",
  [string]$RestoreStorageDir = ""
)

$ErrorActionPreference = "Stop"
$dbSql = Join-Path $BackupDir "db.sql"
if (-not (Test-Path $dbSql)) {
  throw "Missing backup SQL file: $dbSql"
}

$composeArgs = @("-f", $ComposeFile)
if (Test-Path $EnvFile) { $composeArgs += @("--env-file", $EnvFile) }
if ($ProjectName) { $composeArgs += @("-p", $ProjectName) }
$composeStr = ($composeArgs | ForEach-Object { if ($_ -match '\s') { "`"$_`"" } else { $_ } }) -join ' '

Write-Host "Restoring PostgreSQL backup into database '$TargetDb' ..."
cmd /c "docker compose $composeStr exec -T postgres psql -v ON_ERROR_STOP=1 -U $PostgresUser -d $TargetDb < `"$dbSql`""
if ($LASTEXITCODE -ne 0) { throw "psql restore failed with exit code $LASTEXITCODE" }

$storageTar = Join-Path $BackupDir "storage.tar.gz"
if (Test-Path $storageTar) {
  if ($RestoreStorageDir) {
    New-Item -ItemType Directory -Force -Path $RestoreStorageDir | Out-Null
    tar -xzf $storageTar -C $RestoreStorageDir
    if ($LASTEXITCODE -ne 0) { throw "local storage extract failed with exit code $LASTEXITCODE" }
    Write-Host "Restored uploaded files to $RestoreStorageDir"
  } else {
    $services = (& docker compose @composeArgs config --services)
    $apiId = if ($services -contains "api") { (& docker compose @composeArgs ps -q api) } else { $null }
    if ($apiId) {
      cmd /c "docker compose $composeStr exec -T api tar -xzf - -C /app/storage < `"$storageTar`""
      if ($LASTEXITCODE -ne 0) { throw "container storage extract failed with exit code $LASTEXITCODE" }
      Write-Host "Restored uploaded files to api:/app/storage"
    }
  }
}

Write-Host "Restore completed from $BackupDir"
