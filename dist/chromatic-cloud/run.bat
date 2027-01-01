@echo off
chcp 65001 >nul
set "DATA=%USERPROFILE%\.chromatic\cloudmusic.exe"
set "SCRIPTS=%DATA%\scripts"
if not exist "%SCRIPTS%" mkdir "%SCRIPTS%"
copy /Y "%~dp0scripts\*.js" "%SCRIPTS%\" >nul 2>&1
if exist "%~dp0plugins\" xcopy /E /I /Y "%~dp0plugins\*" "%DATA%\plugins\" >nul 2>&1
if exist "%~dp0packages\" xcopy /E /I /Y "%~dp0packages\*" "%DATA%\packages\" >nul 2>&1
if exist "%~dp0compat-patches\" xcopy /E /I /Y "%~dp0compat-patches\*" "%DATA%\compat-patches\" >nul 2>&1
if exist "%~dp0symbols.json" copy /Y "%~dp0symbols.json" "%DATA%\symbols.json" >nul 2>&1
start "" "%~dp0chromatic-launcher.exe"
