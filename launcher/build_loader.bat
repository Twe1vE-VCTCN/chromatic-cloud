@echo off
setlocal
set "VS=C:\Program Files\Microsoft Visual Studio\18\Community\VC\Tools\MSVC\14.52.37025"
set "SDK=C:\Program Files (x86)\Windows Kits\10"
set "SDKVER=10.0.26100.0"
set "INCLUDE=%VS%\include;%SDK%\Include\%SDKVER%\ucrt;%SDK%\Include\%SDKVER%\um;%SDK%\Include\%SDKVER%\shared;%SDK%\Include\%SDKVER%\winrt"
set "LIB=%VS%\lib\x64;%SDK%\Lib\%SDKVER%\ucrt\x64;%SDK%\Lib\%SDKVER%\um\x64"
set "PATH=%VS%\bin\Hostx64\x64;%SDK%\bin\%SDKVER%\x64;%PATH%"
cd /d "E:\Documentss\chromatic\launcher"

echo === Building console launcher ===
cl /nologo /utf-8 /O2 /MT /W3 chromatic_loader.c loader_core.c /link /SUBSYSTEM:CONSOLE /OUT:chromatic-loader.exe
if errorlevel 1 goto fail

echo === Building GUI launcher ===
rc /nologo /fo icon.res icon.rc
if errorlevel 1 goto fail
cl /nologo /utf-8 /O2 /MT /W3 chromatic_gui.c loader_core.c icon.res /link /SUBSYSTEM:WINDOWS /OUT:chromatic-launcher.exe
if errorlevel 1 goto fail

echo ALL_BUILD_OK
exit /b 0
:fail
echo BUILD_FAILED
exit /b 1
