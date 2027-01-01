@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

rem Locate the newest Visual Studio C++ toolchain and Windows SDK via vswhere.
rem Override with MSVC_ROOT / WINSDK_ROOT / WINSDK_VERSION if needed.
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" (
  echo [build_loader] vswhere.exe not found at "%VSWHERE%"
  exit /b 1
)
for /f "usebackq delims=" %%I in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSINSTALL=%%I"
if not defined VSINSTALL (
  echo [build_loader] Visual Studio C++ toolchain not found
  exit /b 1
)

if defined MSVC_ROOT (
  set "MSVC=!MSVC_ROOT!"
) else (
  set "MSVC="
  for /f "usebackq delims=" %%I in (`dir /b /ad /o-n "!VSINSTALL!\VC\Tools\MSVC"`) do if not defined MSVC set "MSVC=!VSINSTALL!\VC\Tools\MSVC\%%I"
)
if not defined MSVC (
  echo [build_loader] MSVC toolchain directory not found under "!VSINSTALL!"
  exit /b 1
)

set "SDKROOT=%ProgramFiles(x86)%\Windows Kits\10"
if defined WINSDK_ROOT set "SDKROOT=!WINSDK_ROOT!"
if not exist "!SDKROOT!\Include" (
  echo [build_loader] Windows SDK not found at "!SDKROOT!"
  exit /b 1
)
if defined WINSDK_VERSION (
  set "SDKVER=!WINSDK_VERSION!"
) else (
  set "SDKVER="
  for /f "usebackq delims=" %%I in (`dir /b /ad /o-n "!SDKROOT!\Include"`) do if not defined SDKVER set "SDKVER=%%I"
)
if not defined SDKVER (
  echo [build_loader] No Windows SDK version found under "!SDKROOT!\Include"
  exit /b 1
)

set "INCLUDE=!MSVC!\include;!SDKROOT!\Include\!SDKVER!\ucrt;!SDKROOT!\Include\!SDKVER!\um;!SDKROOT!\Include\!SDKVER!\shared;!SDKROOT!\Include\!SDKVER!\winrt"
set "LIB=!MSVC!\lib\x64;!SDKROOT!\Lib\!SDKVER!\ucrt\x64;!SDKROOT!\Lib\!SDKVER!\um\x64"
set "PATH=!MSVC!\bin\Hostx64\x64;!SDKROOT!\bin\!SDKVER!\x64;!PATH!"

echo [build_loader] MSVC: !MSVC!
echo [build_loader] SDK:  !SDKVER!
echo === Building console launcher ===
cl /nologo /utf-8 /O2 /MT /W3 ChromaticCloudLoader.c loader_core.c /link /SUBSYSTEM:CONSOLE /OUT:ChromaticCloudLoader.exe
if errorlevel 1 goto fail

echo === Building GUI launcher ===
rc /nologo /fo icon.res icon.rc
if errorlevel 1 goto fail
cl /nologo /utf-8 /O2 /MT /W3 ChromaticCloud.c loader_core.c icon.res /link /SUBSYSTEM:WINDOWS /OUT:"Chromatic Cloud.exe"
if errorlevel 1 goto fail

echo ALL_BUILD_OK
exit /b 0
:fail
echo BUILD_FAILED
exit /b 1
