$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$busy = Get-Process -Name cloudmusic, 'Chromatic Cloud' -ErrorAction SilentlyContinue
if ($busy) {
  Write-Host '[Chromatic Cloud] Stopping running CloudMusic / launcher to replace injected DLL...'
  Stop-Process -Name 'Chromatic Cloud', cloudmusic -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 800
}

Write-Host '[Chromatic Cloud] Configuring xmake (MSVC / releasedbg)...'
xmake config --toolchain=msvc --mode=releasedbg --yes
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[Chromatic Cloud] Building native DLL and tests...'
xmake b
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[Chromatic Cloud] Building launchers...'
cmd /c "$root\launcher\build_loader.bat"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$dist = Join-Path $root 'dist\ChromaticCloud'
Copy-Item (Join-Path $root 'build\windows\x64\releasedbg\ChromaticCloud.dll') $dist -Force
Copy-Item (Join-Path $root 'launcher\Chromatic Cloud.exe') $dist -Force
Copy-Item (Join-Path $root 'launcher\ChromaticCloudLoader.exe') $dist -Force

Write-Host "[Chromatic Cloud] Synced binaries to $dist"
