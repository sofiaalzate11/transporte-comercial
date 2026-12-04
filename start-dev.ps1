# Script para preparar entorno (.env sin BOM, dependencias, Prisma, BD y puerto 3000) e iniciar Backend + Mobile
$ErrorActionPreference = "Stop"

$frontDir = $PSScriptRoot
$backDir = [System.IO.Path]::GetFullPath((Join-Path $frontDir "..\Transporte-Comercial-BACK"))
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  Transporte Colombia - Preparacion y Arranque Local" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

if (-not (Test-Path -LiteralPath $backDir)) {
  Write-Host "Error: No se encontro la carpeta del backend en: $backDir" -ForegroundColor Red
  exit 1
}

# 1. Asegurar .env en backend en UTF-8 sin BOM con DATABASE_URL y DIRECT_URL
$envFile = Join-Path $backDir ".env"
$envExample = Join-Path $backDir ".env.example"

if (-not (Test-Path -LiteralPath $envFile)) {
  if (Test-Path -LiteralPath $envExample) {
    $exampleContent = [System.IO.File]::ReadAllText($envExample)
    [System.IO.File]::WriteAllText($envFile, $exampleContent.TrimStart([char]0xFEFF), $utf8NoBom)
    Write-Host "[Backend] Archivo .env creado desde .env.example (UTF-8 sin BOM)" -ForegroundColor Green
  } else {
    $defaultEnv = @(
      'PORT=3000',
      'DATABASE_URL="postgresql://postgres:postgrespassword@localhost:5432/transporte_colombia?schema=public"',
      'DIRECT_URL="postgresql://postgres:postgrespassword@localhost:5432/transporte_colombia?schema=public"',
      'JWT_SECRET=claveSecretaTransporteColombia2026'
    ) -join "`r`n"
    [System.IO.File]::WriteAllText($envFile, $defaultEnv + "`r`n", $utf8NoBom)
    Write-Host "[Backend] Archivo .env creado con valores locales por defecto" -ForegroundColor Green
  }
} else {
  $rawText = [System.IO.File]::ReadAllText($envFile)
  $hadBom = $rawText.Length -gt 0 -and $rawText[0] -eq [char]0xFEFF
  $cleanText = $rawText.TrimStart([char]0xFEFF)
  $envLines = $cleanText -split "\r?\n"
  $envMap = @{}
  foreach ($line in $envLines) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$') {
      $val = $Matches[2].Trim().Trim('"').Trim("'")
      $envMap[$Matches[1]] = $val
    }
  }

  $hasDbUrl = $envMap.ContainsKey("DATABASE_URL") -and -not [string]::IsNullOrWhiteSpace($envMap["DATABASE_URL"])
  $hasDirectUrl = $envMap.ContainsKey("DIRECT_URL") -and -not [string]::IsNullOrWhiteSpace($envMap["DIRECT_URL"])

  if (-not $hasDbUrl -or -not $hasDirectUrl -or $hadBom) {
    $dbHost = if ($envMap["DB_HOST"]) { $envMap["DB_HOST"] } else { "localhost" }
    $dbPort = if ($envMap["DB_PORT"]) { $envMap["DB_PORT"] } else { "5432" }
    $dbUser = if ($envMap["DB_USER"]) { $envMap["DB_USER"] } else { "postgres" }
    $dbPass = if ($envMap["DB_PASSWORD"]) { $envMap["DB_PASSWORD"] } else { "postgrespassword" }
    $dbName = if ($envMap["DB_NAME"]) { $envMap["DB_NAME"] } else { "transporte_colombia" }
    $builtUrl = "postgresql://${dbUser}:${dbPass}@${dbHost}:${dbPort}/${dbName}?schema=public"

    $outText = $cleanText.TrimEnd()
    if (-not $hasDbUrl) { $outText += "`r`nDATABASE_URL=`"$builtUrl`"" }
    if (-not $hasDirectUrl) {
      $directTarget = if ($hasDbUrl -and $envMap["DATABASE_URL"] -notmatch "pgbouncer=true") { $envMap["DATABASE_URL"] } else { $builtUrl }
      $outText += "`r`nDIRECT_URL=`"$directTarget`""
    }
    [System.IO.File]::WriteAllText($envFile, $outText + "`r`n", $utf8NoBom)
    Write-Host "[Backend] Archivo .env normalizado (UTF-8 sin BOM, DATABASE_URL y DIRECT_URL)" -ForegroundColor Yellow
  }
}

# 2. Liberar puerto 3000 si existe un backend previo ejecutandose
$existingPort = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($existingPort) {
  $pids = $existingPort | Select-Object -ExpandProperty OwningProcess -Unique
  foreach ($procId in $pids) {
    try {
      Stop-Process -Id $procId -Force -ErrorAction Stop
      Write-Host "[Backend] Puerto 3000 liberado (PID $procId detenido)" -ForegroundColor Yellow
    } catch {
      Write-Host "[Backend] Aviso: No se pudo detener PID $procId en puerto 3000" -ForegroundColor Red
    }
  }
}

# 3. Preparar comandos seguros con rutas con espacios
$escapedBack = $backDir.Replace("'", "''")
$escapedFront = $frontDir.Replace("'", "''")

$backCommand = @"
Set-Location -LiteralPath '$escapedBack'
Write-Host '--- Preparando Backend NestJS + Prisma ---' -ForegroundColor Yellow
if (-not (Test-Path -LiteralPath 'node_modules') -or -not (Test-Path -LiteralPath 'node_modules\@prisma\client')) {
  Write-Host '[Backend] Instalando dependencias npm...' -ForegroundColor Cyan
  npm install
}
Write-Host '[Backend] Generando cliente Prisma...' -ForegroundColor Cyan
npx prisma generate
Write-Host '[Backend] Sincronizando esquema de base de datos...' -ForegroundColor Cyan
npx prisma db push
if (`$LASTEXITCODE -ne 0) {
  Write-Host '[Backend] Aviso: No se pudo sincronizar tablas (verifica PostgreSQL en puerto 5432 o tu .env).' -ForegroundColor Red
}
Write-Host '[Backend] Iniciando servidor NestJS en puerto 3000...' -ForegroundColor Green
npm run start:dev
"@

$frontCommand = @"
Set-Location -LiteralPath '$escapedFront'
Write-Host '--- Preparando Frontend Expo ---' -ForegroundColor Green
if (-not (Test-Path -LiteralPath 'node_modules')) {
  Write-Host '[Mobile] Instalando dependencias npm...' -ForegroundColor Cyan
  npm install
}
Write-Host '[Mobile] Iniciando Expo Go...' -ForegroundColor Green
npx expo start --go
"@

Start-Process powershell -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $backCommand
Start-Process powershell -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $frontCommand

Write-Host "Backend y Mobile iniciados en ventanas dedicadas." -ForegroundColor Green
