$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$busy = Get-Process -Name cloudmusic, chromatic-launcher -ErrorAction SilentlyContinue
if ($busy) {
  Write-Host '[chromatic] Stopping running CloudMusic / launcher to replace injected DLL...'
  Stop-Process -Name chromatic-launcher, cloudmusic -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 800
}

Write-Host '[chromatic] Configuring xmake (MSVC / releasedbg)...'
xmake config --toolchain=msvc --mode=releasedbg --yes
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[chromatic] Building native DLL and tests...'
xmake b
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[chromatic] Building launchers...'
cmd /c "$root\launcher\build_loader.bat"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$dist = Join-Path $root 'dist\chromatic-cloud'
Copy-Item (Join-Path $root 'build\windows\x64\releasedbg\chromatic.dll') $dist -Force
Copy-Item (Join-Path $root 'launcher\chromatic-launcher.exe') $dist -Force
Copy-Item (Join-Path $root 'launcher\chromatic-loader.exe') $dist -Force

Write-Host "[chromatic] Synced binaries to $dist"
