$ErrorActionPreference = "Stop"

$skillRoot = Resolve-Path (Join-Path $PSScriptRoot "..")

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "Node.js 18+ is required for mimo-claw-send."
}

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw "npm is required for mimo-claw-send."
}

Push-Location $skillRoot
try {
    if (-not (Test-Path "package.json")) {
        throw "package.json is missing from the skill root."
    }

    if (Test-Path "node_modules\\playwright-core\\package.json") {
        $version = (Get-Content "node_modules\\playwright-core\\package.json" -Raw | ConvertFrom-Json).version
        Write-Output "playwright-core already installed: $version"
    } else {
        npm install --no-fund --no-audit
    }
} finally {
    Pop-Location
}
