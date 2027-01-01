@echo off
chcp 65001 >nul
setlocal EnableExtensions
set "DATA=%USERPROFILE%\.chromatic\cloudmusic.exe"
set "SCRIPTS=%DATA%\scripts"
if not exist "%SCRIPTS%" mkdir "%SCRIPTS%"
copy /Y "%~dp0scripts\*.js" "%SCRIPTS%\" >nul 2>&1
if exist "%~dp0plugins\" xcopy /E /I /Y "%~dp0plugins\*" "%DATA%\plugins\" >nul 2>&1
if exist "%~dp0packages\" xcopy /E /I /Y "%~dp0packages\*" "%DATA%\packages\" >nul 2>&1
if exist "%~dp0compat-patches\" xcopy /E /I /Y "%~dp0compat-patches\*" "%DATA%\compat-patches\" >nul 2>&1
if exist "%~dp0symbols.json" copy /Y "%~dp0symbols.json" "%DATA%\symbols.json" >nul 2>&1
set "TARGET="
if exist "%~dp0config.ini" (
  for /f "usebackq tokens=1,* delims==" %%A in ("%~dp0config.ini") do (
    if /i "%%A"=="target" set "TARGET=%%B"
  )
)
if not defined TARGET (
  echo [Chromatic Cloud] 未在 config.ini 中找到 target，请先运行 Chromatic Cloud.exe 自动定位，或加 --gui 在界面中选择 cloudmusic.exe
  pause
  exit /b 1
)
"%~dp0ChromaticCloudLoader.exe" --exe "%TARGET%"
pause
