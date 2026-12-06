param(
    [switch]$WithN8n,
    [switch]$OpenBrowser,
    [int]$BackendPort = 8000,
    [int]$FrontendPort = 5173
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Ensure-NoProxyLoopback {
    $parts = @()
    if ($env:NO_PROXY) {
        $parts = $env:NO_PROXY.Split(",") | ForEach-Object { $_.Trim() } | Where-Object { $_ }
    }
    foreach ($loopHost in @("127.0.0.1", "localhost")) {
        if ($parts -notcontains $loopHost) { $parts += $loopHost }
    }
    $env:NO_PROXY = ($parts -join ",")
}

Ensure-NoProxyLoopback

Write-Host "[Kinodoc] Starting PostgreSQL..." -ForegroundColor Cyan
docker compose up -d postgres | Out-Null
if ($WithN8n) {
    Write-Host "[Kinodoc] Starting optional n8n + Mailpit containers..." -ForegroundColor Cyan
    docker compose up -d n8n mailpit | Out-Null
}

$ready = $false
for ($i = 0; $i -lt 30; $i++) {
    docker exec kinodoc-postgres pg_isready -U kinodoc -d kinodoc *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $ready) {
    throw "PostgreSQL container 'kinodoc-postgres' did not become ready in time."
}

$backendDir = Join-Path $PSScriptRoot "backend"
$frontendDir = Join-Path $PSScriptRoot "frontend"
$venvPython = Join-Path $backendDir ".venv\Scripts\python.exe"
$venvAlembic = Join-Path $backendDir ".venv\Scripts\alembic.exe"
$venvUvicorn = Join-Path $backendDir ".venv\Scripts\uvicorn.exe"

if (-not (Test-Path $venvPython)) {
    Write-Host "[Kinodoc] Creating backend virtual environment..." -ForegroundColor Cyan
    Push-Location $backendDir
    try {
        uv venv .venv
        uv pip install --python $venvPython -e .
    } finally {
        Pop-Location
    }
}

if (-not (Test-Path (Join-Path $frontendDir "node_modules"))) {
    Write-Host "[Kinodoc] Installing frontend dependencies..." -ForegroundColor Cyan
    Push-Location $frontendDir
    try {
        npm.cmd install
    } finally {
        Pop-Location
    }
}

Write-Host "[Kinodoc] Applying migrations and seeding demo data..." -ForegroundColor Cyan
Push-Location $backendDir
try {
    & $venvAlembic upgrade head
    if ($LASTEXITCODE -ne 0) { throw "Alembic migration failed." }
    & $venvPython -m app.db.seed
    if ($LASTEXITCODE -ne 0) { throw "Database seed failed." }
} finally {
    Pop-Location
}

$backendProc = $null
$frontendProc = $null

try {
    Write-Host "[Kinodoc] Launching FastAPI backend on http://127.0.0.1:$BackendPort ..." -ForegroundColor Green
    $backendProc = Start-Process -FilePath $venvUvicorn `
        -ArgumentList "app.main:app", "--host", "127.0.0.1", "--port", "$BackendPort" `
        -WorkingDirectory $backendDir -NoNewWindow -PassThru

    Write-Host "[Kinodoc] Launching Vite frontend on http://127.0.0.1:$FrontendPort ..." -ForegroundColor Green
    $frontendProc = Start-Process -FilePath "npm.cmd" `
        -ArgumentList "run", "dev", "--", "--host", "127.0.0.1", "--port", "$FrontendPort" `
        -WorkingDirectory $frontendDir -NoNewWindow -PassThru

    Write-Host ""
    Write-Host "Kinodoc is running:" -ForegroundColor White
    Write-Host "  Frontend : http://127.0.0.1:$FrontendPort"
    Write-Host "  API Docs : http://127.0.0.1:$BackendPort/docs"
    if ($WithN8n) {
        Write-Host "  n8n UI   : http://127.0.0.1:5678"
        Write-Host "  Mailpit  : http://127.0.0.1:8025"
    }
    Write-Host "  Demo Citizen : asha.demo@demo.kinodoc.in / DemoCitizen@123"
    Write-Host "  Demo Officer : officer.demo@demo.kinodoc.in / DemoOfficer@123"
    Write-Host "Press Ctrl+C to stop both servers." -ForegroundColor Yellow

    if ($OpenBrowser) {
        Start-Sleep -Seconds 2
        Start-Process "http://127.0.0.1:$FrontendPort"
    }

    while (-not $backendProc.HasExited -and -not $frontendProc.HasExited) {
        Start-Sleep -Seconds 1
    }
} finally {
    Write-Host "`n[Kinodoc] Stopping backend and frontend processes..." -ForegroundColor Yellow
    foreach ($proc in @($frontendProc, $backendProc)) {
        if ($proc -and -not $proc.HasExited) {
            cmd /c "taskkill /PID $($proc.Id) /T /F" *> $null
        }
    }
}
