# Sobe o anime-desk local e expõe na internet com um quick tunnel da Cloudflare.
# Uso:  powershell -ExecutionPolicy Bypass -File deploy\cloudflare-tunnel.ps1
# A URL https://....trycloudflare.com aparece no terminal e muda a cada execução.

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Find-Cloudflared {
  $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }

  $candidates = @(
    "$env:ProgramFiles\cloudflared\cloudflared.exe",
    "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe",
    "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe"
  )
  foreach ($path in $candidates) {
    if (Test-Path $path) { return $path }
  }
  return $null
}

$cloudflared = Find-Cloudflared
if (-not $cloudflared) {
  Write-Host 'cloudflared nao encontrado. Instale com:' -ForegroundColor Yellow
  Write-Host '  winget install --id Cloudflare.cloudflared -e'
  exit 1
}

function Test-Site {
  try {
    $res = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 http://localhost:3000/api/health
    return $res.StatusCode -eq 200
  } catch {
    return $false
  }
}

if (-not (Test-Site)) {
  Write-Host 'Iniciando o servidor na porta 3000...' -ForegroundColor Cyan
  Start-Process powershell -WindowStyle Minimized -ArgumentList @(
    '-NoExit',
    '-Command',
    "Set-Location '$root'; npm start"
  )

  $ready = $false
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Site) { $ready = $true; break }
  }

  if (-not $ready) {
    Write-Host 'O servidor nao respondeu em http://localhost:3000.' -ForegroundColor Red
    Write-Host 'Rode "npm start" manualmente e tente de novo.'
    exit 1
  }
}

Write-Host 'Abrindo tunel publico. Copie a URL https://....trycloudflare.com que aparecer abaixo.' -ForegroundColor Cyan
Write-Host 'Mantenha esta janela aberta enquanto quiser o site no ar.' -ForegroundColor DarkGray

& $cloudflared tunnel --url http://localhost:3000 --no-autoupdate
