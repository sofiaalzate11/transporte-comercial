# Script para preparar entorno (.env, dependencias, Prisma y BD) e iniciar Backend + Mobile
$ErrorActionPreference = "Stop"

$frontDir = $PSScriptRoot
$backDir = [System.IO.Path]::GetFullPath((Join-Path $frontDir "..\Transporte-Comercial-BACK"))

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  Transporte Colombia - Preparacion y Arranque Local" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

if (-not (Test-Path -LiteralPath $backDir)) {
  Write-Host "Error: No se encontro la carpeta del backend en: $backDir" -ForegroundColor Red
  exit 1
}

# 1. Asegurar .env en backend con DATABASE_URL y DIRECT_URL (compatible con .env antiguos DB_*)
$envFile = Join-Path $backDir ".env"
$envExample = Join-Path $backDir ".env.example"

if (-not (Test-Path -LiteralPath $envFile)) {
  if (Test-Path -LiteralPath $envExample) {
    Copy-Item -LiteralPath $envExample -Destination $envFile
    Write-Host "[Backend] Archivo .env creado desde .env.example" -ForegroundColor Green
  } else {
    @(
      'PORT=3000',
      'DATABASE_URL="postgresql://postgres:postgrespassword@localhost:5432/transporte_colombia?schema=public"',
      'DIRECT_URL="postgresql://postgres:postgrespassword@localhost:5432/transporte_colombia?schema=public"',
      'JWT_SECRET=claveSecretaTransporteColombia2026'
    ) | Set-Content -LiteralPath $envFile -Encoding UTF8
    Write-Host "[Backend] Archivo .env creado con valores locales por defecto" -ForegroundColor Green
  }
} else {
  $envLines = Get-Content -LiteralPath $envFile
  $envMap = @{}
  foreach ($line in $envLines) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$') {
      $val = $Matches[2].Trim().Trim('"').Trim("'")
      $envMap[$Matches[1]] = $val
    }
  }

  $hasDbUrl = $envMap.ContainsKey("DATABASE_URL") -and -not [string]::IsNullOrWhiteSpace($envMap["DATABASE_URL"])
  $hasDirectUrl = $envMap.ContainsKey("DIRECT_URL") -and -not [string]::IsNullOrWhiteSpace($envMap["DIRECT_URL"])

  if (-not $hasDbUrl -or -not $hasDirectUrl) {
    $dbHost = if ($envMap["DB_HOST"]) { $envMap["DB_HOST"] } else { "localhost" }
    $dbPort = if ($envMap["DB_PORT"]) { $envMap["DB_PORT"] } else { "5432" }
    $dbUser = if ($envMap["DB_USER"]) { $envMap["DB_USER"] } else { "postgres" }
    $dbPass = if ($envMap["DB_PASSWORD"]) { $envMap["DB_PASSWORD"] } else { "postgrespassword" }
    $dbName = if ($envMap["DB_NAME"]) { $envMap["DB_NAME"] } else { "transporte_colombia" }
    $builtUrl = "postgresql://${dbUser}:${dbPass}@${dbHost}:${dbPort}/${dbName}?schema=public"

    $toAppend = @()
    if (-not $hasDbUrl) { $toAppend += "DATABASE_URL=`"$builtUrl`"" }
    if (-not $hasDirectUrl) {
      $directTarget = if ($hasDbUrl -and $envMap["DATABASE_URL"] -notmatch "pgbouncer=true") { $envMap["DATABASE_URL"] } else { $builtUrl }
      $toAppend += "DIRECT_URL=`"$directTarget`""
    }
    Add-Content -LiteralPath $envFile -Value $toAppend -Encoding UTF8
    Write-Host "[Backend] Se agregaron DATABASE_URL y DIRECT_URL al archivo .env existente" -ForegroundColor Yellow
  }
}

# 2. Preparar comandos seguros con rutas con espacios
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
