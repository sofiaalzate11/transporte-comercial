# Script robusto para preparar entorno (.env sin BOM, PostgreSQL, dependencias, Prisma y puerto 3000) e iniciar Backend + Mobile
$ErrorActionPreference = "Stop"

$frontDir = $PSScriptRoot
$backDir = [System.IO.Path]::GetFullPath((Join-Path $frontDir "..\Transporte-Comercial-BACK"))
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  Transporte Colombia - Preparacion y Arranque Local" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Error: Node.js no esta instalado. Instala Node.js 20+ LTS desde https://nodejs.org" -ForegroundColor Red
  exit 1
}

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

# 2. Verificar servicio local de PostgreSQL si apunta a localhost:5432
$envTextNow = [System.IO.File]::ReadAllText($envFile)
if ($envTextNow -match 'DATABASE_URL\s*=\s*"?postgresql://[^"\r\n]*@(localhost|127\.0\.0\.1):5432') {
  $pgPort = Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue
  if (-not $pgPort) {
    $pgSvc = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($pgSvc -and $pgSvc.Status -ne "Running") {
      try {
        Start-Service -Name $pgSvc.Name -ErrorAction Stop
        Write-Host "[PostgreSQL] Servicio $($pgSvc.Name) iniciado automaticamente" -ForegroundColor Green
      } catch {
        Write-Host "[PostgreSQL] Aviso: Inicia el servicio $($pgSvc.Name) como administrador o abre Docker Desktop." -ForegroundColor Yellow
      }
    } else {
      Write-Host "[PostgreSQL] Aviso: No hay PostgreSQL escuchando en puerto 5432. Instala PostgreSQL 15/16/17 o configura Supabase en .env." -ForegroundColor Yellow
    }
  }
}

# 3. Liberar puerto 3000 si existe un backend previo ejecutandose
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

# 4. Construir scripts codificados en Base64 (100% inmune a espacios en rutas y comillas en Windows)
$escapedBack = $backDir.Replace("'", "''")
$escapedFront = $frontDir.Replace("'", "''")

$backCommand = @"
`$ErrorActionPreference = 'Continue'
Set-Location -LiteralPath '$escapedBack'
Write-Host '--- Preparando Backend NestJS + Prisma ---' -ForegroundColor Yellow
if (-not (Test-Path -LiteralPath 'node_modules') -or -not (Test-Path -LiteralPath 'node_modules\@prisma\client')) {
  Write-Host '[Backend] Instalando dependencias npm...' -ForegroundColor Cyan
  npm install
}
Write-Host '[Backend] Generando cliente Prisma...' -ForegroundColor Cyan
npx prisma generate

Write-Host '[Backend] Verificando esquema de base de datos sin preguntas interactivas...' -ForegroundColor Cyan
'SELECT 1 FROM "public"."usuarios" LIMIT 1;' | npx prisma db execute --schema prisma/schema.prisma --stdin 2>`$null | Out-Null
if (`$LASTEXITCODE -ne 0) {
  Write-Host '[Backend] Base nueva detectada. Aplicando migraciones Prisma...' -ForegroundColor Cyan
  npx prisma migrate deploy
  if (`$LASTEXITCODE -ne 0) {
    Write-Host '[Backend] Aviso: No se pudieron aplicar migraciones (verifica PostgreSQL en 5432, credenciales o BD transporte_colombia).' -ForegroundColor Red
  }
} else {
  `$alignSql = @'
DO `$`$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='usuarios' AND column_name='creado_en')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='usuarios' AND column_name='creadoEn') THEN
    ALTER TABLE "public"."usuarios" RENAME COLUMN "creado_en" TO "creadoEn";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='incidentes_viales_tipoevento_enum')
     AND NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='incidentes_viales_tipoEvento_enum') THEN
    ALTER TYPE "public"."incidentes_viales_tipoevento_enum" RENAME TO "incidentes_viales_tipoEvento_enum";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='rutas_auditoria_estadoanterior_enum')
     AND NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='rutas_auditoria_estadoAnterior_enum') THEN
    ALTER TYPE "public"."rutas_auditoria_estadoanterior_enum" RENAME TO "rutas_auditoria_estadoAnterior_enum";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='rutas_auditoria_estadonuevo_enum')
     AND NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='rutas_auditoria_estadoNuevo_enum') THEN
    ALTER TYPE "public"."rutas_auditoria_estadonuevo_enum" RENAME TO "rutas_auditoria_estadoNuevo_enum";
  END IF;
END `$`$;
'@
  `$alignSql | npx prisma db execute --schema prisma/schema.prisma --stdin 2>`$null | Out-Null

  'SELECT 1 FROM "public"."_prisma_migrations" LIMIT 1;' | npx prisma db execute --schema prisma/schema.prisma --stdin 2>`$null | Out-Null
  if (`$LASTEXITCODE -eq 0) {
    Write-Host '[Backend] Aplicando migraciones pendientes de Prisma...' -ForegroundColor Cyan
    npx prisma migrate deploy
  } else {
    Write-Host '[Backend] Base de datos existente alineada con Prisma sin perdida de datos.' -ForegroundColor Green
  }
}

Write-Host '[Backend] Iniciando servidor NestJS en puerto 3000...' -ForegroundColor Green
npm run start:dev
"@

$frontCommand = @"
`$ErrorActionPreference = 'Continue'
Set-Location -LiteralPath '$escapedFront'
Write-Host '--- Preparando Frontend Expo ---' -ForegroundColor Green
if (-not (Test-Path -LiteralPath 'node_modules')) {
  Write-Host '[Mobile] Instalando dependencias npm...' -ForegroundColor Cyan
  npm install
}
Write-Host '[Mobile] Iniciando Expo Go...' -ForegroundColor Green
npx expo start --go
"@

$backEncoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($backCommand))
$frontEncoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($frontCommand))

Start-Process powershell -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-EncodedCommand", $backEncoded
Start-Process powershell -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-EncodedCommand", $frontEncoded

Write-Host "Backend y Mobile iniciados en ventanas dedicadas." -ForegroundColor Green
